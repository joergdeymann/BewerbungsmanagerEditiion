// server/RestartPlanner.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { MailLayout } from "./account/MailLayout.js";
import { MailPreferences } from "./account/MailPreferences.js";
import { Logger } from "./Logger.js";

/**
 * Geplanter Neustart des Servers (Adminbereich → Version):
 * - Zeitpunkt: der Server startet dann selbst neu (restart aus server.js). Die Planung steht in data/restart-plan.json
 *   und übersteht einen Neustart dazwischen; liegt der Zeitpunkt beim Start schon zurück, wird sie verworfen.
 * - Hinweis in der App (optional): ab "Vorlauf" (Minuten bis 30 Tage) vor dem Neustart bekommt jeder, der die App
 *   offen hat, einmal eine Meldung zum Wegklicken und danach bis zum Neustart eine Zeile im Kopf ("Neustart in 12 Minuten")
 *   - GET /api/notice, öffentlich, ohne Daten.
 * - "Sofort" mit Hinweis: Neustart nach dem Vorlauf (soon); ohne Hinweis startet server.js sofort neu.
 * - E-Mail (optional): sofort beim Planen an alle bestätigten Konten, die "Wartung und Neuerungen" nicht abbestellt
 *   haben (MailPreferences) - Zeitpunkt, Bitte um Speichern, Neuerungen und Link zum Abbestellen.
 *   Die zuletzt angekündigte App-Version wird gemerkt, damit die nächste Mail nur Neues vorschlägt.
 */
export class RestartPlanner {
    static MIN_LEAD_MS = 60 * 1000;
    static MAX_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
    static MAX_TIMER_MS = 2 ** 31 - 1;
    static DEFAULT_LEAD_MINUTES = 15;
    static MAX_LEAD_MINUTES = 30 * 24 * 60;
    static MAIL_TOPIC = "service";
    static DEFAULT_MESSAGE = "Kurze Wartung: Der Bewerbungsmanager wird am {datum} um {zeit} Uhr (deine Uhrzeit) neu gestartet und ist danach nach etwa einer Minute wieder da. Bitte schließe bis dahin angefangene Eingaben ab - was gespeichert ist, bleibt erhalten.";
    // Neuerungen, die Kunden nicht betreffen (Adminbereich, Server-Technik, Tests)
    static INTERNAL = /admin|server|plesk|passenger|route|\/api\/|data\/|test|konstante|css|datei .*\.js|\.js\b|log\.md|datenstruktur|ezb|litellm|mistral-preis|aufladung(en)? bei mistral/i;

