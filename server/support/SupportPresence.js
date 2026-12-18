// server/support/SupportPresence.js
import path from "node:path";
import { JsonFileStore } from "../account/JsonFileStore.js";

/**
 * Wer gerade online ist (data/support-presence.json, damit es auch mit mehreren Server-Prozessen stimmt):
 * - Benutzer: die App meldet sich regelmäßig, solange es Support-Anfragen gibt (alle 20 s, mit offenem
 *   Support-Fenster alle 4 s). "window" = das Support-Fenster ist offen.
 * - Support (Admin und Moderatoren): solange die Liste der Support-Anfragen offen ist; dazu welche Anfrage
 *   gerade aufgeklappt ist ("Auch offen bei ..."), damit nicht zwei gleichzeitig antworten.
 * Online heißt: zuletzt gesehen vor höchstens ONLINE_MS. Geschrieben wird höchstens alle WRITE_MS je Eintrag
 * (oder wenn sich "window" ändert). Einträge älter als KEEP_MS fallen weg.
 * Sind beide online, ist es eine "Live-Sitzung": dann gilt keine Grenze für die Anzahl der Nachrichten.
 */
export class SupportPresence {
    static ONLINE_MS = 45 * 1000;
    static ADMIN_ONLINE_MS = 30 * 1000;
    static WRITE_MS = 10 * 1000;
    static KEEP_MS = 30 * 24 * 60 * 60 * 1000;

    constructor({ dataDir, now = Date.now }) {
        this.store = new JsonFileStore(path.join(dataDir, "support-presence.json"), () => ({ owners: {}, staff: {} }));
        this.now = now;
    }

    async touch(owner, window = false) {
        if (!owner) return;
        const now = this.now();
        const data = await this.store.read();
        const entry = data.owners?.[owner];
        if (entry && now - Date.parse(entry.at) < SupportPresence.WRITE_MS && Boolean(entry.window) === Boolean(window)) return;
        await this.store.update(current => {
            current.owners = current.owners ?? {};
            current.owners[owner] = { at: new Date(now).toISOString(), window: Boolean(window) };
            for (const [key, value] of Object.entries(current.owners)) {
                if (now - Date.parse(value.at) > SupportPresence.KEEP_MS) delete current.owners[key];
            }
        });
    }

    /**
     * Support ist da (Liste offen).
     * @param {{id: string, name: string}} staff Admin ("admin") oder Moderator (Konto-Id).
     * @param {string} [ticket] gerade aufgeklappte Anfrage.
     */
    async touchStaff(staff, ticket = "") {
        const now = this.now();
        const data = await this.store.read();
        const entry = data.staff?.[staff.id];
        if (entry && now - Date.parse(entry.at) < SupportPresence.WRITE_MS && entry.ticket === ticket) return;
        await this.store.update(current => {
            current.staff = current.staff ?? {};
            current.staff[staff.id] = { at: new Date(now).toISOString(), name: String(staff.name ?? "").slice(0, 60), ticket: String(ticket ?? "").slice(0, 40) };
            for (const [key, value] of Object.entries(current.staff)) {
                if (now - Date.parse(value.at) > SupportPresence.KEEP_MS) delete current.staff[key];
            }
        });
    }

    touchAdmin(ticket = "") {
        return this.touchStaff({ id: "admin", name: "Admin" }, ticket);
    }

    /** Wer vom Support gerade da ist: [{ id, name, ticket }]. */
    async staffOnline() {
        const now = this.now();
        return Object.entries((await this.store.read()).staff ?? {})
            .filter(([, value]) => now - Date.parse(value.at) <= SupportPresence.ADMIN_ONLINE_MS)
            .map(([id, value]) => ({ id, name: value.name, ticket: value.ticket }));
    }

    /** @returns {Promise<{online: boolean, window: boolean, lastSeen: string}>} */
    async of(owner) {
        const entry = (await this.store.read()).owners?.[owner];
        if (!entry) return { online: false, window: false, lastSeen: "" };
        const online = this.now() - Date.parse(entry.at) <= SupportPresence.ONLINE_MS;
        return { online, window: online && Boolean(entry.window), lastSeen: entry.at };
    }

    /** Irgendjemand vom Support ist da (Admin oder Moderator). */
    async adminOnline() {
        return (await this.staffOnline()).length > 0;
    }

    /** Live-Sitzung: Benutzer und Admin gerade beide da. */
    async live(owner) {
        return (await this.adminOnline()) && (await this.of(owner)).online;
    }
}
