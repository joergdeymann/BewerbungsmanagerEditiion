// server/ai/AiUsageLog.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Kosten der KI des Bewerbungsmanagers (Schlüssel des Betreibers) je Anfrage: data/ai-usage.json
 * { entries: [{ at, account, model, inputTokens, outputTokens, costCents, chargedCents }],
 *   topups:  [{ id, date, amountCents, note, createdAt }] }
 * - entries: was Mistral berechnet (aus den Tokens der Antwort und den Preisen AI_COST_INPUT/AI_COST_OUTPUT) und was
 *   vom KI-Guthaben des Kunden abgebucht wurde. Keine Inhalte (Auftrag, Antwort) - nur Zahlen.
 * - topups: Aufladungen bei Mistral, im Adminbereich eingetragen (Mistral bietet dafür keine Schnittstelle).
 * Anfragen mit eigenem Schlüssel des Benutzers (Mistral/OpenRouter) kosten den Betreiber nichts und fehlen hier.
 */
export class AiUsageLog {
    static MAX_ENTRIES = 20000;
    // Preise von Mistral je 1 Mio. Tokens, nur bis zur ersten automatischen Abfrage (AiPrices, monatlich):
    // mistral-small-latest laut Preisliste Stand 17.12.2026 (0,15 $ / 0,60 $)
    static DEFAULT_INPUT_PER_MILLION = 0.15;
    static DEFAULT_OUTPUT_PER_MILLION = 0.6;

    constructor(dataDir, { now = Date.now } = {}) {
        this.file = path.join(path.resolve(dataDir), "ai-usage.json");
        this.now = now;
        this.queue = Promise.resolve();
    }

    /** Preise je 1 Mio. Tokens in Euro aus den Einstellungen (AI_COST_INPUT, AI_COST_OUTPUT). */
    static rates(env = process.env) {
        const read = (value, fallback) => {
            const number = Number(String(value ?? "").trim().replace(",", "."));
            return Number.isFinite(number) && number >= 0 && String(value ?? "").trim() !== "" ? number : fallback;
        };
        return {
            input: read(env.AI_COST_INPUT, AiUsageLog.DEFAULT_INPUT_PER_MILLION),
            output: read(env.AI_COST_OUTPUT, AiUsageLog.DEFAULT_OUTPUT_PER_MILLION)
        };
    }

    /** Echte Kosten einer Anfrage in Cent (mit Nachkommastellen). */
    static cost(inputTokens, outputTokens, rates) {
        return ((inputTokens * rates.input) + (outputTokens * rates.output)) / 1e6 * 100;
    }

    async read() {
        try {
            const data = JSON.parse(await fs.readFile(this.file, "utf8"));
            return {
                entries: Array.isArray(data?.entries) ? data.entries : [],
                topups: Array.isArray(data?.topups) ? data.topups : []
            };
        } catch {
            return { entries: [], topups: [] };
        }
    }

    /** Ändert die Datei nacheinander (keine verlorenen Einträge bei gleichzeitigen Anfragen). */
    change(apply) {
        const run = async () => {
            const data = await this.read();
            const result = apply(data);
            data.entries = data.entries.slice(-AiUsageLog.MAX_ENTRIES);
            await fs.mkdir(path.dirname(this.file), { recursive: true });
            const temp = `${this.file}.${process.pid}.tmp`;
            await fs.writeFile(temp, JSON.stringify(data), "utf8");
            await fs.rename(temp, this.file);
            return result;
        };
        this.queue = this.queue.then(run, run);
        return this.queue;
    }

    /**
     * Anfrage mitschreiben.
     * @param {{account: string, model: string, inputTokens: number, outputTokens: number, chargedCents: number}} entry
     * @param {{input: number, output: number}} rates Preise je 1 Mio. Tokens.
     */
    record(entry, rates) {
        const inputTokens = Math.max(0, Math.round(Number(entry.inputTokens) || 0));
        const outputTokens = Math.max(0, Math.round(Number(entry.outputTokens) || 0));
        const item = {
            at: new Date(this.now()).toISOString(),
            account: String(entry.account ?? "").slice(0, 12),
            model: String(entry.model ?? "").slice(0, 60),
            inputTokens,
            outputTokens,
            costCents: Math.round(AiUsageLog.cost(inputTokens, outputTokens, rates) * 10000) / 10000,
            chargedCents: Math.round(Number(entry.chargedCents) || 0)
        };
        return this.change(data => {
            data.entries.push(item);
            return item;
        });
    }

    /** Aufladung bei Mistral eintragen. */
    addTopup({ date, amountCents, note, link }) {
        const day = String(date ?? "").trim();
        const cents = Math.round(Number(amountCents));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw Object.assign(new Error("Bitte ein gültiges Datum angeben."), { status: 400 });
        if (!Number.isFinite(cents) || cents <= 0 || cents > 10000000) throw Object.assign(new Error("Bitte einen Betrag über 0 € angeben."), { status: 400 });
        // Link (z.B. Rechnung bei Mistral): nur https, sonst leer
        let url = String(link ?? "").trim();
        try {
            url = url && new URL(url).protocol === "https:" ? new URL(url).toString().slice(0, 500) : "";
        } catch {
            url = "";
        }
        if (String(link ?? "").trim() && !url) throw Object.assign(new Error("Der Link muss mit https:// beginnen."), { status: 400 });
        const topup = { id: crypto.randomUUID(), date: day, amountCents: cents, note: String(note ?? "").trim().slice(0, 120), link: url, createdAt: new Date(this.now()).toISOString() };
        return this.change(data => {
            data.topups.push(topup);
            data.topups.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
            return topup;
        });
    }

    removeTopup(id) {
        return this.change(data => {
            const before = data.topups.length;
            data.topups = data.topups.filter(topup => topup.id !== id);
            return before !== data.topups.length;
        });
    }

    /**
     * Überblick: je Monat (neueste zuerst) Anzahl, Tokens, echte Kosten und Abbuchung beim Kunden; geschätztes
     * Guthaben bei Mistral = Aufladungen - echte Kosten der Anfragen seit der ersten Aufladung.
     */
    static summary(data, recent = 100) {
        const months = new Map();
        for (const entry of data.entries) {
            const key = String(entry.at).slice(0, 7);
            const month = months.get(key) ?? { month: key, requests: 0, inputTokens: 0, outputTokens: 0, costCents: 0, chargedCents: 0 };
            month.requests++;
            month.inputTokens += entry.inputTokens || 0;
            month.outputTokens += entry.outputTokens || 0;
            month.costCents += entry.costCents || 0;
            month.chargedCents += entry.chargedCents || 0;
            months.set(key, month);
        }
        const topups = [...data.topups].sort((a, b) => b.date.localeCompare(a.date));
        const topupCents = topups.reduce((sum, topup) => sum + topup.amountCents, 0);
        const firstTopup = topups.length ? topups[topups.length - 1].date : null;
        const spentCents = firstTopup ? data.entries.filter(entry => String(entry.at).slice(0, 10) >= firstTopup).reduce((sum, entry) => sum + (entry.costCents || 0), 0) : 0;
        const total = [...months.values()].reduce((sum, month) => ({
            requests: sum.requests + month.requests,
            costCents: sum.costCents + month.costCents,
            chargedCents: sum.chargedCents + month.chargedCents
        }), { requests: 0, costCents: 0, chargedCents: 0 });
        return {
            months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)),
            total,
            recent: data.entries.slice(-recent).reverse(),
            topups,
            topupCents,
            spentSinceTopupCents: spentCents,
            estimatedBalanceCents: firstTopup ? topupCents - spentCents : null
        };
    }
}
