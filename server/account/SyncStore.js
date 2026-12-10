// server/account/SyncStore.js
import path from "node:path";
import { JsonFileStore } from "./JsonFileStore.js";
import { AccountConstants } from "./AccountConstants.js";

/**
 * Abgeglichene Daten eines Kontos: data/accounts/<Konto-Id>/records.json
 * { records: { <id>: Datensatz }, deleted: { <id>: Zeitpunkt (ms) } }
 *
 * Zusammenführen je Datensatz: der neuere (updatedAt) gewinnt; ein Löschen gewinnt gegen ältere Fassungen,
 * eine nach dem Löschen geänderte Fassung holt den Datensatz zurück. Gelöschte werden 180 Tage gemerkt.
 */
export class SyncStore {
    constructor(accountStore, now = Date.now) {
        this.accountStore = accountStore;
        this.now = now;
        this.files = new Map();
    }

    file(accountId) {
        if (!this.files.has(accountId)) {
            const dir = this.accountStore.accountDir(accountId);
            this.files.set(accountId, new JsonFileStore(path.join(dir, "records.json"), () => ({ records: {}, deleted: {} })));
        }
        return this.files.get(accountId);
    }

    static time(record) {
        const time = Date.parse(record?.updatedAt ?? "");
        return Number.isFinite(time) ? time : 0;
    }

    /**
     * Führt die Daten des Geräts mit denen des Servers zusammen.
     * @param {string} accountId Konto-Id.
     * @param {{records: object[], deleted: Object<string, number>}} incoming Daten des Geräts.
     * @returns {Promise<{records: object[], deleted: Object<string, number>}>} Stand nach dem Zusammenführen.
     */
    merge(accountId, incoming) {
        return this.file(accountId).update(data => {
            const now = this.now();

            Object.entries(incoming.deleted ?? {}).forEach(([id, time]) => {
                const deletedAt = Number(time);
                if (!Number.isFinite(deletedAt)) return;
                if (deletedAt > (data.deleted[id] ?? 0)) data.deleted[id] = Math.min(deletedAt, now);
            });

            (incoming.records ?? []).forEach(record => {
                const current = data.records[record.id];
                if (!current || SyncStore.time(record) > SyncStore.time(current)) data.records[record.id] = record;
            });

            Object.entries(data.deleted).forEach(([id, deletedAt]) => {
                const record = data.records[id];
                if (record && SyncStore.time(record) > deletedAt) delete data.deleted[id];
                else delete data.records[id];
            });

            const keepFrom = now - AccountConstants.SYNC_TOMBSTONE_DAYS * 24 * 60 * 60 * 1000;
            Object.keys(data.deleted).forEach(id => {
                if (data.deleted[id] < keepFrom) delete data.deleted[id];
            });

            return { records: Object.values(data.records), deleted: { ...data.deleted } };
        });
    }

    async read(accountId) {
        const data = await this.file(accountId).read();
        return { records: Object.values(data.records), deleted: { ...data.deleted } };
    }

    forget(accountId) {
        this.files.delete(accountId);
    }
}
