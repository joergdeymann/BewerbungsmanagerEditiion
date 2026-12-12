// server/admin/AdminAuth.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { JsonFileStore } from "../account/JsonFileStore.js";
import { Cookies } from "../Cookies.js";
import { AccessControl } from "../AccessControl.js";
import { RateLimiter } from "../RateLimiter.js";
import { WebAuthn } from "../account/WebAuthn.js";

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
 * - Bequemer: Passkeys für den Adminbereich (Fingerabdruck/Gesicht/PIN, z.B. im Google-Passwortmanager
 *   gespeichert). Einrichten nur angemeldet; gespeichert in data/admin-passkeys.json (nur öffentliche Schlüssel).
 *   Der Admin-Schlüssel bleibt als Notzugang. "Admin-Schlüssel erneuern" löscht auch alle Admin-Passkeys
 *   (falls jemand mit dem alten Schlüssel einen eigenen Passkey hinterlegt hat).
 *
 * Routen: POST /api/admin/login {key}, POST /api/admin/logout, GET /api/admin/whoami,
 *         POST /api/admin/new-key (nur angemeldet),
 *         POST /api/admin/passkey/login-options, POST /api/admin/passkey/login {challengeId, credential},
 *         GET /api/admin/passkeys, POST /api/admin/passkey/register-options, POST /api/admin/passkey/register
 *         {challengeId, credential, name}, POST /api/admin/passkey/delete {id} (die letzten drei nur angemeldet)
 */
export class AdminAuth {
    static COOKIE = "bm_admin";
    static SESSION_MS = 12 * 60 * 60 * 1000;
    static KEY_FILE = "admin-key.txt";
    // Ohne Anmeldung erreichbar (Anmeldeseite)
    static PUBLIC_PAGES = ["/admin/login.html", "/admin/login.js", "/admin/admin.css"];
    static CHALLENGE_MS = 5 * 60 * 1000;
    static MAX_PASSKEYS = 10;

    /**
     * @param {{dataDir: string, enabled?: Function, now?: Function, log?: Function}} options
     */
    constructor({ dataDir, enabled = () => AccessControl.isHosted() || process.env.ADMIN_WEB_LOGIN === "1", now = Date.now, log = console.log }) {
        this.dataDir = path.resolve(dataDir);
        this.keyFile = path.join(this.dataDir, AdminAuth.KEY_FILE);
        this.sessions = new JsonFileStore(path.join(this.dataDir, "admin-sessions.json"), () => ({}));
        this.passkeys = new JsonFileStore(path.join(this.dataDir, "admin-passkeys.json"), () => ({ userHandle: null, list: [] }));
        this.challenges = new JsonFileStore(path.join(this.dataDir, "admin-challenges.json"), () => ({}));
        this.enabled = enabled;
        this.now = now;
        this.log = log;
        this.ipLimiter = new RateLimiter(10, 60 * 60 * 1000, now);
        this.totalLimiter = new RateLimiter(30, 60 * 60 * 1000, now);
        this.optionsLimiter = new RateLimiter(60, 60 * 60 * 1000, now);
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

    static async readJson(req, limit = 4096) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > limit) throw Object.assign(new Error("Anfrage zu groß."), { status: 413 });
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
        if (!routes.includes(pathname) && !pathname.startsWith("/api/admin/passkey")) return false;
        if (!this.enabled()) return AdminAuth.json(res, 404, { error: "Nicht gefunden." });
        if (method === "POST" && !AccessControl.isSameOrigin(req)) return AdminAuth.json(res, 403, { error: "Nicht erlaubt." });

        if (pathname === "/api/admin/whoami" && method === "GET") {
            const passkeys = (await this.passkeys.read()).list.length;
            return AdminAuth.json(res, 200, { admin: AccessControl.isAdmin(req), webLogin: true, passkeys: passkeys > 0 });
        }

