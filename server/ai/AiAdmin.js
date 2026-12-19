// server/ai/AiAdmin.js
import { AiUsageLog } from "./AiUsageLog.js";

/**
 * Adminbereich → KI (Routen unter /api/admin/ai, nur Admin - Zugriff prüft AdminHandler):
 * - GET  /ai               : Überblick (Kosten je Monat und je Anfrage, echte Kosten neben der Abbuchung beim Kunden,
 *                            Aufladungen bei Mistral, geschätztes Guthaben, Käufe von KI-Guthaben der Benutzer)
 * - GET  /ai/mistral       : Abfrage bei Mistral (Budget/Verbrauch des laufenden Zeitraums) mit AI_API_KEY - kostet keine Tokens
 * - POST /ai/topup         : { date: "JJJJ-MM-TT", amount: "10,00", note, link } Aufladung bei Mistral eintragen (link nur https)
 * - POST /ai/topup-delete  : { id } Aufladung löschen
 * - POST /ai/prices-update : Preise von Mistral jetzt abfragen (sonst monatlich automatisch, AiPrices)
 */
export class AiAdmin {
    static TIMEOUT_MS = 10 * 1000;
    // Abfragen bei Mistral (Beta): Budget des Abrechnungszeitraums; Abo mit Guthaben (nicht offiziell dokumentiert)
    static MISTRAL_ENDPOINTS = [
        { key: "budget", path: "/billing/budget", label: "Budget des laufenden Abrechnungszeitraums" },
        { key: "subscription", path: "/billing/subscription", label: "Abo und Guthaben" }
    ];

    /**
     * @param {{usageLog: AiUsageLog, accounts: object, env?: object, fetch?: Function}} options
     */
    constructor({ usageLog, accounts, prices = null, fillSettings = null, env = process.env, fetch: fetchImpl = globalThis.fetch }) {
        this.usageLog = usageLog;
        this.fillSettings = fillSettings;
        this.prices = prices;
        this.accounts = accounts;
        this.env = env;
        this.fetch = fetchImpl;
    }

    get serviceKey() {
        return String(this.env.AI_API_KEY ?? "").trim();
    }

    get baseUrl() {
        return (String(this.env.AI_BASE_URL ?? "").trim() || "https://api.mistral.ai/v1").replace(/\/+$/, "");
    }

    /**
     * KI-Ergänzung beim Import: Stand (ein/aus, Grenzen, heute verbraucht, gesperrte Konten).
     * GET /ai/fill · POST /ai/fill { enabled?, dailyLimit?, totalDailyLimit? } · POST /ai/fill-block { email, note }
     * · POST /ai/fill-unblock { id }
     */
    fillState() {
        const settings = this.fillSettings.current;
        const envLimit = Number(this.env.AI_FILL_DAILY_LIMIT);
        return {
            configured: Boolean(String(this.env.ANTHROPIC_API_KEY ?? "").trim()),
            // Claude-Schlüssel versehentlich bei Mistral (Anschreiben) eingetragen?
            claudeKeyInMistral: /^sk-ant-/i.test(String(this.env.AI_API_KEY ?? "").trim()),
            model: String(this.env.ANTHROPIC_MODEL ?? "").trim() || "claude-haiku-5-5",
            enabled: settings.enabled,
            dailyLimit: settings.dailyLimit,
            defaultDailyLimit: Number.isFinite(envLimit) && envLimit >= 0 ? envLimit : 30,
            totalDailyLimit: settings.totalDailyLimit,
            usedToday: this.fillSettings.usedToday,
            blocked: settings.blocked
        };
    }

    async handleFill(route, body) {
        if (route === "GET /ai/fill") return this.fillState();
        if (route === "POST /ai/fill") {
            await this.fillSettings.update(body ?? {});
            return { ok: true, ...this.fillState() };
        }
        if (route === "POST /ai/fill-block") {
            const email = String(body?.email ?? "").trim().toLowerCase();
            const account = email ? await this.accounts.findByEmail(email) : null;
            if (!account) throw Object.assign(new Error("Kein Konto mit dieser E-Mail-Adresse."), { status: 404 });
            await this.fillSettings.block(account, body?.note);
            return { ok: true, ...this.fillState() };
        }
        if (route === "POST /ai/fill-test") return { ok: true, ...this.fillState(), test: await this.testClaude() };
        if (route === "POST /ai/fill-unblock") {
            await this.fillSettings.unblock(String(body?.id ?? ""));
            return { ok: true, ...this.fillState() };
        }
        return null;
    }

