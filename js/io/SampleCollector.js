import { Analyzer } from "../analysis/Analyzer.js";

/**
 * Beispielseiten für den Adminbereich (Verbesserungen): Übernimmt der Admin eine Anzeige einer Jobbörse, schickt die
 * App die gelesene Seite und das, was sie erkannt hat (Titel, Firma, Ort), an den Server. Nur wenn der Browser im
 * Adminbereich angemeldet ist und das Sammeln eingeschaltet ist - für alle anderen passiert nichts (eine Abfrage je
 * Sitzung, Antwort "nicht erlaubt"). Fehler stören den Import nie.
 */
export class SampleCollector {
    static #enabled = null;

    static enabled() {
        SampleCollector.#enabled ??= fetch("/api/admin/jobboard-samples/state", { cache: "no-store" })
            .then(response => (response.ok ? response.json() : null))
            .then(data => Boolean(data?.enabled))
            .catch(() => false);
        return SampleCollector.#enabled;
    }

    /**
     * @param {string} url Adresse der Anzeige.
     * @param {{board?: string, html?: string, text?: string, lines?: string[]}} result Ergebnis des UrlImporter.
     */
    static async collect(url, result) {
        try {
            if (!result?.board || !result.html) return;
            if (!(await SampleCollector.enabled())) return;
            const log = console.log;
            console.log = () => {};
            let analysed;
            try {
                analysed = new Analyzer().analyze(result.text ?? "");
            } finally {
                console.log = log;
            }
            const recognized = {
                title: analysed?.job?.title ?? "",
                company: analysed?.company?.name ?? "",
                city: analysed?.job?.workLocation?.city ?? analysed?.company?.location?.city ?? "",
                lines: result.lines?.length ?? 0
            };
            await fetch("/api/admin/jobboard-samples", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url, board: result.board, html: result.html, recognized })
            });
            console.info(`[Import] Beispielseite für den Adminbereich gespeichert (${result.board}).`);
        } catch (error) {
            console.warn("[Import] Beispielseite nicht gespeichert:", error.message);
        }
    }
}
