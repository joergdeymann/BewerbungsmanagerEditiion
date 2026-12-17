// server/ai/AiHandler.js
import { AccessControl } from "../AccessControl.js";
import { RateLimiter } from "../RateLimiter.js";
import { AccountHandler } from "../account/AccountHandler.js";
import { Logger } from "../Logger.js";
import { AiCredit } from "./AiCredit.js";
import { AiUsageLog } from "./AiUsageLog.js";

/**
 * KI für das Anschreiben (Routen /api/ai/...). Schnittstelle wie OpenAI (chat/completions).
 * - GET  /api/ai/status        : Dienst eingerichtet?, Guthaben und Preis je Anschreiben (angemeldet)
 * - GET  /api/ai/credit        : Guthaben und Verlauf (angemeldet)
 * - POST /api/ai/cover-letter  : { mode, system, prompt, model? } -> { text, balanceCents? }
 *     own        = Mistral mit Schlüssel des Benutzers (Kopf X-AI-Key)
 *     openrouter = OpenRouter (kostenlose Modelle) mit Schlüssel des Benutzers (Kopf X-AI-Key)
 *     service    = Mistral mit Schlüssel des Betreibers (AI_API_KEY), bezahlt aus dem KI-Guthaben des Kontos
 *                  (AI_PRICE_CENTS je Anschreiben; wird vorher abgebucht und bei einem Fehler zurückgebucht)
 * Schlüssel der Benutzer werden nur weitergereicht, nie gespeichert oder protokolliert.
 * Inhalte (Lebenslauf, Anzeige, Antwort) werden nicht gespeichert und nicht protokolliert.
 */
export class AiHandler {
    static BASE_URL = "https://api.mistral.ai/v1";
    static MODEL = "mistral-small-latest";
    static OPENROUTER_URL = "https://openrouter.ai/api/v1";
    // Verteilt jede Anfrage auf ein gerade verfügbares kostenloses Modell (die Liste der freien Modelle ändert sich oft)
    static OPENROUTER_MODEL = "openrouter/free";
    static PRICE_CENTS = 5;
    static MAX_BODY = 200 * 1024;
    static MAX_PROMPT = 60000;
    static TIMEOUT_MS = 90 * 1000;

    /**
     * @param {object} options
     * @param {object} options.accounts AccountStore (für Monatslimit und Laufzeit).
     * @param {object} [options.env] Umgebung (AI_API_KEY, AI_MODEL, AI_MONTHLY_LIMIT, AI_BASE_URL).
     * @param {Function} [options.fetch] fetch (Tests).
     * @param {Function} [options.now] Uhr (Tests).
     */
    constructor({ accounts, env = process.env, fetch: fetchImpl = globalThis.fetch, now = Date.now, limiter, usageLog = null, prices = null } = {}) {
        // Preise je 1 Mio. Tokens (monatlich aktualisiert, server/ai/AiPrices.js); ohne: Einstellungen/Standard
        this.prices = prices;
        this.accounts = accounts;
        // Kosten je Anfrage mit dem Schlüssel des Betreibers (Adminbereich → KI); ohne: nichts mitschreiben
        this.usageLog = usageLog;
        this.env = env;
        this.fetch = fetchImpl;
        this.now = now;
        // Höchstens 10 Anfragen je 10 Minuten und IP (schützt beide Schlüssel vor Missbrauch)
        this.limiter = limiter ?? new RateLimiter(10, 10 * 60 * 1000, now);
    }

    get serviceKey() {
        return String(this.env.AI_API_KEY ?? "").trim();
    }

    get model() {
        return String(this.env.AI_MODEL ?? "").trim() || AiHandler.MODEL;
    }

    /** Preis je Anschreiben in Cent (KI des Anbieters, aus dem Guthaben). */
    get priceCents() {
        return AiHandler.priceFromEnv(this.env);
    }

    /** Preis je Anschreiben aus den Einstellungen (auch für den Bezahlbaustein: Anzahl je Aufladung). */
    static priceFromEnv(env = process.env) {
        const value = Number(env.AI_PRICE_CENTS);
        return Number.isFinite(value) && value >= 1 ? Math.round(value) : AiHandler.PRICE_CENTS;
    }

    /** KI des Bewerbungsmanagers eingerichtet (Schlüssel des Betreibers)? Ohne: kein Aufladen, kein Guthaben-Bereich. */
    static serviceFromEnv(env = process.env) {
        return String(env.AI_API_KEY ?? "").trim() !== "";
    }

    get baseUrl() {
        return (String(this.env.AI_BASE_URL ?? "").trim() || AiHandler.BASE_URL).replace(/\/+$/, "");
    }