    /**
     * Schlüssel, Guthaben und Modell bei Claude prüfen: kleinste Anfrage (wenige Tokens, kostet praktisch nichts).
     * @returns {Promise<{ok: boolean, message: string}>}
     */
    async testClaude() {
        const key = String(this.env.ANTHROPIC_API_KEY ?? "").trim();
        const model = String(this.env.ANTHROPIC_MODEL ?? "").trim() || "claude-haiku-5-5";
        if (!key) return { ok: false, message: "Kein Claude-Schlüssel eingetragen." };
        let response;
        try {
            response = await this.fetch("https://api.anthropic.com/v1/messages", {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
                body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: "user", content: "Antworte nur mit OK." }] }),
                signal: AbortSignal.timeout(20000)
            });
        } catch {
            return { ok: false, message: "Claude ist nicht erreichbar (Netzwerk). Später noch einmal versuchen." };
        }
        if (response.ok) return { ok: true, message: `Verbindung in Ordnung: Schlüssel gültig, Guthaben vorhanden, Modell ${model}.` };
        let text = "";
        try {
            text = String((await response.json())?.error?.message ?? "");
        } catch {
            text = "";
        }
        if (response.status === 401 || response.status === 403) return { ok: false, message: "Der Schlüssel wird von Claude abgelehnt - bitte in der Claude Console einen neuen Schlüssel anlegen und eintragen." };
        if (/credit balance|billing|purchase credits/i.test(text)) return { ok: false, message: "Schlüssel gültig, aber kein Guthaben: in der Claude Console (console.anthropic.com → Plans & Billing) Guthaben aufladen. Ein Abo Claude Pro zählt hier nicht." };
        if (response.status === 404 || /model/i.test(text)) return { ok: false, message: `Das Modell "${model}" ist unbekannt - unter Einrichtung → KI bei "Claude: Modell" leer lassen oder ein gültiges Modell eintragen. (${text.slice(0, 200)})` };
        return { ok: false, message: `Claude meldet ${response.status}${text ? `: ${text.slice(0, 200)}` : ""}` };
    }

    async handle(route, body) {
        if (this.fillSettings && /^(?:GET|POST) \/ai\/fill/.test(route)) {
            const result = await this.handleFill(route, body);
            if (result) return result;
        }
        if (route === "GET /ai") return this.overview();
        if (route === "GET /ai/mistral") return this.mistral();
        if (route === "POST /ai/topup") {
            const amount = Number(String(body?.amount ?? "").trim().replace(/\./g, "").replace(",", "."));
            const topup = await this.usageLog.addTopup({ date: body?.date, amountCents: Math.round(amount * 100), note: body?.note, link: body?.link });
            return { ok: true, topup, ...(await this.overview()) };
        }
        if (route === "POST /ai/prices-update" && this.prices) {
            const result = await this.prices.update();
            return { ok: true, priceUpdate: { updated: result.updated, error: result.info.error ?? null }, ...(await this.overview()) };
        }
        if (route === "POST /ai/topup-delete") {
            await this.usageLog.removeTopup(String(body?.id ?? ""));
            return { ok: true, ...(await this.overview()) };
        }
        return null;
    }

    async overview() {
        const summary = AiUsageLog.summary(await this.usageLog.read());
        return {
            configured: this.serviceKey !== "",
            model: String(this.env.AI_MODEL ?? "").trim() || "mistral-small-latest",
            priceCents: Number(this.env.AI_PRICE_CENTS) >= 1 ? Math.round(Number(this.env.AI_PRICE_CENTS)) : 5,
            rates: this.prices ? await this.prices.rates() : { ...AiUsageLog.rates(this.env), source: "manual", info: {} },
            ...summary,
            purchases: await this.purchases()
        };
    }

    /** Käufe von KI-Guthaben durch die Benutzer (neueste zuerst, höchstens 200). */
    async purchases(limit = 200) {
        const list = [];
        for (const id of await this.accounts.listIds()) {
            const account = await this.accounts.get(id).catch(() => null);
            for (const entry of account?.aiCredit?.history ?? []) {
                if (entry?.type !== "topup") continue;
                list.push({ at: entry.at, cents: entry.cents, email: account.email ?? "", ref: entry.ref ?? "" });
            }
        }
        return list.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
    }

    /**
     * Budget und Guthaben bei Mistral abfragen (mit dem Schlüssel des Betreibers; keine KI-Anfrage, keine Tokens).
     * Antwort je Abfrage: { ok, status, data } - data ohne Schlüssel, nur einfache Werte.
     */
    async mistral() {
        if (!this.serviceKey) return { configured: false, results: [] };
        const results = [];
        for (const endpoint of AiAdmin.MISTRAL_ENDPOINTS) {
            try {
                const response = await this.fetch(`${this.baseUrl}${endpoint.path}`, {
                    headers: { Authorization: `Bearer ${this.serviceKey}`, Accept: "application/json" },
                    signal: AbortSignal.timeout(AiAdmin.TIMEOUT_MS)
                });
                const data = response.ok ? AiAdmin.simplify(await response.json().catch(() => null)) : null;
                results.push({ key: endpoint.key, label: endpoint.label, ok: response.ok, status: response.status, data });
            } catch {
                results.push({ key: endpoint.key, label: endpoint.label, ok: false, status: 0, data: null });
            }
        }
        return { configured: true, results, checkedAt: new Date().toISOString() };
    }

    /** Nur Zahlen, Texte und Wahrheitswerte (verschachtelt höchstens 4 Ebenen, Listen höchstens 20 Einträge). */
    static simplify(value, depth = 0) {
        if (value === null || ["number", "string", "boolean"].includes(typeof value)) {
            return typeof value === "string" ? value.slice(0, 200) : value;
        }
        if (depth >= 4) return null;
        if (Array.isArray(value)) return value.slice(0, 20).map(item => AiAdmin.simplify(item, depth + 1));
        if (typeof value === "object") {
            return Object.fromEntries(Object.entries(value).slice(0, 50)
                .filter(([key]) => !/^(api_?key|key|secret|authorization|access_token|refresh_token|password)$/i.test(key))
                .map(([key, item]) => [key, AiAdmin.simplify(item, depth + 1)]));
        }
        return null;
    }
}