        if (pathname.startsWith("/api/admin/passkey")) {
            try {
                return await this.handlePasskey(req, res, pathname, method);
            } catch (error) {
                const status = error.status ?? (error.name === "WebAuthnError" ? 400 : 500);
                if (status === 500) this.log(`[Admin] Passkey-Fehler: ${error.message}`);
                return AdminAuth.json(res, status, { error: status === 500 ? "Interner Fehler." : error.message });
            }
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
            await this.startSession(req, res, ip, "Schlüssel");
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
            // Passkeys, die mit dem alten Schlüssel eingerichtet wurden, gelten nicht mehr
            await this.passkeys.update(data => { data.list = []; });
            // Alle anderen Sitzungen beenden
            const own = AdminAuth.hash(req.adminToken);
            await this.sessions.update(data => { for (const hash of Object.keys(data)) if (hash !== own) delete data[hash]; });
            return AdminAuth.json(res, 200, { key });
        }

        return AdminAuth.json(res, 405, { error: "Methode nicht erlaubt." });
    }

    /** Neue Admin-Sitzung (Cookie) - nach Schlüssel oder Passkey. */
    async startSession(req, res, ip, via) {
        const token = crypto.randomBytes(32).toString("base64url");
        const now = this.now();
        await this.sessions.update(data => {
            for (const [hash, entry] of Object.entries(data)) if (entry.expires <= now) delete data[hash];
            data[AdminAuth.hash(token)] = { createdAt: new Date(now).toISOString(), expires: now + AdminAuth.SESSION_MS, ip, via };
        });
        Cookies.append(res, this.cookie(token, Math.floor(AdminAuth.SESSION_MS / 1000), AccessControl.isHttps(req)));
        this.log(`[Admin] Angemeldet von ${ip} (${via})`);
    }

    static fail(status, message) {
        return Object.assign(new Error(message), { status });
    }

    /** Einmal-Challenge ablegen (Datei: mehrere Prozesse im Webhosting). */
    async newChallenge(purpose) {
        const challenge = WebAuthn.challenge();
        const id = crypto.randomBytes(16).toString("base64url");
        const now = this.now();
        await this.challenges.update(data => {
            for (const [key, entry] of Object.entries(data)) if (entry.expires <= now) delete data[key];
            data[id] = { challenge, purpose, expires: now + AdminAuth.CHALLENGE_MS };
        });
        return { id, challenge };
    }

    async takeChallenge(id, purpose) {
        let entry = null;
        await this.challenges.update(data => {
            entry = data[String(id ?? "")] ?? null;
            if (entry) delete data[String(id)];
        });
        if (!entry || entry.purpose !== purpose || entry.expires <= this.now()) {
            throw AdminAuth.fail(400, "Die Anfrage ist abgelaufen. Bitte erneut versuchen.");
        }
        return entry.challenge;
    }

    async handlePasskey(req, res, pathname, method) {
        const ip = AccessControl.clientIp(req);
        const { origin, hostname } = AccessControl.appOrigin(req);

        // ----- Anmelden (ohne Sitzung) -----
        if (pathname === "/api/admin/passkey/login-options" && method === "POST") {
            if (!this.optionsLimiter.allow(ip)) throw AdminAuth.fail(429, "Zu viele Versuche. Bitte später erneut versuchen.");
            const { list } = await this.passkeys.read();
            if (!list.length) throw AdminAuth.fail(400, "Für den Adminbereich ist noch kein Passkey eingerichtet. Bitte mit dem Admin-Schlüssel anmelden.");
            const { id, challenge } = await this.newChallenge("login");
            return AdminAuth.json(res, 200, { challengeId: id, options: WebAuthn.authenticationOptions({ rpId: hostname, challenge, allowIds: list.map(item => item.id) }) });
        }

        if (pathname === "/api/admin/passkey/login" && method === "POST") {
            if (!this.ipLimiter.allow(ip) || !this.totalLimiter.allow("alle")) {
                throw AdminAuth.fail(429, "Zu viele Versuche. Bitte in einer Stunde erneut versuchen.");
            }
            const body = await AdminAuth.readJson(req, 16 * 1024);
            const challenge = await this.takeChallenge(body.challengeId, "login");
            const credentialId = String(body.credential?.id ?? "");
            const passkey = (await this.passkeys.read()).list.find(item => item.id === credentialId);
            if (!passkey) {
                this.log(`[Admin] Unbekannter Passkey von ${ip}`);
                throw AdminAuth.fail(401, "Dieser Passkey ist für den Adminbereich nicht eingerichtet.");
            }
            let verified;
            try {
                verified = WebAuthn.verifyAuthentication(body.credential, { challenge, origin, rpId: hostname, passkey });
            } catch (error) {
                this.log(`[Admin] Fehlgeschlagene Passkey-Anmeldung von ${ip}: ${error.message}`);
                throw AdminAuth.fail(401, error.message);
            }
            await this.passkeys.update(data => {
                const stored = data.list.find(item => item.id === credentialId);
                if (stored) {
                    stored.counter = verified.counter;
                    stored.lastUsedAt = new Date(this.now()).toISOString();
                }
            });
            await this.startSession(req, res, ip, `Passkey ${passkey.name}`);
            return AdminAuth.json(res, 200, { ok: true });
        }

        // ----- Verwalten (nur angemeldet) -----
        if (!req.adminSession) throw AdminAuth.fail(404, "Nicht gefunden.");

        if (pathname === "/api/admin/passkeys" && method === "GET") {
            const { list } = await this.passkeys.read();
            return AdminAuth.json(res, 200, { passkeys: list.map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt: lastUsedAt ?? null })) });
        }

        if (pathname === "/api/admin/passkey/register-options" && method === "POST") {
            const data = await this.passkeys.update(store => {
                store.userHandle ??= WebAuthn.toBase64Url(crypto.randomBytes(16));
                return store;
            });
            if (data.list.length >= AdminAuth.MAX_PASSKEYS) throw AdminAuth.fail(400, `Höchstens ${AdminAuth.MAX_PASSKEYS} Passkeys - bitte zuerst einen löschen.`);
            const { id, challenge } = await this.newChallenge("register");
            const options = WebAuthn.registrationOptions({
                rpId: hostname, challenge, userHandle: data.userHandle, email: "Admin", excludeIds: data.list.map(item => item.id)
            });
            options.user.displayName = `Admin ${hostname}`;
            options.authenticatorSelection = { residentKey: "required", requireResidentKey: true, userVerification: "required" };
            return AdminAuth.json(res, 200, { challengeId: id, options });
        }

        if (pathname === "/api/admin/passkey/register" && method === "POST") {
            const body = await AdminAuth.readJson(req, 16 * 1024);
            const challenge = await this.takeChallenge(body.challengeId, "register");
            const verified = WebAuthn.verifyRegistration(body.credential, { challenge, origin, rpId: hostname });
            const name = String(body.name ?? "").replace(/[\u0000-\u001F\u007F<>]/g, " ").trim().slice(0, 40) || "Passkey";
            await this.passkeys.update(data => {
                if (data.list.some(item => item.id === verified.id)) throw AdminAuth.fail(400, "Dieser Passkey ist schon eingerichtet.");
                if (data.list.length >= AdminAuth.MAX_PASSKEYS) throw AdminAuth.fail(400, `Höchstens ${AdminAuth.MAX_PASSKEYS} Passkeys.`);
                data.list.push({ id: verified.id, publicKey: verified.publicKey, alg: verified.alg, counter: verified.counter, name, createdAt: new Date(this.now()).toISOString() });
            });
            this.log(`[Admin] Passkey "${name}" eingerichtet von ${ip}`);
            return AdminAuth.json(res, 200, { ok: true, name });
        }

        if (pathname === "/api/admin/passkey/delete" && method === "POST") {
            const body = await AdminAuth.readJson(req);
            let removed = false;
            await this.passkeys.update(data => {
                const before = data.list.length;
                data.list = data.list.filter(item => item.id !== String(body.id ?? ""));
                removed = data.list.length < before;
            });
            if (!removed) throw AdminAuth.fail(404, "Passkey nicht gefunden.");
            return AdminAuth.json(res, 200, { ok: true });
        }

        return AdminAuth.json(res, 405, { error: "Methode nicht erlaubt." });
    }
}
