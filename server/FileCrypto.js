// server/FileCrypto.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Verschlüsselt hochgeladene Dateien auf dem Server - mit einem eigenen Schlüssel je Benutzer
 * (AES-256-GCM, nur Node-Bordmittel).
 *
 * Schlüssel je Benutzer: Jeder Benutzer-Ordner documents/<Benutzer-Id>/ bekommt beim ersten Upload einen
 * zufälligen 256-Bit-Schlüssel. Er liegt in documents/<Benutzer-Id>/.key - selbst verschlüsselt mit dem
 * Hauptschlüssel des Servers und an genau diese Benutzer-Id gebunden (AAD). Versteckte Dateien liefert der
 * Server nie aus. Eine Datei lässt sich nur mit dem Schlüssel ihres Benutzers entschlüsseln; der Server
 * entschlüsselt nur bei einem Abruf, der zu diesem Benutzer gehört (Prüfung in UserStore.canAccess).
 * Benutzer löschen = Schlüssel löschen: danach sind auch Kopien der Dateien in Sicherungen nicht mehr lesbar.
 *
 * Datei (je Benutzer): "BMENC2" | IV (12 Byte) | Daten | Prüfsumme (16 Byte), AAD = "<Benutzer-Id>/<Dateiname>"
 * - eine Datei lässt sich weder einem anderen Benutzer noch unter anderem Namen unterschieben.
 * Ältere Formate werden noch gelesen: unverschlüsselt und "BMENC1" (nur Hauptschlüssel); das Aufräumen stellt
 * sie auf BMENC2 um. Dateien ohne Benutzer-Ordner (alte Admin-Dateien) bleiben beim Hauptschlüssel (BMENC1).
 *
 * Hauptschlüssel: Umgebungsvariable DOCUMENTS_KEY (32 Byte als Base64 oder Hex) oder data/documents-key.txt
 * (wird beim ersten Start angelegt, nur für den Server lesbar). Ohne ihn sind alle Dateien verloren.
 *
 * Aufräumen (maintain): stellt alte Dateien um und löscht Dateien, die sich nicht mehr entschlüsseln lassen
 * (Schlüssel des Benutzers fehlt oder ist beschädigt, Datei beschädigt) sowie liegengebliebene Zwischendateien.
 * Sicherung: data/documents-key.check enthält einen Prüfwert des Hauptschlüssels. Passt der aktuelle
 * Hauptschlüssel nicht dazu (z.B. DOCUMENTS_KEY falsch eingetragen), wird nichts gelöscht.
 */
export class FileCrypto {
    static MAGIC_MASTER = Buffer.from("BMENC1");
    static MAGIC_USER = Buffer.from("BMENC2");
    static MAGIC_KEY = Buffer.from("BMKEY1");
    static IV_BYTES = 12;
    static TAG_BYTES = 16;
    static KEY_FILE = "documents-key.txt";
    static CHECK_FILE = "documents-key.check";
    static TEMP_MAX_AGE_MS = 60 * 60 * 1000;
    static USER_KEY_FILE = ".key";
    static CACHE_SIZE = 500;

    /**
     * @param {{ dataDir: string, documentsDir?: string|null, envKey?: string|null, log?: Function }} options
     */
    constructor({ dataDir, documentsDir = null, envKey = process.env.DOCUMENTS_KEY ?? null, log = message => console.log(message) }) {
        this.dataDir = dataDir;
        this.documentsDir = documentsDir ? path.resolve(documentsDir) : null;
        this.keyFile = path.join(dataDir, FileCrypto.KEY_FILE);
        this.envKey = envKey;
        this.log = log;
        this.keyPromise = null;
        this.userKeys = new Map();   // Benutzer-Id -> Promise<Buffer> (begrenzt)
    }

    /** Woher der Hauptschlüssel kommt (für den Adminbereich). */
    get source() {
        return this.envKey ? "Umgebungsvariable DOCUMENTS_KEY" : `data/${FileCrypto.KEY_FILE}`;
    }

    static parseKey(text) {
        const value = String(text ?? "").trim();
        const buffer = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
        if (buffer.length !== 32) throw new Error("Dokumenten-Schlüssel ungültig: erwartet werden 32 Byte (Base64 oder 64 Hex-Zeichen).");
        return buffer;
    }

