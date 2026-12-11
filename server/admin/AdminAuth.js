// server/admin/AdminAuth.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { JsonFileStore } from "../account/JsonFileStore.js";
import { Cookies } from "../Cookies.js";
import { AccessControl } from "../AccessControl.js";
import { RateLimiter } from "../RateLimiter.js";

/**
 * Anmeldung im Adminbereich mit dem Admin-Schlüssel - für das Webhosting (Plesk), wo es kein localhost und keinen
 * SSH-Tunnel zum Programm gibt. Auf dem eigenen Server/PC bleibt localhost der Weg (dort ist das hier nur aktiv,
 * wenn ADMIN_WEB_LOGIN=1 gesetzt ist).
 *
 * - Der Schlüssel liegt in data/admin-key.txt (beim ersten Start erzeugt, 43 Zeichen, nur für den Betreiber
 *   lesbar, z.B. im Plesk-Dateimanager). Er kann im Adminbereich erneuert werden.
 * - Nach der Anmeldung gilt eine Sitzung (Cookie bm_admin, HttpOnly, SameSite=Strict) für 12 Stunden;
 *   Sitzungen liegen gehasht in data/admin-sessions.json.
 * - Fehlversuche sind begrenzt (10 je IP und Stunde, 30 insgesamt).
 *
 * Routen: POST /api/admin/login {key}, POST /api/admin/logout, GET /api/admin/whoami,
 *         POST /api/admin/new-key (nur angemeldet)
 */
export class AdminAuth {
    static COOKIE = "bm_admin";
    static SESSION_MS = 12 * 60 * 60 * 1000;
    static KEY_FILE = "admin-key.txt";
    // Ohne Anmeldung erreichbar (Anmeldeseite)
    static PUBLIC_PAGES = ["/admin/login.html", "/admin/login.js", "/admin/admin.css"];

    /**
     * @param {{dataDir: string, enabled?: Function, now?: Function, log?: Function}} options
     */
    constructor({ dataDir, enabled = () => AccessControl.isHosted() || process.env.ADMIN_WEB_LOGIN === "1", now = Date.now, log = console.log }) {
        this.dataDir = path.resolve(dataDir);
        this.keyFile = path.join(this.dataDir, AdminAuth.KEY_FILE);
        this.sessions = new JsonFileStore(path.join(this.dataDir, "admin-sessions.json"), () => ({}));
        this.enabled = enabled;
        this.now = now;
        this.log = log;
        this.ipLimiter = new RateLimiter(10, 60 * 60 * 1000, now);
        this.totalLimiter = new RateLimiter(30, 60 * 60 * 1000, now);
    }

    static hash(value) {
        return crypto.createHash("sha256").update(String(value)).digest("hex");
    }

    /** Schlüssel lesen; fehlt er, einen neuen erzeugen (nur wenn die Anmeldung aktiv ist). */
    async ensureKey() {
        if (!this.enabled()) return null;
        try {
            const key = (await fs.readFile(this.keyFile, "utf-8")).trim();
            if (key.length >= 20) return key;
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
        return this.writeNewKey();
    }

    async writeNewKey() {
        const key = crypto.randomBytes(32).toString("base64url");
        await fs.mkdir(this.dataDir, { recursive: true });
        // wx: nicht überschreiben, falls ein zweiter Prozess gleichzeitig einen anlegt
        try {
            await fs.writeFile(this.keyFile, `${key}\n`, { mode: 0o600, flag: "wx" });
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            return (await fs.readFile(this.keyFile, "utf-8")).trim();
        }
        this.log(`[Admin] Neuer Admin-Schlüssel in ${this.keyFile} (im Plesk-Dateimanager öffnen).`);
        return key;
    }

    /** Sitzung der Anfrage prüfen; setzt req.adminSession. */
    async resolve(req) {
        req.adminSession = false;
        if (!this.enabled()) return false;
        const token = Cookies.read(req.headers.cookie, AdminAuth.COOKIE);
        if (!token) return false;
        const data = await this.sessions.read();
        const entry = data[AdminAuth.hash(token)];
        if (!entry || entry.expires <= this.now()) return false;
        req.adminSession = true;
        req.adminToken = token;
        return true;
    }

    cookie(token, maxAgeSeconds, secure) {
        return `${AdminAuth.COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
    }

    static json(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(body));
        return true;
    }

    static async readJson(req) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > 4096) throw Object.assign(new Error("Anfrage zu groß."), { status: 413 });
            chunks.push(chunk);
        }
        try {
            return JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}");
        } catch {
            return {};
        }
    }

    /**
     * @returns {Promise<boolean>} true, wenn die Anfrage bearbeitet wurde.
     */
    async handle(req, res, pathname, method) {
        const routes = ["/api/admin/login", "/api/admin/logout", "/api/admin/whoami", "/api/admin/new-key"];
        if (!routes.includes(pathname)) return false;
        if (!this.enabled()) return AdminAuth.json(res, 404, { error: "Nicht gefunden." });
        if (method === "POST" && !AccessControl.isSameOrigin(req)) return AdminAuth.json(res, 403, { error: "Nicht erlaubt." });

        if (pathname === "/api/admin/whoami" && method === "GET") {
            return AdminAuth.json(res, 200, { admin: AccessControl.isAdmin(req), webLogin: true });
        }

        if (pathname === "/api/admin/login" && method === "POST") {
            const ip = AccessControl.clientIp(req);
            if (!this.ipLimiter.allow(ip) || !this.totalLimiter.allow("alle")) {
                return AdminAuth.json(res, 429, { error: "Zu viele Versuche. Bitte in einer Stunde erneut versuchen." });
            }
            const body = await AdminAuth.readJson(req);
            const given = String(body.key ?? "").trim();
            const key = await this.ensureKey();
            const ok = key && given.length === key.length
                && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key));
            if (!ok) {
                this.log(`[Admin] Fehlgeschlagene Anmeldung von ${ip}`);
                return AdminAuth.json(res, 401, { error: "Der Admin-Schlüssel stimmt nicht." });
            }
            const token = crypto.randomBytes(32).toString("base64url");
            const now = this.now();
            await this.sessions.update(data => {
                for (const [hash, entry] of Object.entries(data)) if (entry.expires <= now) delete data[hash];
                data[AdminAuth.hash(token)] = { createdAt: new Date(now).toISOString(), expires: now + AdminAuth.SESSION_MS, ip };
            });
            Cookies.append(res, this.cookie(token, Math.floor(AdminAuth.SESSION_MS / 1000), AccessControl.isHttps(req)));
            this.log(`[Admin] Angemeldet von ${ip}`);
            return AdminAuth.json(res, 200, { ok: true });
        }

        if (pathname === "/api/admin/logout" && method === "POST") {
            if (req.adminToken) await this.sessions.update(data => { delete data[AdminAuth.hash(req.adminToken)]; });
            Cookies.append(res, this.cookie("", 0, AccessControl.isHttps(req)));
            return AdminAuth.json(res, 200, { ok: true });
        }

        if (pathname === "/api/admin/new-key" && method === "POST") {
            if (!req.adminSession) return AdminAuth.json(res, 404, { error: "Nicht gefunden." });
            await fs.rm(this.keyFile, { force: true });
            const key = await this.writeNewKey();
            // Alle anderen Sitzungen beenden
            const own = AdminAuth.hash(req.adminToken);
            await this.sessions.update(data => { for (const hash of Object.keys(data)) if (hash !== own) delete data[hash]; });
            return AdminAuth.json(res, 200, { key });
        }

        return AdminAuth.json(res, 405, { error: "Methode nicht erlaubt." });
    }
}
