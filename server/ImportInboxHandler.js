// server/ImportInboxHandler.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { AccessControl } from "./AccessControl.js";
import { RateLimiter } from "./RateLimiter.js";
import { Logger } from "./Logger.js";

/**
 * Übergabe vom Lesezeichen "Stelle importieren" an ein neu geöffnetes App-Fenster.
 *
 * Manche Seiten (z. B. LinkedIn) trennen die Verbindung zu Fenstern, die sie öffnen (Cross-Origin-Opener-Policy) -
 * dann kommt die Nachricht des Lesezeichens nie in der App an. Deshalb schickt das Lesezeichen die Seite, die der
 * Benutzer gerade sieht, als Formular direkt in das neue Fenster:
 *   POST /api/import-inbox   (Formular: url, html, aboutUrl, aboutHtml) -> legt sie kurz ab, 303 zur App mit ?importToken=
 *   GET  /api/import-inbox?token=...  (nur die eigene Seite) -> liefert sie einmal aus und löscht sie
 * Abgelegt in data/import-inbox/<token>.json, höchstens 10 Minuten. Der Server ruft dabei nichts ab - er reicht nur
 * weiter, was der Browser des Benutzers geschickt hat.
 */
export class ImportInboxHandler {
    static PATH = "/api/import-inbox";
    static TTL_MS = 10 * 60 * 1000;
    static MAX_BYTES = 6 * 1024 * 1024;
    static MAX_FILES = 300;

    constructor({ dataDir, now = Date.now, rateLimiter = new RateLimiter(30, 10 * 60 * 1000) }) {
        this.dir = path.join(path.resolve(dataDir), "import-inbox");
        this.now = now;
        this.rateLimiter = rateLimiter;
    }

    static validUrl(value, max = 2000) {
        const text = String(value ?? "");
        if (!text || text.length > max) return "";
        try {
            const url = new URL(text);
            return /^https?:$/.test(url.protocol) ? url.href : "";
        } catch {
            return "";
        }
    }

    file(token) {
        return path.join(this.dir, `${token}.json`);
    }

    async cleanup() {
        let names = [];
        try {
            names = await fs.readdir(this.dir);
        } catch {
            return;
        }
        const entries = [];
        for (const name of names.filter(item => item.endsWith(".json"))) {
            const stat = await fs.stat(path.join(this.dir, name)).catch(() => null);
            if (stat) entries.push({ name, time: stat.mtimeMs });
        }
        const old = entries.filter(entry => this.now() - entry.time > ImportInboxHandler.TTL_MS);
        const tooMany = entries.filter(entry => !old.includes(entry)).sort((a, b) => a.time - b.time).slice(0, Math.max(0, entries.length - old.length - ImportInboxHandler.MAX_FILES + 1));
        await Promise.all([...old, ...tooMany].map(entry => fs.rm(path.join(this.dir, entry.name), { force: true })));
    }

    async readForm(req) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > ImportInboxHandler.MAX_BYTES) throw Object.assign(new Error("Die Seite ist zu groß."), { status: 413 });
            chunks.push(chunk);
        }
        return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
    }

    send(res, status, body, headers = {}) {
        res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers });
        res.end(body);
    }

    /** @returns {Promise<boolean>} true, wenn die Route bearbeitet wurde. */
    async handle(req, res, url, method) {
        if (url.pathname !== ImportInboxHandler.PATH) return false;
        try {
            if (method === "POST") await this.receive(req, res);
            else if (method === "GET") await this.deliver(req, res, url);
            else this.send(res, 405, "Nicht erlaubt.");
        } catch (error) {
            if (!error.status) Logger.logError("ImportInboxHandler", error);
            this.send(res, error.status ?? 500, `<p>${error.status ? error.message : "Die Seite konnte nicht übergeben werden."}</p>`);
        }
        return true;
    }

    /** Formular vom Lesezeichen (aus dem Tab der Stellenanzeige, daher fremde Herkunft). */
    async receive(req, res) {
        if (!this.rateLimiter.allow(AccessControl.clientIp(req))) {
            this.send(res, 429, "<p>Zu viele Übertragungen in kurzer Zeit. Bitte kurz warten.</p>");
            return;
        }
        if (!String(req.headers["content-type"] ?? "").includes("application/x-www-form-urlencoded")) {
            this.send(res, 415, "<p>Formular erwartet.</p>");
            return;
        }
        const form = await this.readForm(req);
        const pageUrl = ImportInboxHandler.validUrl(form.get("url"));
        const html = String(form.get("html") ?? "");
        if (!pageUrl || !html) {
            this.send(res, 400, "<p>Keine Seite übergeben.</p>");
            return;
        }
        const aboutUrl = ImportInboxHandler.validUrl(form.get("aboutUrl"));
        const entry = {
            url: pageUrl,
            html,
            aboutUrl,
            aboutHtml: aboutUrl ? String(form.get("aboutHtml") ?? "") : "",
            version: Number(form.get("version")) || 0,
            createdAt: new Date(this.now()).toISOString()
        };
        await this.cleanup();
        await fs.mkdir(this.dir, { recursive: true });
        const token = crypto.randomBytes(24).toString("base64url");
        await fs.writeFile(this.file(token), JSON.stringify(entry), "utf8");
        this.send(res, 303, "", { Location: `/?importToken=${token}` });
    }

    /** Die App holt die Seite einmal ab. */
    async deliver(req, res, url) {
        const sendJson = (status, body) => {
            res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            res.end(JSON.stringify(body));
        };
        if (!AccessControl.isSameOrigin(req)) return sendJson(403, { error: "Anfrage nicht erlaubt." });
        const token = String(url.searchParams.get("token") ?? "");
        if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return sendJson(400, { error: "Ungültige Kennung." });
        let entry;
        try {
            entry = JSON.parse(await fs.readFile(this.file(token), "utf8"));
        } catch {
            return sendJson(404, { error: "Die Seite ist nicht (mehr) da - bitte das Lesezeichen noch einmal anklicken." });
        }
        await fs.rm(this.file(token), { force: true });
        if (this.now() - Date.parse(entry.createdAt) > ImportInboxHandler.TTL_MS) return sendJson(404, { error: "Die Übergabe ist abgelaufen - bitte das Lesezeichen noch einmal anklicken." });
        return sendJson(200, { page: entry });
    }
}
