// server/account/LoginState.js
import { JsonFileStore } from "./JsonFileStore.js";

/**
 * Kurzlebige Zustände der Anmeldung (angefangene Anmeldungen, Passkey-Challenges, Code-App-Geheimnis während der
 * Einrichtung) in einer Datei statt im Arbeitsspeicher - damit die Anmeldung auch klappt, wenn Plesk/Passenger
 * mehrere Node-Prozesse startet oder den Prozess zwischendurch neu startet.
 * Jeder Eintrag hat "expires" (Zeitstempel in ms); abgelaufene Einträge gelten als nicht vorhanden.
 */
export class LoginState {
    constructor(filePath, now = Date.now) {
        this.store = new JsonFileStore(filePath, () => ({}));
        this.now = now;
    }

    prune(data) {
        const now = this.now();
        for (const [key, value] of Object.entries(data)) {
            if (!value || value.expires <= now) delete data[key];
        }
    }

    /** Kopie des Eintrags oder null. */
    async get(key) {
        const data = await this.store.read();
        const entry = data[key];
        return entry && entry.expires > this.now() ? structuredClone(entry) : null;
    }

    async set(key, value) {
        await this.store.update(data => {
            this.prune(data);
            data[key] = value;
        });
    }

    async delete(key) {
        await this.store.update(data => {
            this.prune(data);
            delete data[key];
        });
    }

    /** Eintrag lesen und löschen (einmal verwendbar). */
    async take(key) {
        return this.store.update(data => {
            this.prune(data);
            const entry = data[key] ?? null;
            delete data[key];
            return entry;
        });
    }

    /**
     * Eintrag unter Sperre ändern.
     * @param {string} key
     * @param {Function} change (entry|null) => Ergebnis; entry ist veränderbar.
     * @param {Function} [create] () => neuer Eintrag, wenn keiner da ist.
     */
    async patch(key, change, create = null) {
        return this.store.update(data => {
            this.prune(data);
            if (!data[key] && create) data[key] = create();
            return change(data[key] ?? null);
        });
    }
}
