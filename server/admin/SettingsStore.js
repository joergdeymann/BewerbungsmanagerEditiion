// server/admin/SettingsStore.js
import fs from "node:fs/promises";
import path from "node:path";
import { SETTINGS, SETTINGS_BY_KEY } from "./SettingsDefinitions.js";
import { FileLock } from "../../payment/server/FileLock.js";
import { SecretBox } from "../SecretBox.js";

/**
 * Im Adminbereich gepflegte Einstellungen: data/settings.json { values: { KEY: Wert }, checklist: { Schritt: true } }.
 * Die Werte überschreiben die Einstellungsdatei (/etc/bewerbungsmanager.env) und werden in process.env
 * übernommen - sofort wirksam, ohne Neustart. Ein gelöschter Wert fällt auf die Einstellungsdatei zurück.
 * Geheimnisse (Art "secret": Schlüssel, Kennwörter, Tokens) liegen verschlüsselt in der Datei (server/SecretBox.js);
 * ältere unverschlüsselte Werte werden beim Start verschlüsselt. Nicht lesbare Werte (anderer Schlüssel) bleiben
 * unverändert gespeichert und werden im Adminbereich gemeldet.
 */
export class SettingsStore {
    constructor(dataDir, env = process.env, box = new SecretBox({ dataDir })) {
        this.file = path.join(path.resolve(dataDir), "settings.json");
        this.box = box;
        this.sealed = {};
        this.unreadable = {};
        this.needsSeal = false;
        this.env = env;
        this.base = {};
        this.data = { values: {}, checklist: {} };
        this.stamp = null;
        this.checkedAt = 0;
    }

    /** Beim Start: Werte der Einstellungsdatei merken, gepflegte Werte darüberlegen. */
    async load() {
        SETTINGS.forEach(({ key }) => { this.base[key] = this.env[key]; });
        await this.readFile();
        if (this.migrate() || this.needsSeal) await this.save();
        this.apply();
    }

    /**
     * Ältere Einstellungen umziehen: ein Satz PayPal-/Stripe-Zugangsdaten (PAYPAL_CLIENT_ID ..., STRIPE_SECRET_KEY ...)
     * -> getrennte Sätze für Test und Live. PayPal: in den Satz des eingestellten Modus; Stripe: nach dem Schlüssel
     * (sk_live_ -> Live, sonst Test). Ältere Einträge der Einstellungsdatei (VPS) gelten über PaymentModule.fromEnv weiter.
     * @returns {boolean} true, wenn sich etwas geändert hat.
     */
    migrate() {
        const values = this.data.values;
        let changed = false;
        const move = (from, to) => {
            if (values[from] === undefined) return;
            if (values[to] === undefined || values[to] === "") values[to] = values[from];
            delete values[from];
            changed = true;
        };
        const paypalMode = String(values.PAYPAL_MODE ?? this.base.PAYPAL_MODE ?? "sandbox") === "live" ? "LIVE" : "SANDBOX";
        move("PAYPAL_CLIENT_ID", `PAYPAL_${paypalMode}_CLIENT_ID`);
        move("PAYPAL_CLIENT_SECRET", `PAYPAL_${paypalMode}_CLIENT_SECRET`);
        move("PAYPAL_WEBHOOK_ID", `PAYPAL_${paypalMode}_WEBHOOK_ID`);
        if (values.STRIPE_SECRET_KEY !== undefined) {
            const stripeMode = /^(sk|rk)_live_/.test(String(values.STRIPE_SECRET_KEY)) ? "LIVE" : "TEST";
            values.STRIPE_MODE ??= stripeMode.toLowerCase();
            move("STRIPE_SECRET_KEY", `STRIPE_${stripeMode}_SECRET_KEY`);
            move("STRIPE_WEBHOOK_SECRET", `STRIPE_${stripeMode}_WEBHOOK_SECRET`);
        }
        return changed;
    }

