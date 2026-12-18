// server/support/SupportStore.js
import crypto from "node:crypto";
import path from "node:path";
import { JsonFileStore } from "../account/JsonFileStore.js";

/**
 * Support-Anfragen (data/support.json): je Anfrage Betreff, Verlauf (Benutzer/Support), Status und wer etwas
 * Ungelesenes hat. Besitzer ist das Konto ("a:<id>") oder ohne Anmeldung die Kennung des Browsers ("u:<id>") -
 * jeder sieht nur seine eigenen Anfragen, der Admin alle.
 * Status: "open" = wartet auf Antwort des Supports, "answered" = beantwortet, "closed" = erledigt.
 * Einstufung durch den Admin (label, nur im Adminbereich): "unanswered" (unbeantwortet), "open" (offen),
 * "urgent" (dringend), "done" (erledigt). Automatisch: neue Anfrage und neue Nachricht des Benutzers ->
 * unbeantwortet (außer dringend); Antwort des Supports -> offen (außer dringend); erledigt <-> Status "closed".
 * Anfragen ohne Aktivität werden nach KEEP_DAYS gelöscht.
 */
export class SupportStore {
    static MAX_SUBJECT = 120;
    static MAX_TEXT = 4000;
    static MAX_MESSAGES = 60;
    /** In einer Live-Sitzung (beide online) zählt die Anzahl nicht - nur eine Obergrenze gegen eine riesige Datei. */
    static MAX_MESSAGES_LIVE = 2000;
    static MAX_OPEN_PER_OWNER = 10;
    static MAX_TICKETS = 5000;
    static KEEP_DAYS = 365;
    static LABELS = ["urgent", "unanswered", "open", "done"];

    /** Einstufung (ältere Einträge ohne label aus dem Status ableiten). */
    static label(ticket) {
        if (SupportStore.LABELS.includes(ticket.label)) return ticket.label;
        if (ticket.status === "closed") return "done";
        return ticket.messages?.at(-1)?.from === "admin" ? "open" : "unanswered";
    }

    constructor({ dataDir, now = Date.now }) {
        this.store = new JsonFileStore(path.join(dataDir, "support.json"), () => ({ tickets: [] }));
        this.now = now;
    }

    stamp() {
        return new Date(this.now()).toISOString();
    }

    static error(status, message) {
        return Object.assign(new Error(message), { status });
    }

    /** Text bereinigen: Steuerzeichen weg, Länge begrenzen, nicht leer. */
    static clean(value, max, label) {
        const text = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
        if (!text) throw SupportStore.error(400, `Bitte ${label} eingeben.`);
        if (text.length > max) throw SupportStore.error(400, `${label} ist zu lang (höchstens ${max} Zeichen).`);
        return text;
    }

    static email(value) {
        const email = String(value ?? "").trim().toLowerCase();
        if (!email) return "";
        if (email.length > 200 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) throw SupportStore.error(400, "Die E-Mail-Adresse ist ungültig.");
        return email;
    }

    async all() {
        const data = await this.store.read();
        return Array.isArray(data.tickets) ? data.tickets : [];
    }

    /** Ansicht für den Benutzer (ohne Besitzerkennung, ohne Namen der Moderatoren - für ihn schreibt "Support"). */
    static forUser(ticket) {
        return {
            id: ticket.id, subject: ticket.subject, status: ticket.status, createdAt: ticket.createdAt, updatedAt: ticket.updatedAt,
            unread: Boolean(ticket.userUnread), email: ticket.email || "", mailOff: Boolean(ticket.mailOff),
            messages: ticket.messages.map(({ from, text, at }) => ({ from, text, at }))
        };
    }

    static forAdmin(ticket) {
        return {
            owner: ticket.owner,
            id: ticket.id, subject: ticket.subject, status: ticket.status, createdAt: ticket.createdAt, updatedAt: ticket.updatedAt,
            unread: Boolean(ticket.adminUnread), email: ticket.email || "", mailOff: Boolean(ticket.mailOff), account: ticket.owner.startsWith("a:"),
            label: SupportStore.label(ticket), waiting: ticket.status !== "closed" && ticket.messages?.at(-1)?.from === "user",
            appVersion: ticket.appVersion || "", messages: ticket.messages
        };
    }

    async listFor(owner) {
        return (await this.all()).filter(ticket => ticket.owner === owner)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(SupportStore.forUser);
    }

