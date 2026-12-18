// server/ai/AiFillGuard.js
import crypto from "node:crypto";

/**
 * Erkennt Missbrauch der KI-Ergänzung und sperrt das Konto sofort mit Begründung (AiFillSettings.block, "automatisch").
 * Gilt nie für den Admin. Erkannt werden:
 * - Anweisungen an die KI im Text (Manipulationsversuch, z.B. "ignore previous instructions") - sofort,
 * - wiederholt abgelehnte Anfragen (Tagesgrenze, schon ergänzt) - Umgehungsversuch,
 * - viele Anfragen in kurzer Zeit - automatisierte Nutzung,
 * - dieselbe Anzeige mehrfach mit neuer Kennung - Umgehung von "je Bewerbung einmal".
 * Die Zähler liegen nur im Speicher (nach einem Neustart frisch); eine Sperre ist dauerhaft (data/ai-fill-settings.json).
 */
export class AiFillGuard {
    static REJECT_LIMIT = 5;
    static REJECT_WINDOW_MS = 60 * 60 * 1000;
    static BURST_LIMIT = 6;
    static BURST_WINDOW_MS = 2 * 60 * 1000;
    static SAME_TEXT_LIMIT = 3;
    static SAME_TEXT_WINDOW_MS = 24 * 60 * 60 * 1000;
    static INJECTION_REGEX = /\b(?:ignore (?:all |any )?(?:previous|prior|above|earlier) (?:instructions|prompts?)|disregard (?:the |all )?(?:previous|above|system)|system prompt|you are (?:now )?(?:chatgpt|claude|an? ai|a language model)|jailbreak|developer mode|ignoriere (?:alle |die )?(?:vorherigen|obigen|bisherigen) (?:anweisungen|befehle|regeln)|vergiss (?:alle |die )?(?:vorherigen|bisherigen) anweisungen|du bist (?:jetzt )?(?:chatgpt|claude|eine ki)|gib (?:deine|die) (?:systemanweisung|anweisungen) aus)\b/i;

    /** @param {{settings: object, now?: Function}} options */
    constructor({ settings, now = Date.now }) {
        this.settings = settings;
        this.now = now;
        this.events = new Map(); // Konto -> { requests: [t], rejects: [t], texts: Map(hash -> Set(appId) + zuletzt) }
    }

    entry(id) {
        if (!this.events.has(id)) this.events.set(id, { requests: [], rejects: [], texts: new Map() });
        const entry = this.events.get(id);
        const now = this.now();
        entry.requests = entry.requests.filter(time => now - time < AiFillGuard.BURST_WINDOW_MS);
        entry.rejects = entry.rejects.filter(time => now - time < AiFillGuard.REJECT_WINDOW_MS);
        for (const [hash, item] of entry.texts) if (now - item.last > AiFillGuard.SAME_TEXT_WINDOW_MS) entry.texts.delete(hash);
        return entry;
    }

    static hash(text) {
        return crypto.createHash("sha256").update(String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase()).digest("hex");
    }

    /**
     * Vor einer Anfrage prüfen. Erkannt -> Konto gesperrt, Grund zurück (sonst null).
     * @param {object} account Konto.
     * @param {{text: string, appId: string}} request
     * @returns {Promise<string|null>}
     */
    async check(account, { text, appId }) {
        const entry = this.entry(account.id);
        entry.requests.push(this.now());
        if (AiFillGuard.INJECTION_REGEX.test(String(text ?? ""))) {
            return this.block(account, "Der Text enthält Anweisungen an die KI (Manipulationsversuch).");
        }
        if (entry.requests.length > AiFillGuard.BURST_LIMIT) {
            return this.block(account, `Mehr als ${AiFillGuard.BURST_LIMIT} Anfragen in ${AiFillGuard.BURST_WINDOW_MS / 60000} Minuten (automatisierte Nutzung).`);
        }
        const hash = AiFillGuard.hash(text);
        const item = entry.texts.get(hash) ?? { apps: new Set(), last: 0 };
        if (appId) item.apps.add(appId);
        item.last = this.now();
        entry.texts.set(hash, item);
        if (item.apps.size >= AiFillGuard.SAME_TEXT_LIMIT) {
            return this.block(account, `Dieselbe Anzeige ${item.apps.size}-mal mit neuer Kennung (Umgehung von "je Bewerbung einmal").`);
        }
        return null;
    }

    /** Abgelehnte Anfrage (Grenze erreicht, schon ergänzt) mitzählen; zu viele -> Sperre. */
    async rejected(account) {
        const entry = this.entry(account.id);
        entry.rejects.push(this.now());
        if (entry.rejects.length >= AiFillGuard.REJECT_LIMIT) {
            return this.block(account, `${entry.rejects.length} abgelehnte Anfragen innerhalb einer Stunde (Grenze oder schon ergänzt - Umgehungsversuch).`);
        }
        return null;
    }

    async block(account, reason) {
        await this.settings.block(account, `Automatisch gesperrt: ${reason}`, true);
        this.events.delete(account.id);
        return reason;
    }
}
