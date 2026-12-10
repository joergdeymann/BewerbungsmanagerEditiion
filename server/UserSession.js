// server/UserSession.js
import crypto from "node:crypto";
import { SecurityConstants } from "./SecurityConstants.js";

/**
 * Benutzer ohne Anmeldung: Jeder Browser bekommt beim ersten Besuch eine zufällige Kennung als Cookie
 * (HttpOnly, SameSite=Lax, über HTTPS Secure). Die Kennung liegt nur auf dem Rechner des Nutzers; der Server
 * kennt nur die daraus abgeleitete Benutzer-Id (SHA-256), mit der die Dateien des Nutzers abgelegt werden.
 * Gültig 30 Tage, jede Nutzung verlängert sie.
 */
export class UserSession {
    static TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;
    static ID_REGEX = /^[0-9a-f]{32}$/;

    constructor(now = Date.now) {
        this.now = now;
        this.refreshed = new Map();
    }

    /**
     * Ermittelt die Benutzer-Id der Anfrage, legt bei Bedarf eine neue Kennung an und setzt oder erneuert das
     * Cookie (höchstens einmal je Stunde und Benutzer).
     * @param {import("node:http").IncomingMessage} req Anfrage.
     * @param {import("node:http").ServerResponse} res Antwort (für Set-Cookie).
     * @returns {string} Benutzer-Id (32 Hex-Zeichen).
     */
    resolve(req, res) {
        let token = UserSession.readCookie(req.headers.cookie, SecurityConstants.USER_COOKIE);
        const isNew = !token || !UserSession.TOKEN_REGEX.test(token);
        if (isNew) token = crypto.randomBytes(32).toString("base64url");

        const id = UserSession.idFor(token);
        const now = this.now();
        const last = this.refreshed.get(id) ?? 0;

        if (isNew || now - last >= SecurityConstants.USER_REFRESH_MS) {
            res.setHeader("Set-Cookie", this.cookie(token, req));
            this.refreshed.set(id, now);
            this.cleanupMemory(now);
        }

        return id;
    }

    /**
     * @param {string} token Kennung aus dem Cookie.
     * @returns {string} Benutzer-Id.
     */
    static idFor(token) {
        return crypto.createHash("sha256").update(token).digest("hex").slice(0, 32);
    }

    cookie(token, req) {
        const maxAge = SecurityConstants.USER_MAX_AGE_DAYS * 24 * 60 * 60;
        const secure = req.socket?.encrypted || String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
        return `${SecurityConstants.USER_COOKIE}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
    }

    static readCookie(header = "", name) {
        for (const part of String(header).split(";")) {
            const index = part.indexOf("=");
            if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
        }
        return null;
    }

    cleanupMemory(now) {
        if (this.refreshed.size < 10000) return;
        this.refreshed.forEach((time, id) => {
            if (now - time >= SecurityConstants.USER_REFRESH_MS) this.refreshed.delete(id);
        });
    }
}
