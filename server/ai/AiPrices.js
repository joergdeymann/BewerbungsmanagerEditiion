// server/ai/AiPrices.js
import fs from "node:fs/promises";
import path from "node:path";
import { AiUsageLog } from "./AiUsageLog.js";

/**
 * Preise von Mistral je 1 Mio. Tokens - monatlich automatisch aktualisiert (data/ai-prices.json):
 * 1. Preisliste von LiteLLM (öffentlich auf GitHub, von der Community gepflegt, enthält die Mistral-Modelle mit
 *    Preis je Token in US-Dollar). Mistral selbst bietet keine Schnittstelle für Preise.
 * 2. Umrechnung in Euro mit dem Referenzkurs der Europäischen Zentralbank (EZB, täglich).
 * Reihenfolge beim Rechnen: eigene Werte aus den Einstellungen (AI_COST_INPUT/AI_COST_OUTPUT) > automatisch > Standard.
 * Schlägt die Abfrage fehl, bleiben die zuletzt gefundenen Preise gültig.
 */
export class AiPrices {
    static PRICE_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
    static RATE_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
    static INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
    static RETRY_MS = 24 * 60 * 60 * 1000;
    static TIMEOUT_MS = 30 * 1000;

    constructor(dataDir, { fetch: fetchImpl = globalThis.fetch, now = Date.now, env = process.env } = {}) {
        this.file = path.join(path.resolve(dataDir), "ai-prices.json");
        this.fetch = fetchImpl;
        this.now = now;
        this.env = env;
    }

    get model() {
        return String(this.env.AI_MODEL ?? "").trim() || "mistral-small-latest";
    }

    async read() {
        try {
            const data = JSON.parse(await fs.readFile(this.file, "utf8"));
            return data && typeof data === "object" ? data : {};
        } catch {
            return {};
        }
    }

    async write(data) {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        const temp = `${this.file}.${process.pid}.tmp`;
        await fs.writeFile(temp, JSON.stringify(data, null, 2), "utf8");
        await fs.rename(temp, this.file);
    }

    /** Eigene Werte aus den Einstellungen (nur, wenn eingetragen). */
    manual() {
        const read = value => {
            const text = String(value ?? "").trim();
            const number = Number(text.replace(",", "."));
            return text !== "" && Number.isFinite(number) && number >= 0 ? number : null;
        };
        const input = read(this.env.AI_COST_INPUT);
        const output = read(this.env.AI_COST_OUTPUT);
        return input !== null || output !== null ? { input, output } : null;
    }

    /**
     * Preise zum Rechnen (€ je 1 Mio. Tokens) mit Herkunft.
     * @returns {Promise<{input: number, output: number, source: "manual"|"auto"|"default", info: object}>}
     */
    async rates() {
        const info = await this.read();
        const defaults = { input: AiUsageLog.DEFAULT_INPUT_PER_MILLION, output: AiUsageLog.DEFAULT_OUTPUT_PER_MILLION };
        const auto = info.eur && info.model === this.model ? info.eur : null;
        const manual = this.manual();
        if (manual) {
            return { input: manual.input ?? auto?.input ?? defaults.input, output: manual.output ?? auto?.output ?? defaults.output, source: "manual", info };
        }
        if (auto) return { input: auto.input, output: auto.output, source: "auto", info };
        return { ...defaults, source: "default", info };
    }

    /** Monatlich prüfen (nach einem Fehler frühestens am nächsten Tag erneut). */
    async updateIfDue() {
        const info = await this.read();
        const last = Date.parse(info.checkedAt ?? "");
        const wait = info.error ? AiPrices.RETRY_MS : AiPrices.INTERVAL_MS;
        if (Number.isFinite(last) && this.now() - last < wait && info.model === this.model) return { updated: false, info };
        return this.update();
    }

    /**
     * Preise jetzt abfragen und speichern.
     * @returns {Promise<{updated: boolean, info: object}>}
     */
    async update() {
        const previous = await this.read();
        const checkedAt = new Date(this.now()).toISOString();
        const model = this.model;
        try {
            const usd = await this.fetchUsd(model);
            const rate = await this.fetchRate().catch(() => null) ?? (previous.rate?.usdPerEur ? previous.rate : null);
            const usdPerEur = rate?.usdPerEur ?? null;
            const eur = usdPerEur
                ? { input: AiPrices.round(usd.input / usdPerEur), output: AiPrices.round(usd.output / usdPerEur) }
                : { input: usd.input, output: usd.output };
            const info = {
                model,
                usd,
                rate: rate ?? null,
                eur,
                converted: Boolean(usdPerEur),
                source: `LiteLLM (${usd.key})`,
                updatedAt: checkedAt,
                checkedAt,
                error: null,
                history: [...(previous.history ?? []), { at: checkedAt, model, input: eur.input, output: eur.output }].slice(-24)
            };
            await this.write(info);
            return { updated: true, info };
        } catch (error) {
            const info = { ...previous, checkedAt, error: error.message || "Abfrage fehlgeschlagen." };
            await this.write(info);
            return { updated: false, info };
        }
    }

    static round(value) {
        return Math.round(value * 10000) / 10000;
    }

    async get(url, type) {
        const response = await this.fetch(url, { headers: { Accept: type }, signal: AbortSignal.timeout(AiPrices.TIMEOUT_MS) });
        if (!response.ok) throw new Error(`${new URL(url).hostname} meldet ${response.status}.`);
        return response;
    }

    /** Preis je 1 Mio. Tokens in US-Dollar für das Modell (auch ohne "-latest"). */
    async fetchUsd(model) {
        const list = await (await this.get(AiPrices.PRICE_URL, "application/json")).json();
        const keys = [`mistral/${model}`, `mistral/${model.replace(/-latest$/, "")}`, model];
        const key = keys.find(candidate => list?.[candidate]?.input_cost_per_token !== undefined);
        if (!key) throw new Error(`Für das Modell ${model} steht kein Preis in der Preisliste.`);
        const entry = list[key];
        const input = Number(entry.input_cost_per_token) * 1e6;
        const output = Number(entry.output_cost_per_token) * 1e6;
        if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) throw new Error("Preisliste unvollständig.");
        return { key, input: AiPrices.round(input), output: AiPrices.round(output) };
    }

    /** Kurs der EZB: wie viele US-Dollar ein Euro kostet. */
    async fetchRate() {
        const xml = await (await this.get(AiPrices.RATE_URL, "application/xml")).text();
        const usd = xml.match(/currency=['"]USD['"]\s+rate=['"]([\d.]+)['"]/)?.[1];
        const date = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1] ?? "";
        const value = Number(usd);
        if (!Number.isFinite(value) || value <= 0) throw new Error("Kurs der EZB nicht lesbar.");
        return { usdPerEur: value, date };
    }
}