    async readFile() {
        try {
            this.stamp = await FileLock.stamp(this.file);
            const data = JSON.parse(await fs.readFile(this.file, "utf-8"));
            this.data = { values: this.openSecrets(data.values ?? {}), checklist: data.checklist ?? {} };
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
    }

    /**
     * Hat ein anderer Prozess (Plesk/Passenger) die Einstellungen geändert? Dann neu laden und übernehmen.
     * Prüft höchstens alle intervalMs.
     * @returns {Promise<boolean>} true, wenn sich etwas geändert hat.
     */
    async refresh(intervalMs = 3000) {
        const now = Date.now();
        if (now - this.checkedAt < intervalMs) return false;
        this.checkedAt = now;
        const stamp = await FileLock.stamp(this.file);
        if (stamp === this.stamp) return false;
        await this.readFile();
        this.apply();
        return true;
    }

    /** Stand der Verschlüsselung für den Adminbereich (ohne Schlüssel und ohne Werte). */
    secretsState() {
        let fingerprint = "";
        let error = "";
        try {
            fingerprint = this.box.fingerprint();
        } catch (problem) {
            error = problem.message;
        }
        return {
            source: this.box.source,
            fingerprint,
            error,
            stored: Object.entries(this.data.values).filter(([key, value]) => SettingsStore.isSecret(key) && value).length,
            unreadable: Object.keys(this.unreadable).map(key => ({ key, label: SETTINGS_BY_KEY[key]?.label ?? key })),
            canRestore: !this.box.envKey
        };
    }

    /**
     * Wiederherstellung: gesicherten Schlüssel einsetzen. Gibt es nicht lesbare Werte, muss er sie öffnen können.
     */
    async restoreKey(text) {
        const unreadable = Object.entries(this.unreadable);
        this.box.restore(text, probe => unreadable.every(([key, value]) => probe.canOpen(value, `settings:${key}`)));
        await this.readFile();
        this.apply();
        if (this.needsSeal) await this.save();
        return this.secretsState();
    }

    /** Schlüssel verloren: nicht lesbare Werte verwerfen (neu eintragen), die übrigen mit dem jetzigen Schlüssel. */
    async dropUnreadable() {
        const dropped = Object.keys(this.unreadable);
        this.unreadable = {};
        await this.save();
        return { dropped, ...this.secretsState() };
    }

    static isSecret(key) {
        return SETTINGS_BY_KEY[key]?.type === "secret";
    }

    /** Geheimnisse entschlüsseln; ältere Klartext-Werte merken (werden beim nächsten Speichern verschlüsselt). */
    openSecrets(stored) {
        const values = {};
        this.unreadable = {};
        this.needsSeal = false;
        for (const [key, value] of Object.entries(stored)) {
            if (!SettingsStore.isSecret(key) || typeof value !== "string" || value === "") {
                values[key] = value;
                continue;
            }
            if (!SecretBox.isSealed(value)) {
                values[key] = value;
                this.needsSeal = true;
                continue;
            }
            try {
                values[key] = this.box.open(value, `settings:${key}`);
            } catch {
                this.unreadable[key] = value;
            }
        }
        return values;
    }

    /** Für die Datei: Geheimnisse verschlüsselt, nicht lesbare unverändert. */
    sealSecrets(values) {
        const stored = { ...this.unreadable };
        for (const [key, value] of Object.entries(values)) {
            stored[key] = SettingsStore.isSecret(key) && typeof value === "string" && value !== "" ? this.box.seal(value, `settings:${key}`) : value;
        }
        return stored;
    }

    apply() {
        SETTINGS.forEach(({ key }) => {
            const value = this.data.values[key] ?? this.base[key];
            if (value === undefined || value === null || value === "") delete this.env[key];
            else this.env[key] = String(value);
        });
    }

    async save() {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        const temp = `${this.file}.${process.pid}.tmp`;
        await fs.writeFile(temp, JSON.stringify({ values: this.sealSecrets(this.data.values), checklist: this.data.checklist }, null, 1), { mode: 0o600 });
        this.needsSeal = false;
        await fs.rename(temp, this.file);
        this.stamp = await FileLock.stamp(this.file);
    }

    static mask(value) {
        const text = String(value ?? "");
        if (!text) return "";
        return text.length <= 8 ? "••••" : `••••${text.slice(-4)}`;
    }

    /** Für den Adminbereich: alle Einstellungen mit aktuellem Wert (Geheimnisse maskiert) und Herkunft. */
    view() {
        return SETTINGS.map(setting => {
            const value = this.env[setting.key] ?? "";
            const source = this.data.values[setting.key] !== undefined ? "admin" : this.base[setting.key] ? "env" : "";
            return {
                ...setting,
                value: setting.type === "secret" ? "" : value,
                masked: setting.type === "secret" ? SettingsStore.mask(value) : undefined,
                isSet: value !== "",
                source,
                // Hinweis im Feld (ohne den Schlüssel zu zeigen): falscher Anbieter eingetragen
                warning: this.unreadable[setting.key]
                    ? `Der gespeicherte Wert ist mit einem anderen Schlüssel verschlüsselt und nicht lesbar (data/${SecretBox.KEY_FILE} fehlt oder wurde ersetzt). Bitte neu eintragen.`
                    : SettingsStore.wrongKey(setting.key, value)
            };
        });
    }

    /**
     * Werte übernehmen. Geheimnisse: leer = unverändert. null = Wert aus dem Adminbereich entfernen
     * (dann gilt wieder die Einstellungsdatei).
     * @param {Object<string, string|null>} values
     * @returns {Promise<string[]>} Fehlermeldungen (leer = gespeichert).
     */
    async update(values) {
        const errors = [];
        const next = { ...this.data.values };
        Object.entries(values ?? {}).forEach(([key, raw]) => {
            const setting = SETTINGS_BY_KEY[key];
            if (!setting) return;
            if (raw === null) {
                delete next[key];
                return;
            }
            const value = String(raw).trim();
            if (setting.type === "secret" && value === "") return;
            const error = SettingsStore.validate(setting, value);
            if (error) errors.push(`${setting.label}: ${error}`);
            else if (value === "" && !this.base[key]) delete next[key];
            else next[key] = value;
        });
        if (errors.length) return errors;

        for (const key of Object.keys(next)) if (next[key] !== this.data.values[key]) delete this.unreadable[key];
        for (const key of Object.keys(this.unreadable)) if (values?.[key] === null) delete this.unreadable[key];
        this.data.values = next;
        this.apply();
        await this.save();
        return [];
    }

    static validate(setting, value) {
        if (value === "") return null;
        if (value.length > 2000) return "zu lang";
        if (setting.type === "number" && !/^\d+$/.test(value)) return "bitte eine ganze Zahl";
        if (setting.type === "email" && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)) return "keine gültige E-Mail-Adresse";
        if (setting.type === "url") {
            try {
                const url = new URL(value);
                if (!/^https?:$/.test(url.protocol) || url.pathname !== "/" || url.search || url.hash) return "nur Adresse wie https://bewerbung.example.de (ohne Pfad)";
            } catch {
                return "keine gültige Adresse";
            }
        }
        if (setting.type === "select" && !setting.options.some(([option]) => option === value)) return "ungültige Auswahl";
        if (setting.key === "BANK_IBAN" && !SettingsStore.validIban(value)) return "IBAN ungültig (Prüfziffer)";
        // Schlüssel nicht verwechseln: Claude nur für "Fehlende Felder ergänzen", Mistral für Anschreiben
        if (setting.key === "AI_API_KEY" && /^sk-ant-/i.test(value.trim())) return "das ist ein Claude-Schlüssel - bitte weiter unten bei \"Claude: API-Schlüssel (fehlende Felder beim Import)\" eintragen; hier gehört der Mistral-Schlüssel hin (Anschreiben)";
        if (setting.key === "ANTHROPIC_API_KEY" && !/^sk-ant-/i.test(value.trim())) return "das ist kein Claude-Schlüssel (er beginnt mit sk-ant-) - Mistral-Schlüssel gehören oben zu \"Mistral: API-Schlüssel\"";
        if (/[\r\n]/.test(value) && setting.type !== "textarea") return "keine Zeilenumbrüche";
        return null;
    }

    /** Gespeicherter Schlüssel passt nicht zum Feld (Claude bei Mistral oder umgekehrt)? */
    static wrongKey(key, value) {
        const text = String(value ?? "").trim();
        if (!text) return "";
        if (key === "AI_API_KEY" && /^sk-ant-/i.test(text)) return "Hier steht ein Claude-Schlüssel. Er wird für Anschreiben nicht verwendet - bitte \"Entfernen\" und den Claude-Schlüssel unten bei \"Claude: API-Schlüssel\" eintragen.";
        if (key === "ANTHROPIC_API_KEY" && !/^sk-ant-/i.test(text)) return "Das ist kein Claude-Schlüssel (er beginnt mit sk-ant-).";
        return "";
    }

    static validIban(value) {
        const iban = value.replace(/\s/g, "").toUpperCase();
        if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
        const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, char => String(char.charCodeAt(0) - 55));
        let rest = 0;
        for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
        return rest === 1;
    }

    get checklist() {
        return this.data.checklist;
    }

    async setChecklist(step, done) {
        if (!/^[a-z0-9-]{1,40}$/.test(String(step))) return;
        if (done) this.data.checklist[step] = new Date().toISOString();
        else delete this.data.checklist[step];
        await this.save();
    }
}
