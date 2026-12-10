import { LocalDB } from "./LocalDB.js";
import { AppDB } from "./AppDB.js";
import { StoreEvents } from "./StoreEvents.js";
import { AccountApi } from "../api/AccountApi.js";
import { PageLeave } from "../core/PageLeave.js";
import { BackupFile } from "../io/BackupFile.js";

/**
 * Abgleich der Daten dieses Browsers mit dem Konto auf dem Server (nur angemeldet).
 * - Beim Start, nach der Anmeldung und kurz nach jeder Änderung (gebündelt) wird abgeglichen.
 * - Es werden alle Datensätze und die gelöschten Ids geschickt; der Server führt zusammen (neuere Fassung
 *   gewinnt) und liefert den Stand zurück, den dieser Browser übernimmt.
 * - Was während des Abgleichs geändert wurde, bleibt erhalten und wird beim nächsten Mal geschickt.
 */
export class SyncService {
    static DELAY_MS = 3000;

    constructor(appCache, skillCache, api = AccountApi) {
        this.appCache = appCache;
        this.skillCache = skillCache;
        this.api = api;
        this.db = new AppDB();
        this.enabled = false;
        this.running = null;
        this.again = false;
        this.timer = null;
        this.lastSync = null;
        this.lastError = null;
        this.listeners = new Set();
        this.unsubscribe = null;
    }

    /** @param {Function} listener Wird nach jedem Abgleich aufgerufen ({ changed, error }). */
    onChange(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    enable() {
        if (this.enabled) return;
        this.enabled = true;
        this.unsubscribe = StoreEvents.on(() => this.schedule());
        PageLeave.set("sync", () => this.flushOnLeave());
    }

    disable() {
        this.enabled = false;
        clearTimeout(this.timer);
        this.unsubscribe?.();
        this.unsubscribe = null;
        PageLeave.remove("sync");
    }

    schedule() {
        if (!this.enabled) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.syncNow(), SyncService.DELAY_MS);
    }

    async readLocal() {
        await this.db.ensureStore();
        return LocalDB.get();
    }

    /**
     * Gleicht sofort ab (läuft schon ein Abgleich, folgt danach ein weiterer).
     * @returns {Promise<boolean>} true, wenn sich hier etwas geändert hat.
     */
    async syncNow() {
        if (!this.enabled) return false;
        clearTimeout(this.timer);
        if (this.running) {
            this.again = true;
            return this.running;
        }

        this.running = this.run().finally(() => {
            this.running = null;
            if (this.again) {
                this.again = false;
                this.schedule();
            }
        });
        return this.running;
    }

    async run() {
        let changed = false;
        try {
            const local = await this.readLocal();
            const deleted = StoreEvents.readDeleted();
            const result = await this.api.sync(local, deleted);
            changed = await this.apply(local, deleted, result);
            this.lastSync = new Date();
            this.lastError = null;
        } catch (error) {
            this.lastError = error.message;
            if (error.status === 401) this.disable();
        }

        if (changed) {
            await this.skillCache.load();
            await this.appCache.load();
        }
        this.listeners.forEach(listener => listener({ changed, error: this.lastError }));
        return changed;
    }

    /**
     * Übernimmt den Stand des Servers. Hier inzwischen neuere Fassungen bleiben und werden später geschickt.
     */
    async apply(sentRecords, sentDeleted, result) {
        let changed = false;
        await this.db.ensureStore();
        const current = new Map((await LocalDB.get()).map(record => [record.id, record]));
        const serverIds = new Set();

        for (const record of result.records ?? []) {
            serverIds.add(record.id);
            const mine = current.get(record.id);
            if (mine && SyncService.time(mine) > SyncService.time(record)) {
                this.again = true;
                continue;
            }
            if (!mine || JSON.stringify(mine) !== JSON.stringify(record)) {
                await LocalDB.update(record);
                changed = true;
            }
        }

        const serverDeleted = result.deleted ?? {};
        for (const [id, record] of current) {
            if (serverIds.has(id)) continue;
            if (serverDeleted[id] !== undefined && SyncService.time(record) <= serverDeleted[id]) {
                await LocalDB.delete(id);
                changed = true;
            } else {
                this.again = true;
            }
        }

        // Gesendete Löschungen sind beim Server angekommen
        const deleted = StoreEvents.readDeleted();
        Object.keys(sentDeleted).forEach(id => {
            if (deleted[id] === sentDeleted[id]) delete deleted[id];
        });
        StoreEvents.writeDeleted(deleted);
        return changed;
    }

    static time(record) {
        const time = Date.parse(record?.updatedAt ?? "");
        return Number.isFinite(time) ? time : 0;
    }

    /**
     * Nach der Anmeldung: Links der übernommenen Dateien anpassen (Ordner dieses Browsers -> Konto).
     * @param {{from: string, to: string}|null} relink Präfixe.
     */
    async relinkFiles(relink) {
        if (!relink?.from || !relink?.to) return;
        const records = await this.readLocal();
        const links = new Map();
        BackupFile.collectFiles(records).forEach(file => {
            if (file.link.startsWith(relink.from)) links.set(file.link, relink.to + file.link.slice(relink.from.length));
        });
        if (!links.size) return;

        BackupFile.relink(records, links);
        const now = new Date().toISOString();
        for (const record of records) {
            if (BackupFile.collectFiles([record]).some(file => file.link.startsWith(relink.to))) {
                record.updatedAt = now;
                await LocalDB.update(record);
            }
        }
        await this.appCache.load();
    }

    /** Abmelden: alle Daten aus diesem Browser entfernen. */
    async clearLocal() {
        const records = await this.readLocal();
        for (const record of records) await LocalDB.delete(record.id);
        StoreEvents.writeDeleted({});
        await this.skillCache.load();
        await this.appCache.load();
    }

    /** Beim Verlassen der Seite: offene Änderungen noch schicken (nur kleine Datenmengen, keepalive). */
    flushOnLeave() {
        if (!this.enabled || !this.timer) return;
        clearTimeout(this.timer);
        this.timer = null;
        this.readLocal().then(records => {
            const body = JSON.stringify({ records, deleted: StoreEvents.readDeleted() });
            if (body.length > 60000) return;
            fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
        }).catch(() => {});
    }
}