    /** Besitzer einer Anfrage (nur intern, z.B. für die Anzeige "online"). */
    async ownerOf(id) {
        return (await this.all()).find(ticket => ticket.id === id)?.owner ?? "";
    }

    async listAdmin() {
        return (await this.all()).slice()
            .sort((a, b) => (SupportStore.LABELS.indexOf(SupportStore.label(a)) - SupportStore.LABELS.indexOf(SupportStore.label(b))) || b.updatedAt.localeCompare(a.updatedAt))
            .map(SupportStore.forAdmin);
    }

    /** Anfragen, die auf eine Antwort des Supports warten (letzte Nachricht vom Benutzer, nicht erledigt) - Glocke. */
    async openCount() {
        return (await this.all()).filter(ticket => ticket.status !== "closed" && ticket.messages?.at(-1)?.from === "user").length;
    }

    /** Einstufung durch den Admin; "done" schließt die Anfrage, aus "done" heraus wird sie wieder geöffnet. */
    async setLabel(id, label) {
        if (!SupportStore.LABELS.includes(label)) throw SupportStore.error(400, "Ungültige Einstufung.");
        return this.store.update(data => {
            const ticket = (data.tickets ?? []).find(item => item.id === id);
            if (!ticket) throw SupportStore.error(404, "Anfrage nicht gefunden.");
            ticket.label = label;
            if (label === "done") {
                ticket.status = "closed";
                ticket.adminUnread = false;
            } else if (ticket.status === "closed") {
                ticket.status = ticket.messages.at(-1)?.from === "admin" ? "answered" : "open";
            }
            ticket.updatedAt = this.stamp();
            return SupportStore.forAdmin(ticket);
        });
    }

    async create(owner, { subject, text, email, appVersion }) {
        const cleanSubject = SupportStore.clean(String(subject ?? "").replace(/\s+/g, " "), SupportStore.MAX_SUBJECT, "einen Betreff");
        const cleanText = SupportStore.clean(text, SupportStore.MAX_TEXT, "dein Anliegen");
        const cleanEmail = SupportStore.email(email);
        return this.store.update(data => {
            data.tickets = Array.isArray(data.tickets) ? data.tickets : [];
            const open = data.tickets.filter(ticket => ticket.owner === owner && ticket.status !== "closed").length;
            if (open >= SupportStore.MAX_OPEN_PER_OWNER) throw SupportStore.error(429, "Du hast schon viele offene Anfragen - bitte antworte in einer davon.");
            if (data.tickets.length >= SupportStore.MAX_TICKETS) throw SupportStore.error(503, "Der Support nimmt gerade keine neuen Anfragen an. Bitte später noch einmal versuchen.");
            const at = this.stamp();
            const ticket = {
                id: crypto.randomUUID(), owner, email: cleanEmail,
                // Abbestell-Link für die Benachrichtigung ohne Konto (Konto: MailPreferences am Konto)
                mailKey: cleanEmail ? crypto.randomBytes(24).toString("base64url") : "", mailOff: false, subject: cleanSubject, status: "open", label: "unanswered",
                createdAt: at, updatedAt: at, userUnread: false, adminUnread: true,
                appVersion: String(appVersion ?? "").replace(/[^0-9.]/g, "").slice(0, 20),
                messages: [{ from: "user", text: cleanText, at }]
            };
            data.tickets.push(ticket);
            return SupportStore.forUser(ticket);
        });
    }