    get openRouterUrl() {
        return (String(this.env.OPENROUTER_BASE_URL ?? "").trim() || AiHandler.OPENROUTER_URL).replace(/\/+$/, "");
    }

    async handle(req, res, pathname, method) {
        if (!pathname.startsWith("/api/ai/")) return false;
        try {
            if (pathname === "/api/ai/status" && method === "GET") {
                this.send(res, 200, this.status(req.account));
                return true;
            }
            if (pathname === "/api/ai/credit" && method === "GET") {
                if (!req.account) throw new AiError(401, "Bitte anmelden.");
                this.send(res, 200, { ...this.status(req.account), history: AiCredit.history(req.account) });
                return true;
            }
            if (pathname === "/api/ai/cover-letter" && method === "POST") {
                if (!AccessControl.isSameOrigin(req)) throw new AiError(403, "Anfrage nicht erlaubt.");
                if (!this.limiter.allow(AccessControl.clientIp(req))) throw new AiError(429, "Zu viele Anfragen. Bitte in ein paar Minuten noch einmal versuchen.");
                const body = await AccountHandler.readJson(req, AiHandler.MAX_BODY);
                const result = await this.coverLetter(req, body);
                this.send(res, 200, result);
                return true;
            }
            this.send(res, 404, { error: "Unbekannte Anfrage." });
        } catch (error) {
            const status = Number(error.status) || 500;
            if (!(error instanceof AiError) && status >= 500) Logger.logError("AiHandler", error.message);
            if (!res.headersSent) this.send(res, status, { error: status >= 500 && !(error instanceof AiError) ? "Interner Fehler bei der KI-Anfrage." : error.message });
        }
        return true;
    }

    status(account) {
        const balance = AiCredit.balance(account);
        return {
            provider: "Mistral AI (Frankreich)",
            model: this.model,
            serviceAvailable: !!this.serviceKey,
            loggedIn: !!account,
            balanceCents: balance,
            priceCents: this.priceCents,
            letters: Math.floor(balance / this.priceCents),
            openRouterModel: AiHandler.OPENROUTER_MODEL,
            // Eigener LanguageTool-Server eingerichtet: Prüfung auch automatisch
            spellCheckOwn: /^https?:\/\//i.test(String(this.env.LANGUAGETOOL_URL ?? "").trim())
        };
    }

    async coverLetter(req, body) {
        const system = String(body.system ?? "");
        const prompt = String(body.prompt ?? "");
        if (!prompt.trim()) throw new AiError(400, "Kein Auftrag übergeben.");
        if (system.length + prompt.length > AiHandler.MAX_PROMPT) throw new AiError(413, "Die Texte sind zu lang. Bitte einzelne Texte abwählen oder kürzen.");

        if (body.mode === "own" || body.mode === "openrouter") {
            const key = String(req.headers["x-ai-key"] ?? "").trim();
            if (!/^[A-Za-z0-9._\-]{16,200}$/.test(key)) throw new AiError(400, "Bitte zuerst einen gültigen eigenen KI-Schlüssel eintragen.");
            if (body.mode === "own") return { text: await this.complete(key, system, prompt) };
            const model = String(body.model ?? "").trim() || AiHandler.OPENROUTER_MODEL;
            // Nur kostenlose Modelle (endet auf :free) oder der Verteiler openrouter/free - nie kostenpflichtige
            if (!/^[a-z0-9._\-]+\/[a-z0-9._\-]+(:free)?$/i.test(model) || !(model === AiHandler.OPENROUTER_MODEL || model.endsWith(":free"))) {
                throw new AiError(400, "Bitte ein kostenloses Modell wählen (Name endet auf :free) oder openrouter/free.");
            }
            return { text: await this.complete(key, system, prompt, { baseUrl: this.openRouterUrl, model, openRouter: true }) };
        }

        if (body.mode !== "service") throw new AiError(400, "Unbekannter Weg.");
        if (!this.serviceKey) throw new AiError(503, "Die KI des Bewerbungsmanagers ist noch nicht eingerichtet. Bitte den kostenlosen Weg über einen KI-Chat oder einen eigenen Schlüssel nutzen.");
        const account = req.account;
        if (!account) throw new AiError(401, "Bitte anmelden - die KI des Bewerbungsmanagers wird aus dem KI-Guthaben des Kontos bezahlt.");

        // Vorher abbuchen (verhindert, dass gleichzeitige Anfragen das Guthaben überziehen), bei Fehler zurückbuchen
        const price = this.priceCents;
        let balance = 0;
        await this.accounts.update(account.id, current => {
            if (AiCredit.balance(current) < price) throw new AiError(402, `Das KI-Guthaben reicht nicht (${AiHandler.money(AiCredit.balance(current))}, ein Anschreiben kostet ${AiHandler.money(price)}). Bitte aufladen.`);
            balance = AiCredit.book(current, -price, "use", "Anschreiben", this.now());
        });
        try {
            const { text, usage } = await this.completeWithUsage(this.serviceKey, system, prompt);
            if (this.usageLog) {
                // Nur Zahlen (Tokens, Kosten, Abbuchung) - kein Inhalt; Konto gekürzt
                await this.usageLog.record({
                    account: String(account.id ?? "").slice(0, 8),
                    model: this.model,
                    inputTokens: usage?.prompt_tokens,
                    outputTokens: usage?.completion_tokens,
                    chargedCents: price
                }, this.prices ? await this.prices.rates().catch(() => AiUsageLog.rates(this.env)) : AiUsageLog.rates(this.env))
                    .catch(error => Logger.logError("AiHandler.usageLog", error));
            }
            return { text, balanceCents: balance, priceCents: price };
        } catch (error) {
            await this.accounts.update(account.id, current => {
                AiCredit.book(current, price, "return", "KI-Fehler", this.now());
            });
            throw error;
        }
    }

