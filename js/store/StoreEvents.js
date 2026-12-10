/**
 * Meldet Änderungen an den gespeicherten Daten (z.B. für den Abgleich mit dem Server).
 * Ohne Abhängigkeiten, damit die Datenspeicher keine Kreis-Importe bekommen.
 */
export class StoreEvents {
    static listeners = new Set();
    static DELETED_KEY = "bmSyncDeleted";

    /**
     * @param {Function} listener Wird mit { type: "save" | "delete", id } aufgerufen.
     * @returns {Function} Abmelden.
     */
    static on(listener) {
        StoreEvents.listeners.add(listener);
        return () => StoreEvents.listeners.delete(listener);
    }

    static emit(type, id) {
        StoreEvents.listeners.forEach(listener => {
            try {
                listener({ type, id });
            } catch (error) {
                console.error("StoreEvents:", error);
            }
        });
    }

    /**
     * Gelöschte Datensätze merken (für den Abgleich): Id -> Zeitpunkt (ms).
     * @returns {Object<string, number>}
     */
    static readDeleted() {
        try {
            return JSON.parse(localStorage.getItem(StoreEvents.DELETED_KEY) || "{}") || {};
        } catch {
            return {};
        }
    }

    static writeDeleted(deleted) {
        try {
            if (Object.keys(deleted).length) localStorage.setItem(StoreEvents.DELETED_KEY, JSON.stringify(deleted));
            else localStorage.removeItem(StoreEvents.DELETED_KEY);
        } catch {
            // localStorage nicht verfügbar: Löschen wird dann nicht abgeglichen
        }
    }

    static markDeleted(id) {
        const deleted = StoreEvents.readDeleted();
        deleted[id] = Date.now();
        StoreEvents.writeDeleted(deleted);
    }
}
