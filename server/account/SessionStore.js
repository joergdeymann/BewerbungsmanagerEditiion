// server/account/SessionStore.js
import path from "node:path";
import crypto from "node:crypto";
import { JsonFileStore } from "./JsonFileStore.js";
import { AccountConstants } from "./AccountConstants.js";

/**
 * Angemeldete Sitzungen: Cookie bm_session mit zufälligem Wert; gespeichert wird nur dessen Hash
 * (data/sessions.json). Gültig 30 Tage, jede Nutzung verlängert (höchstens einmal je Stunde).
 */
export class SessionStore {
    constructor(dataDir, now = Date.now) {
        this.file = new JsonFileStore(path.join(path.resolve(dataDir), "sessions.json"), () => ({}));
        this.now = now;
    }

    static hash(token) {
        return crypto.createHash("sha256").update(token).digest("hex");
    }

    get lifetimeMs() {
        return AccountConstants.SESSION_DAYS * 24 * 60 * 60 * 1000;
    }

    /**
     * @param {string} accountId Konto-Id.
     * @returns {Promise<string>} Wert für das Cookie.
     */
    async create(accountId) {
        const token = crypto.randomBytes(32).toString("base64url");
        const now = this.now();
        await this.file.update(sessions => {
            this.prune(sessions, now);
            sessions[SessionStore.hash(token)] = { accountId, createdAt: now, lastSeen: now, expiresAt: now + this.lifetimeMs };
        });
        return token;
    }

    /**
     * @param {string|null} token Wert aus dem Cookie.
     * @returns {Promise<{accountId: string, refresh: boolean}|null>} refresh: Cookie erneuern.
     */
    async resolve(token) {
        if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
        const sessions = await this.file.read();
        const key = SessionStore.hash(token);
        const session = sessions[key];
        const now = this.now();
        if (!session || session.expiresAt <= now) return null;

        if (now - session.lastSeen >= AccountConstants.SESSION_REFRESH_MS) {
            await this.file.update(all => {
                if (!all[key]) return;
                all[key].lastSeen = now;
                all[key].expiresAt = now + this.lifetimeMs;
            });
            return { accountId: session.accountId, refresh: true };
        }
        return { accountId: session.accountId, refresh: false };
    }

    async remove(token) {
        if (!token) return;
        await this.file.update(sessions => { delete sessions[SessionStore.hash(token)]; });
    }

    async removeAccount(accountId) {
        await this.file.update(sessions => {
            Object.keys(sessions).forEach(key => {
                if (sessions[key].accountId === accountId) delete sessions[key];
            });
        });
    }

    prune(sessions, now) {
        Object.keys(sessions).forEach(key => {
            if (sessions[key].expiresAt <= now) delete sessions[key];
        });
    }

    /**
     * @param {string} token Wert.
     * @param {boolean} secure Nur über HTTPS.
     * @returns {string} Set-Cookie-Wert.
     */
    cookie(token, secure) {
        const maxAge = AccountConstants.SESSION_DAYS * 24 * 60 * 60;
        return `${AccountConstants.SESSION_COOKIE}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
    }

    clearCookie(secure) {
        return `${AccountConstants.SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
    }
}
