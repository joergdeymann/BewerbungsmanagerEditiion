/**
 * Ruft hinterlegte Speicherfunktionen auf, bevor die Seite verlassen wird: Tab schließen, neu laden,
 * wegnavigieren, Tab oder Fenster wechseln (pagehide, visibilitychange "hidden").
 * Je Schlüssel gibt es genau eine Funktion; ein erneutes set ersetzt die vorige (kein Anhäufen beim Neuzeichnen).
 */
export class PageLeave {
    static callbacks = new Map();
    static installed = false;

    /**
     * @param {string} key Schlüssel, z.B. "communication".
     * @param {Function} callback Speichert ungespeicherte Änderungen.
     */
    static set(key, callback) {
        PageLeave.callbacks.set(key, callback);
        PageLeave.install();
    }

    /**
     * @param {string} key Schlüssel der zu entfernenden Funktion.
     */
    static remove(key) {
        PageLeave.callbacks.delete(key);
    }

    static install() {
        if (PageLeave.installed || typeof window === "undefined") return;
        PageLeave.installed = true;

        window.addEventListener("pagehide", () => PageLeave.flush());
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden") PageLeave.flush();
        });
    }

    /**
     * Startet alle Speicherfunktionen sofort (die IndexedDB-Transaktion beginnt noch vor dem Entladen).
     */
    static flush() {
        PageLeave.callbacks.forEach(callback => {
            try {
                callback();
            } catch {
                // Ein Fehler darf die übrigen Speicherfunktionen nicht verhindern
            }
        });
    }
}
