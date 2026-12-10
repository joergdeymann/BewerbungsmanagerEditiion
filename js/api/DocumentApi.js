/**
 * Schnittstelle zum Server für hochgeladene Dateien (/api/upload). Fehler werden als Error mit der Meldung
 * des Servers geworfen; die Anzeige übernimmt der Aufrufer.
 */
export class DocumentApi {

    /**
     * @param {Blob} data Inhalt der Datei.
     * @param {string} name Originalname (mit Endung).
     * @returns {Promise<{link: string, originalName: string}>} Link der gespeicherten Datei.
     */
    static async upload(data, name) {
        const response = await fetch("/api/upload", {
            method: "POST",
            headers: {
                "X-Original-Filename": encodeURIComponent(name)
            },
            body: data
        });

        if (!response.ok) {
            let message = "Upload fehlgeschlagen.";
            try {
                const body = await response.json();
                if (body?.error) message = body.error;
            } catch {
                // keine JSON-Antwort, Standardmeldung verwenden
            }
            throw new Error(message);
        }

        return response.json();
    }

    /**
     * Lädt eine hochgeladene Datei (nur eigene; fremde oder fehlende ergeben null).
     * @param {string} link Link der Datei (/documents/...).
     * @returns {Promise<Blob|null>}
     */
    static async download(link) {
        try {
            const response = await fetch(link);
            return response.ok ? await response.blob() : null;
        } catch {
            return null;
        }
    }
}