    /** @returns {Promise<Buffer>} Hauptschlüssel (32 Byte), einmal geladen bzw. angelegt. */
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
        this.log(`[Dateien] Neuer Hauptschlüssel für hochgeladene Dateien in ${this.keyFile} - zusammen mit den Daten sichern!`);
        return key;
    }

    // ---------- AES-256-GCM ----------

    static seal(magic, key, aad, plain) {
        const iv = crypto.randomBytes(FileCrypto.IV_BYTES);
        const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
        cipher.setAAD(Buffer.from(aad));
        const data = Buffer.concat([cipher.update(plain), cipher.final()]);
        return Buffer.concat([magic, iv, data, cipher.getAuthTag()]);
    }

    static open(key, aad, stored) {
        const start = FileCrypto.MAGIC_USER.length;
        const iv = stored.subarray(start, start + FileCrypto.IV_BYTES);
        const tag = stored.subarray(stored.length - FileCrypto.TAG_BYTES);
        const data = stored.subarray(start + FileCrypto.IV_BYTES, stored.length - FileCrypto.TAG_BYTES);
        try {
            const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
            decipher.setAAD(Buffer.from(aad));
            decipher.setAuthTag(tag);
            return Buffer.concat([decipher.update(data), decipher.final()]);
        } catch (error) {
            throw FileCrypto.unreadable(`Entschlüsseln fehlgeschlagen: ${error.message}`);
        }
    }

    /** Fehler "lässt sich nicht entschlüsseln" (Code BM_UNREADABLE) - im Gegensatz zu Lesefehlern der Platte. */
    static unreadable(message) {
        const error = new Error(message);
        error.code = "BM_UNREADABLE";
        return error;
    }

    static minLength() {
        return FileCrypto.MAGIC_USER.length + FileCrypto.IV_BYTES + FileCrypto.TAG_BYTES;
    }

    static format(buffer) {
        if (buffer.length < FileCrypto.minLength()) return "plain";
        const head = buffer.subarray(0, FileCrypto.MAGIC_USER.length);
        if (head.equals(FileCrypto.MAGIC_USER)) return "user";
        if (head.equals(FileCrypto.MAGIC_MASTER)) return "master";
        return "plain";
    }

    static isEncrypted(buffer) {
        return FileCrypto.format(buffer) !== "plain";
    }

    /**
     * Zusätzliche Bytes einer verschlüsselten Datei (0 bei unverschlüsselten), liest nur den Anfang.
     * @param {string} filePath Datei.
     * @param {number} size Dateigröße.
     */
    static async overhead(filePath, size) {
        if (size < FileCrypto.minLength()) return 0;
        const handle = await fs.open(filePath, "r");
        try {
            const head = Buffer.alloc(FileCrypto.minLength());
            await handle.read(head, 0, head.length, 0);
            return FileCrypto.format(head) === "plain" ? 0 : FileCrypto.minLength();
        } finally {
            await handle.close();
        }
    }

    // ---------- Schlüssel je Benutzer ----------

    static validUserId(userId) {
        return /^[0-9a-f]{32}$/.test(String(userId ?? ""));
    }

    userDir(userId) {
        if (!this.documentsDir) throw new Error("FileCrypto: documentsDir fehlt.");
        if (!FileCrypto.validUserId(userId)) throw new Error("FileCrypto: ungültige Benutzer-Id.");
        return path.join(this.documentsDir, userId);
    }

    /** Benutzer-Id zu einer Datei (Ordner documents/<Id>/), sonst null (alte Dateien direkt in documents/). */
    ownerOf(filePath) {
        const dir = path.dirname(path.resolve(filePath));
        if (!this.documentsDir || path.dirname(dir) !== this.documentsDir) return null;
        const id = path.basename(dir);
        return FileCrypto.validUserId(id) ? id : null;
    }

    /**
     * Schlüssel des Benutzers (wird beim ersten Mal angelegt, wenn create gesetzt ist).
     * @param {string} userId Benutzer-Id.
     * @param {boolean} [create] Fehlt der Schlüssel, einen neuen anlegen.
     * @returns {Promise<Buffer|null>} null: kein Schlüssel und create = false.
     */
    async userKey(userId, create = true) {
        const cached = this.userKeys.get(userId);
        if (cached) return cached;
        const loading = this.loadUserKey(userId, create);
        this.userKeys.set(userId, loading);
        try {
            const key = await loading;
            if (!key) this.userKeys.delete(userId);
            if (this.userKeys.size > FileCrypto.CACHE_SIZE) this.userKeys.delete(this.userKeys.keys().next().value);
            return key;
        } catch (error) {
            this.userKeys.delete(userId);
            throw error;
        }
    }

    async loadUserKey(userId, create) {
        const file = path.join(this.userDir(userId), FileCrypto.USER_KEY_FILE);
        const aad = `bm-user-key:${userId}`;
        try {
            return FileCrypto.open(await this.key(), aad, await fs.readFile(file));
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
        if (!create) return null;
        const key = crypto.randomBytes(32);
        await fs.mkdir(path.dirname(file), { recursive: true });
        try {
            await fs.writeFile(file, FileCrypto.seal(FileCrypto.MAGIC_KEY, await this.key(), aad, key), { mode: 0o600, flag: "wx" });
            return key;
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            return FileCrypto.open(await this.key(), aad, await fs.readFile(file));
        }
    }

    /** Schlüssel aus dem Zwischenspeicher nehmen (Benutzer gelöscht). */
    forget(userId) {
        this.userKeys.delete(userId);
    }

    // ---------- Dateien ----------

    /**
     * @param {Buffer} plain Inhalt.
     * @param {string} name Dateiname (ohne Ordner).
     * @param {string|null} userId Benutzer; null = Hauptschlüssel (alte Dateien ohne Benutzer-Ordner).
     * @returns {Promise<Buffer>}
     */
    async encrypt(plain, name, userId) {
        const base = path.basename(name);
        if (!userId) return FileCrypto.seal(FileCrypto.MAGIC_MASTER, await this.key(), base, plain);
        return FileCrypto.seal(FileCrypto.MAGIC_USER, await this.userKey(userId), `${userId}/${base}`, plain);
    }

    /**
     * Entschlüsselt; alte, noch unverschlüsselte Dateien kommen unverändert zurück.
     * @param {Buffer} stored Dateiinhalt.
     * @param {string} name Dateiname (ohne Ordner).
     * @param {string|null} userId Benutzer, dem die Datei gehört.
     * @returns {Promise<Buffer>}
     */
    async decrypt(stored, name, userId) {
        const base = path.basename(name);
        const format = FileCrypto.format(stored);
        if (format === "plain") return stored;
        if (format === "master") return FileCrypto.open(await this.key(), base, stored);
        if (!userId) throw FileCrypto.unreadable("Datei gehört zu einem Benutzer, aber keiner angegeben.");
        const key = await this.userKey(userId, false);
        if (!key) throw FileCrypto.unreadable("Schlüssel des Benutzers fehlt.");
        return FileCrypto.open(key, `${userId}/${base}`, stored);
    }

    /** Verschlüsselt geschrieben (über eine Zwischendatei, damit nie eine halbe Datei liegen bleibt). */
    async writeFile(filePath, plain) {
        const encrypted = await this.encrypt(plain, filePath, this.ownerOf(filePath));
        const temp = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.tmp`);
        await fs.writeFile(temp, encrypted, { mode: 0o600 });
        await fs.rename(temp, filePath);
    }

    async readFile(filePath) {
        return this.decrypt(await fs.readFile(filePath), filePath, this.ownerOf(filePath));
    }

    /**
     * Prüfwert des Hauptschlüssels: passt der aktuelle Hauptschlüssel zu dem, mit dem verschlüsselt wurde?
     * Beim ersten Aufruf wird der Prüfwert angelegt.
     * @returns {Promise<boolean>}
     */
    async masterKeyMatches() {
        const file = path.join(this.dataDir, FileCrypto.CHECK_FILE);
        const value = crypto.createHmac("sha256", await this.key()).update("bm-documents-key-check").digest("hex");
        try {
            return (await fs.readFile(file, "utf-8")).trim() === value;
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
        // Noch kein Prüfwert (erste Version mit Prüfwert): nur anlegen, wenn sich vorhandene Schlüssel öffnen lassen
        if (!(await this.sampleKeyOpens())) return false;
        await fs.mkdir(this.dataDir, { recursive: true });
        try {
            await fs.writeFile(file, `${value}\n`, { mode: 0o600, flag: "wx" });
            return true;
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            return (await fs.readFile(file, "utf-8")).trim() === value;
        }
    }

    /** Lassen sich die vorhandenen Benutzer-Schlüssel mit dem Hauptschlüssel öffnen? (bis zu 5 geprüft) */
    async sampleKeyOpens() {
        if (!this.documentsDir) return true;
        const entries = await fs.readdir(this.documentsDir, { withFileTypes: true }).catch(() => []);
        let tried = 0;
        let opened = 0;
        for (const entry of entries) {
            if (tried >= 5) break;
            if (!entry.isDirectory() || !FileCrypto.validUserId(entry.name)) continue;
            const stored = await fs.readFile(path.join(this.documentsDir, entry.name, FileCrypto.USER_KEY_FILE)).catch(() => null);
            if (!stored) continue;
            tried++;
            try {
                FileCrypto.open(await this.key(), `bm-user-key:${entry.name}`, stored);
                opened++;
            } catch {
                // zählt als nicht geöffnet
            }
        }
        return tried === 0 || opened > 0;
    }

    /**
     * Aufräumen der Dateien (läuft mit dem stündlichen Aufräumen):
     * - unverschlüsselte und BMENC1-Dateien auf "je Benutzer" umstellen,
     * - Dateien löschen, die sich nicht mehr entschlüsseln lassen (Schlüssel fehlt/beschädigt, Datei beschädigt);
     *   ein Schlüssel, der sich nicht mehr öffnen lässt, wird mitgelöscht,
     * - liegengebliebene Zwischendateien (älter als 1 Stunde) löschen.
     * Passt der Hauptschlüssel nicht zum Prüfwert, wird nichts gelöscht (keyMismatch).
     * @param {string} [dir] Ordner documents/.
     * @returns {Promise<{encrypted: number, deleted: number, plain: number, failed: number, keyMismatch: boolean}>}
     */
    async maintain(dir = this.documentsDir) {
        const result = { encrypted: 0, deleted: 0, plain: 0, failed: 0, keyMismatch: false, deletedFiles: [] };
        const mayDelete = await this.masterKeyMatches();
        if (!mayDelete) {
            result.keyMismatch = true;
            this.log("[Dateien] Der Hauptschlüssel passt nicht zu documents-key.check - es wird nichts gelöscht. DOCUMENTS_KEY bzw. data/documents-key.txt prüfen!");
        }
        await this.maintainDir(dir, result, mayDelete);
        return result;
    }

    async maintainDir(dir, result, mayDelete) {
        let entries = [];
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch (error) {
            if (error.code === "ENOENT") return;
            throw error;
        }
        const remove = async (full, reason) => {
            if (!mayDelete) {
                result.failed++;
                return;
            }
            await fs.rm(full, { force: true });
            result.deleted++;
            result.deletedFiles.push(`${path.relative(this.documentsDir ?? dir, full)} (${reason})`);
        };

        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!entry.name.startsWith(".")) await this.maintainDir(full, result, mayDelete);
                continue;
            }
            if (!entry.isFile()) continue;
            if (entry.name.startsWith(".")) {
                // Zwischendateien eines abgebrochenen Schreibens
                if (entry.name.endsWith(".tmp")) {
                    const stats = await fs.stat(full).catch(() => null);
                    if (stats && Date.now() - stats.mtimeMs > FileCrypto.TEMP_MAX_AGE_MS) await fs.rm(full, { force: true });
                }
                // Schlüssel, der sich nicht mehr öffnen lässt: Dateien dieses Benutzers sind verloren
                if (entry.name === FileCrypto.USER_KEY_FILE) {
                    const owner = this.ownerOf(full);
                    try {
                        if (owner) await this.userKey(owner, false);
                    } catch (error) {
                        if (error.code !== "BM_UNREADABLE") throw error;
                        this.forget(owner);
                        await remove(full, "Schlüssel beschädigt");
                    }
                }
                continue;
            }
            const owner = this.ownerOf(full);
            let stored;
            try {
                stored = await fs.readFile(full);
            } catch {
                result.failed++;
                continue;
            }
            const format = FileCrypto.format(stored);
            try {
                const plain = await this.decrypt(stored, full, owner);
                if (format === "user" || (format === "master" && !owner)) continue;
                await this.writeFile(full, plain);
                result.encrypted++;
            } catch (error) {
                if (error.code === "BM_UNREADABLE") {
                    await remove(full, error.message);
                    continue;
                }
                result.failed++;
                if (format === "plain") result.plain++;
            }
        }
    }

    /** @deprecated Name aus v23 - jetzt maintain(). */
    encryptExisting(dir) {
        return this.maintain(dir);
    }
}
