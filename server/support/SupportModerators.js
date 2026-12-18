// server/support/SupportModerators.js
import path from "node:path";
import { JsonFileStore } from "../account/JsonFileStore.js";

/**
 * Moderatoren des Supports (data/support-moderators.json): Konten, die Kundenanfragen beantworten dürfen.
 * Der Admin lädt per E-Mail-Adresse eines bestehenden Kontos ein; erst wenn der Moderator in der App zustimmt
 * (Vertraulichkeit), bekommt er Zugriff. Zugriff nur mit Passkey oder Code-App am Konto (zweiter Faktor),
 * weil Moderatoren Nachrichten der Kunden lesen. Moderatoren sehen keine E-Mail-Adressen der Kunden, können
 * nichts löschen und keine Moderatoren verwalten.
 * Eintrag: { accountId, email, name, invitedAt, acceptedAt, notify, answers, lastAnswerAt }
 */
export class SupportModerators {
    static MAX = 50;

    constructor({ dataDir, now = Date.now }) {
        this.store = new JsonFileStore(path.join(dataDir, "support-moderators.json"), () => ({ moderators: [] }));
        this.now = now;
    }

    static error(status, message) {
        return Object.assign(new Error(message), { status });
    }

    async list() {
        const data = await this.store.read();
        return Array.isArray(data.moderators) ? data.moderators : [];
    }

    async get(accountId) {
        return (await this.list()).find(entry => entry.accountId === accountId) ?? null;
    }

    static cleanName(value) {
        const name = String(value ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
        if (!name) throw SupportModerators.error(400, "Bitte einen Anzeigenamen eingeben (z.B. den Vornamen).");
        return name;
    }

    async add(account, name) {
        const cleanName = SupportModerators.cleanName(name);
        return this.store.update(data => {
            data.moderators = Array.isArray(data.moderators) ? data.moderators : [];
            if (data.moderators.some(entry => entry.accountId === account.id)) throw SupportModerators.error(409, "Dieses Konto ist schon Moderator bzw. eingeladen.");
            if (data.moderators.length >= SupportModerators.MAX) throw SupportModerators.error(400, "Es gibt schon sehr viele Moderatoren.");
            const entry = { accountId: account.id, email: account.email, name: cleanName, invitedAt: new Date(this.now()).toISOString(), acceptedAt: "", notify: true, answers: 0, lastAnswerAt: "" };
            data.moderators.push(entry);
            return entry;
        });
    }

    async change(accountId, change) {
        return this.store.update(data => {
            const entry = (data.moderators ?? []).find(item => item.accountId === accountId);
            if (!entry) throw SupportModerators.error(404, "Kein Moderator.");
            change(entry);
            return { ...entry };
        });
    }

    accept(accountId) {
        return this.change(accountId, entry => { entry.acceptedAt ||= new Date(this.now()).toISOString(); });
    }

    setNotify(accountId, enabled) {
        return this.change(accountId, entry => { entry.notify = Boolean(enabled); });
    }

    counted(accountId) {
        return this.change(accountId, entry => {
            entry.answers = (Number(entry.answers) || 0) + 1;
            entry.lastAnswerAt = new Date(this.now()).toISOString();
        });
    }

    async remove(accountId) {
        return this.store.update(data => {
            const before = (data.moderators ?? []).length;
            data.moderators = (data.moderators ?? []).filter(entry => entry.accountId !== accountId);
            if (data.moderators.length === before) throw SupportModerators.error(404, "Kein Moderator.");
            return true;
        });
    }
}