    static money(cents) {
        return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
    }

    /**
     * Anfrage an den Anbieter.
     * @returns {Promise<string>} Antwort (Text).
     */
    async complete(key, system, prompt, options = {}) {
        return (await this.completeWithUsage(key, system, prompt, options)).text;
    }

    /**
     * Anfrage an den Anbieter mit Verbrauch.
     * @returns {Promise<{text: string, usage: {prompt_tokens?: number, completion_tokens?: number}|null}>}
     */
    async completeWithUsage(key, system, prompt, { baseUrl = this.baseUrl, model = this.model, openRouter = false } = {}) {
        let response;
        const headers = { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${key}` };
        if (openRouter) {
            // Kennzeichnung der App bei OpenRouter (optional, ohne Benutzerdaten)
            const app = String(this.env.APP_URL ?? "").trim();
            if (app) headers["HTTP-Referer"] = app;
            headers["X-Title"] = "Bewerbungsmanager";
        }
        try {
            response = await this.fetch(`${baseUrl}/chat/completions`, {
                method: "POST",
                headers,
                body: JSON.stringify({
                    model,
                    temperature: 0.6,
                    max_tokens: 2200,
                    messages: [
                        { role: "system", content: system },
                        { role: "user", content: prompt }
                    ]
                }),
                signal: AbortSignal.timeout(AiHandler.TIMEOUT_MS)
            });
        } catch {
            throw new AiError(502, "Die KI ist gerade nicht erreichbar. Bitte später noch einmal versuchen.");
        }

        if (response.status === 401 || response.status === 403) {
            throw new AiError(400, "Der KI-Schlüssel wurde abgelehnt. Bitte den Schlüssel prüfen.");
        }
        if (response.status === 429) {
            throw new AiError(429, openRouter
                ? "OpenRouter meldet: Limit erreicht (kostenlos 20 Anfragen je Minute und 50 je Tag) oder das kostenlose Modell ist gerade ausgelastet. Bitte später noch einmal versuchen."
                : "Die KI meldet: Limit erreicht. Bitte in ein paar Minuten noch einmal versuchen.");
        }
        if (response.status === 402 && openRouter) throw new AiError(402, "OpenRouter meldet ein negatives Guthaben - dann gehen auch kostenlose Modelle nicht. Bitte bei OpenRouter prüfen.");
        if (response.status === 402) throw new AiError(402, "Mistral meldet: Für die Schnittstelle fehlt Guthaben. Bei Mistral unter Admin → Abrechnung Credits kaufen und unter Abrechnung → Abonnement \"API Pay-as-you-go\" aktivieren.");
        if (!response.ok) throw new AiError(502, `Die KI hat einen Fehler gemeldet (${response.status}). Bitte später noch einmal versuchen.`);

        const data = await response.json().catch(() => null);
        const text = data?.choices?.[0]?.message?.content;
        const value = Array.isArray(text) ? text.map(part => part?.text ?? "").join("") : String(text ?? "");
        if (!value.trim()) throw new AiError(502, "Die KI hat keinen Text geliefert. Bitte noch einmal versuchen.");
        return { text: value, usage: data?.usage && typeof data.usage === "object" ? data.usage : null };
    }

    send(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(body));
    }
}

export class AiError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