    /**
     * @param {{dataDir: string, accounts: object, getMailer: Function, restart: Function, history?: object[], now?: Function}} options
     */
    constructor({ dataDir, accounts, getMailer, restart, history = [], now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
        this.file = path.join(path.resolve(dataDir), "restart-plan.json");
        this.accounts = accounts;
        this.getMailer = getMailer;
        this.restart = restart;
        this.history = history;
        this.now = now;
        this.setTimer = setTimer;
        this.clearTimer = clearTimer;
        this.timer = null;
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

    /** Beim Serverstart: eine noch gültige Planung wieder aufnehmen, eine vergangene verwerfen. */
    async start() {
        const data = await this.read();
        if (!data.plan) return null;
        if (Date.parse(data.plan.at) <= this.now()) {
            await this.write({ ...data, plan: null });
            return null;
        }
        this.arm(data.plan);
        return data.plan;
    }

    arm(plan) {
        if (this.timer) this.clearTimer(this.timer);
        const wait = Date.parse(plan.at) - this.now();
        // Lange Wartezeiten in Abschnitten (Zeitgeber können höchstens ~24,8 Tage)
        this.timer = this.setTimer(async () => {
            this.timer = null;
            const current = (await this.read()).plan;
            if (!current || current.id !== plan.id) return;
            if (Date.parse(current.at) > this.now()) {
                this.arm(current);
                return;
            }
            const data = await this.read();
            await this.write({ ...data, plan: null, lastRestartAt: new Date(this.now()).toISOString() });
            await this.restart();
        }, Math.max(0, Math.min(wait, RestartPlanner.MAX_TIMER_MS)));
        this.timer?.unref?.();
    }

    /** Vorschlag für die Mail: Neuerungen der App seit der zuletzt angekündigten Version, ohne interne Punkte. */
    async suggestedNews(limit = 10) {
        const { lastAnnouncedVersion = "" } = await this.read();
        return this.history
            .filter(entry => !lastAnnouncedVersion || entry.version > lastAnnouncedVersion)
            .flatMap(entry => entry.changes)
            .filter(change => !RestartPlanner.INTERNAL.test(change))
            .slice(0, limit);
    }

    async status() {
        const data = await this.read();
        return {
            plan: data.plan ?? null,
            lastAnnouncedVersion: data.lastAnnouncedVersion ?? "",
            news: await this.suggestedNews(),
            defaultMessage: RestartPlanner.DEFAULT_MESSAGE,
            defaultLeadMinutes: RestartPlanner.DEFAULT_LEAD_MINUTES,
            ...(await this.recipients())
        };
    }

    /** Wie viele Konten die Mail bekommen (bestätigt, nicht abbestellt) und wie viele abbestellt haben. */
    async recipients() {
        let accounts = 0;
        let optedOut = 0;
        for (const id of await this.accounts.listIds()) {
            const account = await this.accounts.get(id).catch(() => null);
            if (!account?.email || !account.verifiedAt) continue;
            if (MailPreferences.wants(account, RestartPlanner.MAIL_TOPIC)) accounts++;
            else optedOut++;
        }
        return { accounts, optedOut };
    }

    /** "Sofort" mit Hinweis: Neustart nach dem Vorlauf (ohne Mail). */
    async soon(input) {
        const lead = RestartPlanner.lead(input?.leadMinutes);
        return this.schedule({ ...input, warn: true, mail: false, leadMinutes: lead, at: new Date(this.now() + lead * 60 * 1000).toISOString() });
    }

    static lead(value) {
        return Math.min(RestartPlanner.MAX_LEAD_MINUTES, Math.max(1, Math.round(Number(value) || RestartPlanner.DEFAULT_LEAD_MINUTES)));
    }

    /**
     * Neustart planen.
     * @param {{at: string, warn: boolean, leadMinutes: number, message: string, mail: boolean, news: string[]}} input
     * @param {string} origin Adresse der App (für Links in der Mail).
     */
    async schedule(input, origin = "") {
        const at = Date.parse(String(input?.at ?? ""));
        const now = this.now();
        if (!Number.isFinite(at)) throw Object.assign(new Error("Bitte Datum und Uhrzeit für den Neustart angeben."), { status: 400 });
        if (at < now + RestartPlanner.MIN_LEAD_MS) throw Object.assign(new Error("Der Zeitpunkt muss mindestens eine Minute in der Zukunft liegen."), { status: 400 });
        if (at > now + RestartPlanner.MAX_AHEAD_MS) throw Object.assign(new Error("Der Zeitpunkt darf höchstens 30 Tage in der Zukunft liegen."), { status: 400 });
        const lead = RestartPlanner.lead(input?.leadMinutes);
        const message = String(input?.message ?? "").trim().slice(0, 600) || RestartPlanner.DEFAULT_MESSAGE;
        const news = (Array.isArray(input?.news) ? input.news : String(input?.news ?? "").split("\n"))
            .map(line => String(line).replace(/^[-•*]\s*/, "").trim()).filter(Boolean).slice(0, 20).map(line => line.slice(0, 300));
        const plan = {
            id: crypto.randomUUID(),
            at: new Date(at).toISOString(),
            warn: Boolean(input?.warn),
            leadMinutes: lead,
            message,
            mail: { requested: Boolean(input?.mail), sent: 0, failed: 0, done: !input?.mail },
            news,
            createdAt: new Date(now).toISOString()
        };
        const data = await this.read();
        await this.write({ ...data, plan });
        this.arm(plan);
        if (plan.mail.requested) {
            // Versand im Hintergrund; der Stand steht danach in der Planung
            this.sendMails(plan, origin).catch(error => Logger.logError("RestartPlanner.sendMails", error));
        }
        return plan;
    }

    async cancel() {
        if (this.timer) this.clearTimer(this.timer);
        this.timer = null;
        const data = await this.read();
        await this.write({ ...data, plan: null });
    }

    /** Für die App: Hinweis ab Vorlauf vor dem Neustart (nur Zeitpunkt und Text, keine Daten). */
    async notice() {
        const plan = (await this.read()).plan;
        if (!plan?.warn) return null;
        const at = Date.parse(plan.at);
        const now = this.now();
        if (now < at - plan.leadMinutes * 60 * 1000 || now > at + 5 * 60 * 1000) return null;
        return { id: plan.id, at: plan.at, message: plan.message };
    }

    static formatBerlin(at) {
        const date = new Date(at);
        return {
            datum: date.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", weekday: "long", day: "numeric", month: "long", year: "numeric" }),
            zeit: date.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })
        };
    }

