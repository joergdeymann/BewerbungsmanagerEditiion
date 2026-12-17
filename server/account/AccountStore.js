// server/account/AccountStore.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { JsonFileStore } from "./JsonFileStore.js";

/**
 * Konten: data/accounts/<Konto-Id>/account.json, dazu ein Verzeichnis data/accounts/index.json
 * (E-Mail -> Konto, Passkey-Kennung -> Konto).
 *
 * Konto: { id, email, createdAt, verifiedAt, lastLoginAt, documentsId, userHandle,
 *          passkeys: [{ id, publicKey, alg, counter, createdAt, lastUsedAt, name }],
 *          totp: { secret, enabledAt, lastStep } | null, recoveryCodes: [sha256-Hash] }
 */
export class AccountStore {
    constructor(dataDir, { now = Date.now } = {}) {
        this.dir = path.join(path.resolve(dataDir), "accounts");
        // Uhr (in Tests vorstellbar) - für createdAt/verifiedAt neuer Konten
        this.now = now;
        this.index = new JsonFileStore(path.join(this.dir, "index.json"), () => ({ emails: {}, credentials: {} }));
        this.accounts = new Map();
    }

    static normalizeEmail(value) {
        const email = String(value ?? "").trim().toLowerCase();
        return /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email) && email.length <= 254 ? email : null;
    }

    store(id) {
        if (!/^[0-9a-f]{32}$/.test(id)) throw new Error("Ungültige Konto-Id.");
        if (!this.accounts.has(id)) {
            this.accounts.set(id, new JsonFileStore(path.join(this.dir, id, "account.json"), () => null));
        }
        return this.accounts.get(id);
    }

    accountDir(id) {
        this.store(id);
        return path.join(this.dir, id);
    }

    async get(id) {
        if (!id) return null;
        return this.store(id).read();
    }

    async findByEmail(email) {
        const index = await this.index.read();
        return this.get(index.emails[email]);
    }

    async findByCredential(credentialId) {
        const index = await this.index.read();
        return this.get(index.credentials[credentialId]);
    }

    /**
     * @returns {Promise<string[]>} Ids aller Konten (Ordner in data/accounts/).
     */
    async listIds() {
        try {
            const entries = await fs.readdir(this.dir, { withFileTypes: true });
            return entries.filter(entry => entry.isDirectory() && /^[0-9a-f]{32}$/.test(entry.name)).map(entry => entry.name);
        } catch (error) {
            if (error.code === "ENOENT") return [];
            throw error;
        }
    }

    /**
     * Zeitpunkt der letzten Nutzung (ms).
     * @param {object} account Konto.
     * @returns {number}
     */
    static lastActivity(account) {
        return Math.max(...[account.lastSeenAt, account.lastLoginAt, account.verifiedAt, account.createdAt]
            .map(value => Date.parse(value ?? ""))
            .filter(Number.isFinite), 0);
    }

    /**
     * Legt ein Konto an (E-Mail bestätigt).
     * @param {string} email Normalisierte E-Mail.
     * @returns {Promise<object>} Konto.
     */
    async create(email) {
        const id = crypto.randomBytes(16).toString("hex");
        const now = new Date(this.now()).toISOString();
        const account = {
            id,
            email,
            createdAt: now,
            verifiedAt: now,
            lastLoginAt: null,
            documentsId: crypto.randomBytes(16).toString("hex"),
            userHandle: crypto.randomBytes(32).toString("base64url"),
            passkeys: [],
            totp: null,
            recoveryCodes: []
        };

        const store = this.store(id);
        store.data = account;
        await store.update(() => {});
        await this.index.update(index => { index.emails[email] = id; });
        return account;
    }

    /**
     * Neue E-Mail-Adresse (Anmeldung) für ein Konto: Verzeichnis umstellen.
     * @param {string} id Konto-Id.
     * @param {string} email Normalisierte neue Adresse (darf noch keinem Konto gehören).
     * @returns {Promise<boolean>} false, wenn die Adresse schon vergeben ist.
     */
    async changeEmail(id, email) {
        const taken = await this.index.update(index => {
            if (index.emails[email] && index.emails[email] !== id) return true;
            Object.keys(index.emails).forEach(key => { if (index.emails[key] === id) delete index.emails[key]; });
            index.emails[email] = id;
            return false;
        });
        if (taken) return false;
        await this.store(id).update(data => { data.email = email; });
        return true;
    }

    /**
     * Ändert ein Konto und speichert es (Passkey-Verzeichnis wird mitgeführt).
     * @param {string} id Konto-Id.
     * @param {Function} change Bekommt das Konto.
     * @returns {Promise<*>} Ergebnis von change.
     */
    async update(id, change) {
        const result = await this.store(id).update(change);
        const account = await this.get(id);
        await this.index.update(index => {
            Object.keys(index.credentials).forEach(key => {
                if (index.credentials[key] === id) delete index.credentials[key];
            });
            account.passkeys.forEach(passkey => { index.credentials[passkey.id] = id; });
        });
        return result;
    }

    /**
     * Löscht das Konto mit allen Daten (nicht die Dateien in documents/, das macht der Aufrufer).
     * @param {string} id Konto-Id.
     */
    async delete(id) {
        const account = await this.get(id);
        if (!account) return;

        await this.index.update(index => {
            if (index.emails[account.email] === id) delete index.emails[account.email];
            Object.keys(index.credentials).forEach(key => {
                if (index.credentials[key] === id) delete index.credentials[key];
            });
        });
        await fs.rm(this.accountDir(id), { recursive: true, force: true });
        this.accounts.delete(id);
    }

    static hash(value) {
        return crypto.createHash("sha256").update(String(value)).digest("hex");
    }

    /**
     * Neue Wiederherstellungscodes (im Konto nur als Hash).
     * @param {number} count Anzahl.
     * @returns {{codes: string[], hashes: string[]}}
     */
    static createRecoveryCodes(count) {
        const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        const codes = Array.from({ length: count }, () => {
            const bytes = crypto.randomBytes(10);
            const chars = [...bytes].map(byte => alphabet[byte % alphabet.length]).join("");
            return `${chars.slice(0, 5)}-${chars.slice(5)}`;
        });
        return { codes, hashes: codes.map(code => AccountStore.hash(AccountStore.normalizeCode(code))) };
    }

    static normalizeCode(code) {
        return String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    }
}
