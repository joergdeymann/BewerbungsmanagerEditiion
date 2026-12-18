// server/support/SupportPresence.js
import path from "node:path";
import { JsonFileStore } from "../account/JsonFileStore.js";

/**
 * Wer gerade online ist (data/support-presence.json, damit es auch mit mehreren Server-Prozessen stimmt):
 * - Benutzer: die App meldet sich regelmäßig, solange es Support-Anfragen gibt (alle 20 s, mit offenem
 *   Support-Fenster alle 4 s). "window" = das Support-Fenster ist offen.
 * - Admin: solange die Liste der Support-Anfragen offen ist.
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
        this.store = new JsonFileStore(path.join(dataDir, "support-presence.json"), () => ({ owners: {}, admin: null }));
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

    async touchAdmin() {
        const now = this.now();
        const data = await this.store.read();
        if (data.admin && now - Date.parse(data.admin) < SupportPresence.WRITE_MS) return;
        await this.store.update(current => {
            current.admin = new Date(now).toISOString();
        });
    }

    /** @returns {Promise<{online: boolean, window: boolean, lastSeen: string}>} */
    async of(owner) {
        const entry = (await this.store.read()).owners?.[owner];
        if (!entry) return { online: false, window: false, lastSeen: "" };
        const online = this.now() - Date.parse(entry.at) <= SupportPresence.ONLINE_MS;
        return { online, window: online && Boolean(entry.window), lastSeen: entry.at };
    }

    async adminOnline() {
        const at = (await this.store.read()).admin;
        return Boolean(at) && this.now() - Date.parse(at) <= SupportPresence.ADMIN_ONLINE_MS;
    }

    /** Live-Sitzung: Benutzer und Admin gerade beide da. */
    async live(owner) {
        return (await this.adminOnline()) && (await this.of(owner)).online;
    }
}