    /**
     * Inhalt der Mail (auch für die Vorschau).
     * @param {object} plan
     * @param {string} origin Adresse der App.
     * @param {{page: string}|null} unsubscribe Link zum Abbestellen (MailPreferences.links).
     */
    static mailContent(plan, origin = "", unsubscribe = null) {
        const { datum, zeit } = RestartPlanner.formatBerlin(plan.at);
        const lines = [
            `am ${datum} um ${zeit} Uhr (deutsche Zeit) starten wir den Bewerbungsmanager kurz neu, um Neuerungen einzuspielen.`,
            "Nach etwa einer Minute ist alles wieder erreichbar.",
            "",
            "Bitte schließen Sie bis dahin angefangene Eingaben ab und lassen Sie keine ungespeicherten Daten offen. Was gespeichert ist, bleibt vollständig erhalten."
        ];
        if (plan.news?.length) {
            lines.push("", "Neu für Sie:", ...plan.news.map(item => `• ${item}`));
        }
        // Abbestellen (§ 7 Abs. 3 UWG: Hinweis auf das Widerspruchsrecht bei jeder Mail)
        lines.push("", "Sie möchten Wartungshinweise und Neuerungen nicht mehr per E-Mail bekommen? Dann können Sie sie jederzeit abbestellen, ohne dass Kosten entstehen:",
            unsubscribe?.page || `${String(origin).replace(/\/$/, "")}/#/konto`,
            "Ein- und ausschalten geht auch in der App unter Mein Konto → E-Mails.");
        const { text, html } = MailLayout.compose({ lines, origin });
        return { subject: `Kurze Wartung am ${datum} um ${zeit} Uhr - Bewerbungsmanager`, text, html };
    }

    async sendMails(plan, origin) {
        const mailer = this.getMailer();
        let sent = 0;
        let failed = 0;
        for (const id of await this.accounts.listIds()) {
            const account = await this.accounts.get(id).catch(() => null);
            if (!account?.email || !account.verifiedAt || !MailPreferences.wants(account, RestartPlanner.MAIL_TOPIC)) continue;
            try {
                const links = MailPreferences.links(origin, RestartPlanner.MAIL_TOPIC, await MailPreferences.key(this.accounts, account));
                await mailer.send({ to: account.email, ...RestartPlanner.mailContent(plan, origin, links), unsubscribe: links.oneClick });
                sent++;
            } catch (error) {
                failed++;
                Logger.logError("RestartPlanner.mail", error);
            }
        }
        const data = await this.read();
        const latest = this.history[0]?.version ?? data.lastAnnouncedVersion ?? "";
        const current = data.plan?.id === plan.id ? { ...data.plan, mail: { requested: true, sent, failed, done: true } } : data.plan;
        await this.write({ ...data, plan: current, lastAnnouncedVersion: latest });
        return { sent, failed };
    }
}
