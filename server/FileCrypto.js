// server/FileCrypto.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Verschlüsselt hochgeladene Dateien auf dem Server (AES-256-GCM, nur Node-Bordmittel).
 *
 * Aufbau einer verschlüsselten Datei: "BMENC1" (6 Byte) | IV (12 Byte) | Daten | Prüfsumme (16 Byte).
 * Der Dateiname (z.B. 3f2a....pdf) geht als Zusatzdaten (AAD) ein: eine Datei lässt sich nicht unbemerkt
 * unter anderem Namen ausliefern. Der Benutzer-Ordner geht bewusst nicht ein, damit Dateien beim Anlegen eines
 * Kontos (anonym -> Konto) einfach verschoben werden können.
 *
 * Schlüssel: Umgebungsvariable DOCUMENTS_KEY (32 Byte als Base64 oder Hex) oder - sonst - data/documents-key.txt
 * (wird beim ersten Start angelegt, nur für den Server lesbar). Ohne diesen Schlüssel sind die Dateien nicht mehr
 * lesbar: zusammen mit den Daten sichern, aber getrennt aufbewahren.
 *
 * Schützt Kopien und Sicherungen des Ordners documents/ und Fehlkonfigurationen des Webservers (Ordner direkt
 * abrufbar). Wer den laufenden Server samt Schlüssel übernimmt, kann die Dateien lesen.
 */
export class FileCrypto {
    static MAGIC = Buffer.from("BMENC1");
    static IV_BYTES = 12;
    static TAG_BYTES = 16;
    static KEY_FILE = "documents-key.txt";

    /**
     * @param {{ dataDir: string, envKey?: string|null, log?: Function }} options
     */
    constructor({ dataDir, envKey = process.env.DOCUMENTS_KEY ?? null, log = message => console.log(message) }) {
        this.dataDir = dataDir;
        this.keyFile = path.join(dataDir, FileCrypto.KEY_FILE);
        this.envKey = envKey;
        this.log = log;
        this.keyPromise = null;
    }

    /** Woher der Schlüssel kommt (für den Adminbereich). */
    get source() {
        return this.envKey ? "Umgebungsvariable DOCUMENTS_KEY" : `data/${FileCrypto.KEY_FILE}`;
    }

    static parseKey(text) {
        const value = String(text ?? "").trim();
        const buffer = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
        if (buffer.length !== 32) throw new Error("Dokumenten-Schlüssel ungültig: erwartet werden 32 Byte (Base64 oder 64 Hex-Zeichen).");
        return buffer;
    }

    /** @returns {Promise<Buffer>} Schlüssel (32 Byte), einmal geladen bzw. angelegt. */
    key() {
        this.keyPromise ??= this.loadKey().catch(error => {
            this.keyPromise = null;
            throw error;
        });
        return this.keyPromise;
    }