    /**
     * Nachricht anhängen.
     * @param {string} id Anfrage.
     * @param {"user"|"admin"} from Absender.
     * @param {string} text Text.
     * @param {string|null} owner Besitzer (Benutzer); null = Admin.
     */
    /**
     * @param {{live?: boolean, by?: {id: string, name: string}}} [options] by: wer vom Support geantwortet hat
     *   (Admin oder Moderator) - sehen nur Admin und Moderatoren.
     */
    async reply(id, from, text, owner = null, { live = false, by = null } = {}) {
        const cleanText = SupportStore.clean(text, SupportStore.MAX_TEXT, from === "admin" ? "eine Antwort" : "eine Nachricht");
        return this.store.update(data => {
            const ticket = (data.tickets ?? []).find(item => item.id === id && (owner === null || item.owner === owner));
            if (!ticket) throw SupportStore.error(404, "Anfrage nicht gefunden.");
            if (ticket.messages.length >= (live ? SupportStore.MAX_MESSAGES_LIVE : SupportStore.MAX_MESSAGES)) throw SupportStore.error(400, "Diese Anfrage ist sehr lang geworden - bitte eine neue Anfrage stellen.");
            const at = this.stamp();
            ticket.messages.push(from === "admin" && by ? { from, text: cleanText, at, by: { id: String(by.id), name: String(by.name ?? "").slice(0, 60) } } : { from, text: cleanText, at });
            ticket.updatedAt = at;
            const urgent = SupportStore.label(ticket) === "urgent";
            if (from === "admin") {
                ticket.status = "answered";
                ticket.userUnread = true;
                ticket.adminUnread = false;
                if (!urgent) ticket.label = "open";
            } else {
                ticket.status = "open";
                ticket.adminUnread = true;
                if (!urgent) ticket.label = "unanswered";
            }
            return { ticket: { ...ticket }, user: SupportStore.forUser(ticket), admin: SupportStore.forAdmin(ticket) };
        });
    }

    /** Gelesen (Benutzer: Antworten; Admin: neue Nachrichten). */
    async markRead(id, owner = null) {
        return this.store.update(data => {
            const ticket = (data.tickets ?? []).find(item => item.id === id && (owner === null || item.owner === owner));
            if (!ticket) throw SupportStore.error(404, "Anfrage nicht gefunden.");
            if (owner === null) ticket.adminUnread = false;
            else ticket.userUnread = false;
            return true;
        });
    }

    async setStatus(id, status, owner = null) {
        if (!["open", "closed"].includes(status)) throw SupportStore.error(400, "Ungültiger Status.");
        return this.store.update(data => {
            const ticket = (data.tickets ?? []).find(item => item.id === id && (owner === null || item.owner === owner));
            if (!ticket) throw SupportStore.error(404, "Anfrage nicht gefunden.");
            ticket.status = status === "open" ? (ticket.messages.at(-1)?.from === "admin" ? "answered" : "open") : "closed";
            if (status === "closed") {
                ticket.adminUnread = false;
                ticket.label = "done";
            } else if (SupportStore.label(ticket) === "done") {
                ticket.label = ticket.messages.at(-1)?.from === "admin" ? "open" : "unanswered";
            }
            ticket.updatedAt = this.stamp();
            return true;
        });
    }

    /** Anfrage zum Abbestell-Schlüssel "<Anfrage-Id>.<mailKey>" (ohne Konto) oder null. */
    async byMailKey(value) {
        const match = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,64})$/.exec(String(value ?? ""));
        if (!match) return null;
        const ticket = (await this.all()).find(item => item.id === match[1]);
        if (!ticket?.mailKey) return null;
        const a = Buffer.from(ticket.mailKey);
        const b = Buffer.from(match[2]);
        return a.length === b.length && crypto.timingSafeEqual(a, b) ? ticket : null;
    }

    /** Benachrichtigung ab-/anbestellen: für alle Anfragen desselben Benutzers mit derselben Adresse. */
    async setMailOff(ticketId, off) {
        return this.store.update(data => {
            const ticket = (data.tickets ?? []).find(item => item.id === ticketId);
            if (!ticket) throw SupportStore.error(404, "Anfrage nicht gefunden.");
            for (const item of data.tickets) {
                if (item.owner === ticket.owner && item.email === ticket.email) item.mailOff = Boolean(off);
            }
            return true;
        });
    }

    async remove(id) {
        return this.store.update(data => {
            const before = (data.tickets ?? []).length;
            data.tickets = (data.tickets ?? []).filter(ticket => ticket.id !== id);
            if (data.tickets.length === before) throw SupportStore.error(404, "Anfrage nicht gefunden.");
            return true;
        });
    }

    /** Anfragen ohne Aktivität seit KEEP_DAYS löschen. */
    async cleanup() {
        const limit = this.now() - SupportStore.KEEP_DAYS * 24 * 60 * 60 * 1000;
        const tickets = await this.all();
        if (!tickets.some(ticket => Date.parse(ticket.updatedAt) < limit)) return 0;
        return this.store.update(data => {
            const before = data.tickets.length;
            data.tickets = data.tickets.filter(ticket => Date.parse(ticket.updatedAt) >= limit);
            return before - data.tickets.length;
        });
    }
}
