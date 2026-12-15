// server/ai/SpellCheckHandler.js
import { AccessControl } from "../AccessControl.js";
import { RateLimiter } from "../RateLimiter.js";
import { AccountHandler } from "../account/AccountHandler.js";
import { Logger } from "../Logger.js";

/**
 * POST /api/spellcheck { text } -> { matches } - Rechtschreibprüfung mit LanguageTool.
 * Ziel: eigener LanguageTool-Server (LANGUAGETOOL_URL, z.B. http://127.0.0.1:8081) oder - nur als Ersatz, wenn der
 * Browser die öffentliche Schnittstelle nicht direkt erreicht - api.languagetool.org (dort 20 Anfragen je Minute
 * und IP; alle Benutzer teilen sich die IP des Servers, daher eigene, knappere Grenzen).
 * Der Text wird weder gespeichert noch protokolliert.
 */
export class SpellCheckHandler {
    static PUBLIC_URL = "https://api.languagetool.org/v2/check";
    static MAX_CHARS = 20000;

    constructor({ env = process.env, fetch: fetchImpl = globalThis.fetch, now = Date.now } = {}) {
        this.env = env;
        this.fetch = fetchImpl;
        this.userLimiter = new RateLimiter(10, 60 * 1000, now);
        // Öffentliche Schnittstelle: höchstens 15 Anfragen je Minute für den ganzen Server (Grenze dort: 20)
        this.publicLimiter = new RateLimiter(15, 60 * 1000, now);
    }

    /** Eigener Server: Adresse der Prüfung (…/v2/check) oder null. */
    get ownUrl() {
        const value = String(this.env.LANGUAGETOOL_URL ?? "").trim().replace(/\/+$/, "");
        if (!/^https?:\/\//i.test(value)) return null;
        return /\/check$/.test(value) ? value : `${value}/v2/check`;
    }

    async handle(req, res, pathname, method) {
        if (pathname !== "/api/spellcheck") return false;
        try {
            if (method !== "POST") throw Object.assign(new Error("Unbekannte Anfrage."), { status: 404 });
            if (!AccessControl.isSameOrigin(req)) throw Object.assign(new Error("Anfrage nicht erlaubt."), { status: 403 });
            if (!this.userLimiter.allow(AccessControl.clientIp(req))) throw Object.assign(new Error("Zu viele Prüfungen in kurzer Zeit. Bitte eine Minute warten."), { status: 429 });
            const body = await AccountHandler.readJson(req, 64 * 1024);
            const text = String(body.text ?? "");
            if (!text.trim()) return this.send(res, 200, { matches: [] });
            if (text.length > SpellCheckHandler.MAX_CHARS) throw Object.assign(new Error("Der Text ist zu lang für die Prüfung."), { status: 413 });
            const own = this.ownUrl;
            if (!own && !this.publicLimiter.allow("all")) throw Object.assign(new Error("Die Rechtschreibprüfung ist gerade ausgelastet. Bitte gleich noch einmal versuchen."), { status: 429 });
            this.send(res, 200, { matches: await this.check(own ?? SpellCheckHandler.PUBLIC_URL, text) });
        } catch (error) {
            const status = Number(error.status) || 502;
            if (status >= 500 && !error.expected) Logger.logError("SpellCheckHandler", error.message);
            this.send(res, status, { error: status >= 500 ? "Die Rechtschreibprüfung ist gerade nicht erreichbar." : error.message });
        }
        return true;
    }

    async check(url, text) {
        const response = await this.fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
            body: new URLSearchParams({ text, language: "de-DE" }).toString(),
            signal: AbortSignal.timeout(20000)
        });
        if (response.status === 429) throw Object.assign(new Error("Die Rechtschreibprüfung ist gerade ausgelastet. Bitte gleich noch einmal versuchen."), { status: 429 });
        if (!response.ok) throw Object.assign(new Error(`LanguageTool ${response.status}`), { status: 502 });
        const data = await response.json();
        // Nur, was die App braucht
        return (data.matches ?? []).map(match => ({
            offset: match.offset,
            length: match.length,
            message: match.message,
            shortMessage: match.shortMessage,
            replacements: (match.replacements ?? []).slice(0, 5).map(item => ({ value: item.value })),
            rule: {
                id: String(match.rule?.id ?? ""),
                issueType: String(match.rule?.issueType ?? ""),
                category: { id: String(match.rule?.category?.id ?? ""), name: match.rule?.category?.name ?? "" }
            }
        }));
    }

    send(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(body));
        return true;
    }
}
