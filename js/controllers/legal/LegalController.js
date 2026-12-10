/**
 * Lädt Impressum und Datenschutzerklärung vom Server (/api/legal/<name>, mit den Angaben des Betreibers).
 */
export class LegalController {

    /**
     * @param {"impressum"|"datenschutz"} name Seite.
     * @returns {Promise<string>} HTML (vom eigenen Server, aus legal/<name>.html).
     */
    /**
     * @returns {Promise<string>} Firmendaten für den Footer (eine Zeile, leer wenn nicht eingestellt).
     */
    async footerLine() {
        try {
            const response = await fetch("/api/legal/footer", { cache: "no-cache" });
            return response.ok ? (await response.json()).line ?? "" : "";
        } catch {
            return "";
        }
    }

    async load(name) {
        const response = await fetch(`/api/legal/${name}`, { cache: "no-cache" });
        if (!response.ok) throw new Error("Der Text ist gerade nicht verfügbar.");
        return response.text();
    }
}
