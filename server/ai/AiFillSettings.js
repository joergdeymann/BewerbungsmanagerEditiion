// server/ai/AiFillSettings.js
import fs from "node:fs";
import path from "node:path";

/**
 * Einstellungen der KI-Ergänzung beim Import (Adminbereich → KI), data/ai-fill-settings.json:
 * { enabled, dailyLimit (je Konto, null = Umgebung AI_FILL_DAILY_LIMIT), totalDailyLimit (alle zusammen, 0 = ohne),
 *   blocked: [{ id, email, at, note }], usage: { day, total } }.
 * Wird beim Start gelesen und im Speicher gehalten (status() ist synchron), Änderungen sofort geschrieben.
 */
export class AiFillSettings {
    static DEFAULTS = { enabled: true, dailyLimit: null, totalDailyLimit: 0, blocked: [], usage: { day: "", total: 0 } };
    static MAX_LIMIT = 10000;

    /** @param {{dataDir: string, now?: Function}} options */
    constructor({ dataDir, now = Date.now }) {
        this.file = path.join(dataDir, "ai-fill-settings.json");
        this.now = now;
        this.data = AiFillSettings.normalize(AiFillSettings.readSync(this.file));
        this.writing = Promise.resolve();
    }

    static readSync(file) {
        try {
            return JSON.parse(fs.readFileSync(file, "utf8"));
        } catch {
            return {};
        }
    }

    static limit(value, fallback) {
        if (value === null || value === undefined || value === "") return fallback;
        const number = Math.round(Number(value));
        return Number.isFinite(number) && number >= 0 ? Math.min(number, AiFillSettings.MAX_LIMIT) : fallback;
    }

    static normalize(raw) {
        const data = { ...AiFillSettings.DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
        return {
            enabled: data.enabled !== false,
            dailyLimit: AiFillSettings.limit(data.dailyLimit, null),
            totalDailyLimit: AiFillSettings.limit(data.totalDailyLimit, 0),
            blocked: (Array.isArray(data.blocked) ? data.blocked : [])
                .filter(entry => entry && typeof entry.id === "string")
                .map(entry => ({ id: entry.id, email: String(entry.email ?? ""), at: String(entry.at ?? ""), note: String(entry.note ?? "").slice(0, 300), auto: entry.auto === true })),
            usage: { day: String(data.usage?.day ?? ""), total: Number(data.usage?.total) || 0 }
        };
    }

    get today() {
        return new Date(this.now()).toISOString().slice(0, 10);
    }

    get current() {
        return this.data;
    }

    /** Heute verbrauchte Ergänzungen aller Benutzer. */
    get usedToday() {
        return this.data.usage.day === this.today ? this.data.usage.total : 0;
    }

    /** Gesamte Tagesgrenze erreicht? */
    get totalReached() {
        return this.data.totalDailyLimit > 0 && this.usedToday >= this.data.totalDailyLimit;
    }

    isBlocked(accountId) {
        return this.data.blocked.some(entry => entry.id === accountId);
    }

    /** Begründung der Sperre (für die Meldung an den Benutzer). */
    blockReason(accountId) {
        return this.data.blocked.find(entry => entry.id === accountId)?.note ?? "";
    }

    async save() {
        const text = JSON.stringify(this.data, null, 2);
        this.writing = this.writing.then(async () => {
            await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
            const temp = `${this.file}.tmp`;
            await fs.promises.writeFile(temp, text, "utf8");
            await fs.promises.rename(temp, this.file);
        });
        return this.writing;
    }

    /** Eine Ergänzung zählen (für die Tagesgrenze aller Benutzer). */
    async recordUse() {
        this.data.usage = { day: this.today, total: this.usedToday + 1 };
        await this.save();
    }

    /** { enabled?, dailyLimit?, totalDailyLimit? } */
    async update(change = {}) {
        if (typeof change.enabled === "boolean") this.data.enabled = change.enabled;
        if ("dailyLimit" in change) this.data.dailyLimit = AiFillSettings.limit(change.dailyLimit, null);
        if ("totalDailyLimit" in change) this.data.totalDailyLimit = AiFillSettings.limit(change.totalDailyLimit, 0);
        await this.save();
        return this.data;
    }

    /** Konto sperren; auto = vom Missbrauchsschutz (AiFillGuard). */
    async block(account, note = "", auto = false) {
        if (!account?.id || this.isBlocked(account.id)) return this.data;
        this.data.blocked.push({ id: account.id, email: String(account.email ?? ""), at: new Date(this.now()).toISOString(), note: String(note ?? "").slice(0, 300), auto: Boolean(auto) });
        await this.save();
        return this.data;
    }

    async unblock(id) {
        this.data.blocked = this.data.blocked.filter(entry => entry.id !== id);
        await this.save();
        return this.data;
    }
}