    async loadKey() {
        if (this.envKey) return FileCrypto.parseKey(this.envKey);
        try {
            return FileCrypto.parseKey(await fs.readFile(this.keyFile, "utf-8"));
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
        const key = crypto.randomBytes(32);
        await fs.mkdir(this.dataDir, { recursive: true });
        try {
            // wx: nie einen vorhandenen Schlüssel überschreiben (zweiter Prozess gleichzeitig)
            await fs.writeFile(this.keyFile, `${key.toString("base64")}\n`, { mode: 0o600, flag: "wx" });
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            return FileCrypto.parseKey(await fs.readFile(this.keyFile, "utf-8"));
        }
        this.log(`[Dateien] Neuer Schlüssel für hochgeladene Dateien in ${this.keyFile} - zusammen mit den Daten sichern!`);
        return key;
    }

    /**
     * Zusätzliche Bytes einer verschlüsselten Datei (0 bei unverschlüsselten), liest nur den Anfang.
     * @param {string} filePath Datei.
     * @param {number} size Dateigröße.
     */
    static async overhead(filePath, size) {
        const extra = FileCrypto.MAGIC.length + FileCrypto.IV_BYTES + FileCrypto.TAG_BYTES;
        if (size < extra) return 0;
        const handle = await fs.open(filePath, "r");
        try {
            const head = Buffer.alloc(FileCrypto.MAGIC.length);
            await handle.read(head, 0, head.length, 0);
            return head.equals(FileCrypto.MAGIC) ? extra : 0;
        } finally {
            await handle.close();
        }
    }

    static isEncrypted(buffer) {
        return buffer.length >= FileCrypto.MAGIC.length + FileCrypto.IV_BYTES + FileCrypto.TAG_BYTES
            && buffer.subarray(0, FileCrypto.MAGIC.length).equals(FileCrypto.MAGIC);
    }

    /**
     * @param {Buffer} plain Inhalt.
     * @param {string} name Dateiname (ohne Ordner).
     * @returns {Promise<Buffer>}
     */
    async encrypt(plain, name) {
        const iv = crypto.randomBytes(FileCrypto.IV_BYTES);
        const cipher = crypto.createCipheriv("aes-256-gcm", await this.key(), iv);
        cipher.setAAD(Buffer.from(path.basename(name)));
        const data = Buffer.concat([cipher.update(plain), cipher.final()]);
        return Buffer.concat([FileCrypto.MAGIC, iv, data, cipher.getAuthTag()]);
    }

    /**
     * Entschlüsselt; alte, noch nicht verschlüsselte Dateien kommen unverändert zurück.
     * @param {Buffer} stored Dateiinhalt.
     * @param {string} name Dateiname (ohne Ordner).
     * @returns {Promise<Buffer>}
     */
    async decrypt(stored, name) {
        if (!FileCrypto.isEncrypted(stored)) return stored;
        const start = FileCrypto.MAGIC.length;
        const iv = stored.subarray(start, start + FileCrypto.IV_BYTES);
        const tag = stored.subarray(stored.length - FileCrypto.TAG_BYTES);
        const data = stored.subarray(start + FileCrypto.IV_BYTES, stored.length - FileCrypto.TAG_BYTES);
        const decipher = crypto.createDecipheriv("aes-256-gcm", await this.key(), iv);
        decipher.setAAD(Buffer.from(path.basename(name)));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(data), decipher.final()]);
    }

    /** Verschlüsselt geschrieben (über eine Zwischendatei, damit nie eine halbe Datei liegen bleibt). */
    async writeFile(filePath, plain) {
        const encrypted = await this.encrypt(plain, filePath);
        const temp = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.tmp`);
        await fs.writeFile(temp, encrypted, { mode: 0o600 });
        await fs.rename(temp, filePath);
    }

    async readFile(filePath) {
        return this.decrypt(await fs.readFile(filePath), filePath);
    }

    /**
     * Noch unverschlüsselte Dateien (aus der Zeit davor) verschlüsseln. Versteckte Dateien (.lastseen, ...) bleiben.
     * @param {string} dir Ordner documents/.
     * @returns {Promise<{encrypted: number, plain: number, failed: number}>} plain: danach noch offen.
     */
    async encryptExisting(dir) {
        const result = { encrypted: 0, plain: 0, failed: 0 };
        let entries = [];
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch (error) {
            if (error.code === "ENOENT") return result;
            throw error;
        }
        for (const entry of entries) {
            if (entry.name.startsWith(".")) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                const inner = await this.encryptExisting(full);
                result.encrypted += inner.encrypted;
                result.plain += inner.plain;
                result.failed += inner.failed;
                continue;
            }
            if (!entry.isFile()) continue;
            try {
                const content = await fs.readFile(full);
                if (FileCrypto.isEncrypted(content)) continue;
                await this.writeFile(full, content);
                result.encrypted++;
            } catch {
                result.failed++;
                result.plain++;
            }
        }
        return result;
    }
}
