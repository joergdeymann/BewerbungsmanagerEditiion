// server/SecretBox.js
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Verschlüsselt vertrauliche Werte, bevor sie in Dateien unter data/ landen (Schlüssel und Kennwörter aus dem
 * Adminbereich in data/settings.json, Geheimnis der Code-App am Konto): AES-256-GCM, Format "enc:v1:<base64>".
 * Der Name des Werts (z.B. "settings:SMTP_PASS") geht als Zusatzdaten (AAD) ein - ein Wert lässt sich nicht
 * unbemerkt unter einen anderen Namen kopieren.
 *
 * Schlüssel: SECRETS_KEY (Umgebung, 32 Bytes als Base64 oder Hex) oder data/secrets-key.txt (beim ersten Gebrauch
 * erzeugt, nur für den Betreiber lesbar). Er gehört in die Sicherung, getrennt von data/ aufbewahrt. Schutz:
 * eine kopierte oder versehentlich geteilte Datei (Sicherung, Supportfall) verrät die Geheimnisse nicht. Wer den
 * ganzen Server samt Schlüssel hat, kann sie lesen - das lässt sich bei einem Dienst, der sie selbst braucht,
 * nicht vermeiden.
 * Unverschlüsselte ältere Werte werden weiter gelesen (open gibt sie unverändert zurück).
 */
export class SecretBox {
    static PREFIX = "enc:v1:";
    static KEY_FILE = "secrets-key.txt";
    // Alle Instanzen (Einstellungen, Konten) teilen den Schlüssel je Datei - nach einer Wiederherstellung neu lesen
    static cache = new Map();
    static stamps = new Map();

    constructor({ dataDir, envKey = process.env.SECRETS_KEY ?? "" } = {}) {
        this.file = path.join(path.resolve(dataDir ?? "data"), SecretBox.KEY_FILE);
        this.envKey = String(envKey ?? "").trim();
    }

    get cacheKey() {
        return this.envKey ? `env:${this.envKey}` : `file:${this.file}`;
    }

    get cached() {
        return SecretBox.cache.get(this.cacheKey) ?? null;
    }

    set cached(value) {
        if (value) SecretBox.cache.set(this.cacheKey, value);
        else SecretBox.cache.delete(this.cacheKey);
    }

    /** Kurzer Prüfwert des Schlüssels (zum Vergleichen mit der Sicherung, verrät den Schlüssel nicht). */
    fingerprint(key = this.key()) {
        return crypto.createHash("sha256").update(Buffer.concat([Buffer.from("bm-secrets-fingerprint"), key])).digest("hex").slice(0, 12);
    }

    /** Schlüssel als Text für die Sicherung (Base64, wie in der Datei). */
    exportKey() {
        return this.key().toString("base64");
    }

    /**
     * Gesicherten Schlüssel wieder einsetzen (Wiederherstellung). Der bisherige Schlüssel wird als
     * secrets-key.<Zeit>.bak aufbewahrt. Nicht möglich, wenn der Schlüssel aus SECRETS_KEY kommt.
     * @param {string} text Schlüssel (Base64 oder Hex).
     * @param {(box: SecretBox) => boolean} [accept] Prüfung mit dem neuen Schlüssel (z.B. Werte lesbar).
     */
    restore(text, accept = () => true) {
        if (this.envKey) throw Object.assign(new Error("Der Schlüssel kommt aus der Umgebungsvariable SECRETS_KEY - bitte dort ändern."), { status: 400 });
        const key = SecretBox.parseKey(text);
        if (!key) throw Object.assign(new Error("Das ist kein gültiger Schlüssel (32 Bytes als Base64 oder 64 Hex-Zeichen)."), { status: 400 });
        const probe = new SecretBox({ dataDir: path.dirname(this.file), envKey: key.toString("hex") });
        if (!accept(probe)) throw Object.assign(new Error("Mit diesem Schlüssel lassen sich die gespeicherten Werte nicht lesen - es ist nicht der passende."), { status: 400 });
        try {
            fs.copyFileSync(this.file, this.file.replace(/\.txt$/, `.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`));
        } catch {
            // kein bisheriger Schlüssel
        }
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const temp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(temp, `${key.toString("base64")}\n`, { mode: 0o600 });
        fs.renameSync(temp, this.file);
        this.cached = key;
        return this.fingerprint(key);
    }

    /** Kann dieser Schlüssel den Wert öffnen? */
    canOpen(value, name) {
        try {
            this.open(value, name);
            return true;
        } catch {
            return false;
        }
    }

    static parseKey(text) {
        const value = String(text ?? "").trim();
        if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, "hex");
        const buffer = Buffer.from(value, "base64");
        return buffer.length === 32 ? buffer : null;
    }

    /** Woher der Schlüssel kommt (für den Adminbereich). */
    get source() {
        return this.envKey ? "Umgebung (SECRETS_KEY)" : `Datei data/${SecretBox.KEY_FILE}`;
    }

    key() {
        // Schlüsseldatei von einem anderen Prozess ersetzt (Wiederherstellung)? Dann neu lesen
        if (this.cached && !this.envKey) {
            try {
                const stamp = fs.statSync(this.file).mtimeMs;
                if (SecretBox.stamps.get(this.file) !== undefined && SecretBox.stamps.get(this.file) !== stamp) this.cached = null;
                SecretBox.stamps.set(this.file, stamp);
            } catch {
                // Datei fehlt: weiter mit dem Schlüssel im Speicher
            }
        }
        if (this.cached) return this.cached;
        if (this.envKey) {
            const key = SecretBox.parseKey(this.envKey);
            if (!key) throw new Error("SECRETS_KEY ist ungültig (32 Bytes als Base64 oder 64 Hex-Zeichen).");
            return (this.cached = key);
        }
        try {
            const key = SecretBox.parseKey(fs.readFileSync(this.file, "utf8"));
            if (key) return (this.cached = key);
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
        // Neu anlegen; legt ein zweiter Prozess gleichzeitig an, gilt dessen Datei
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        try {
            fs.writeFileSync(this.file, `${crypto.randomBytes(32).toString("base64")}\n`, { mode: 0o600, flag: "wx" });
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
        }
        const key = SecretBox.parseKey(fs.readFileSync(this.file, "utf8"));
        if (!key) throw new Error(`data/${SecretBox.KEY_FILE} ist beschädigt.`);
        return (this.cached = key);
    }

    static isSealed(value) {
        return typeof value === "string" && value.startsWith(SecretBox.PREFIX);
    }

    /**
     * @param {string} plain Klartext.
     * @param {string} name Name des Werts (AAD).
     * @returns {string} "enc:v1:..." (leere Werte bleiben leer).
     */
    seal(plain, name) {
        const text = String(plain ?? "");
        if (!text || SecretBox.isSealed(text)) return text;
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv("aes-256-gcm", this.key(), iv);
        cipher.setAAD(Buffer.from(String(name)));
        const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
        return SecretBox.PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
    }

    /**
     * @param {string} value Gespeicherter Wert (verschlüsselt oder älterer Klartext).
     * @param {string} name Name des Werts (AAD).
     * @returns {string} Klartext. Wirft, wenn der Wert mit einem anderen Schlüssel verschlüsselt wurde.
     */
    open(value, name) {
        if (!SecretBox.isSealed(value)) return value;
        const raw = Buffer.from(value.slice(SecretBox.PREFIX.length), "base64");
        const decipher = crypto.createDecipheriv("aes-256-gcm", this.key(), raw.subarray(0, 12));
        decipher.setAAD(Buffer.from(String(name)));
        decipher.setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    }
}
