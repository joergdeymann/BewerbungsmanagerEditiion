import { ImportJobPage } from "../io/ImportJobPage.js";
import { JobBoardConstants } from "../../shared/JobBoardConstants.js";
import { ArbeitsagenturImporter } from "./ArbeitsagenturImporter.js";
import { PersonioFeed } from "../io/PersonioFeed.js";

export class UrlImporter {

    constructor() {
        this.page = new ImportJobPage();
        this.arbeitsagentur = new ArbeitsagenturImporter();
    }

    /**
     * Übernimmt eine Stellenanzeige: Arbeitsagentur über ihre Schnittstelle (mit dem HTML vom Lesezeichen als
     * Rückfall), sonst aus dem HTML vom Lesezeichen oder per Abruf über den Server.
     * @param {string} url Adresse der Anzeige.
     * @param {string|null} [html] HTML vom Lesezeichen.
     */
    async load(url, html = null) {
        const refnr = JobBoardConstants.arbeitsagenturRef(url);
        if (refnr) {
            try {
                const result = await this.arbeitsagentur.load(refnr, url);
                if (!result.blocked) return result;
            } catch (error) {
                if (!html) throw error;
                console.warn(`[Import] Arbeitsagentur-Schnittstelle: ${error.message} - nehme die Seite vom Lesezeichen.`);
            }
        }
        // Personio: Firmenname und Website aus dem XML-Feed der Karriereseite (PersonioFeed)
        return html ? PersonioFeed.enrich(this.fromHtml(html, url), url, this) : this.fetch(url);
    }

    /**
     * Ruft die Seite über den Server ab und extrahiert die Anzeige. Jobbörsen, die automatisches Auslesen
     * untersagen (auch LinkedIn), nur über das Lesezeichen; die Arbeitsagentur über ihre Schnittstelle.
     */
    async fetch(url) {
        const board = JobBoardConstants.find(url);
        if (board?.serverFetch === false) throw new Error(JobBoardConstants.bookmarkletOnly(board.name));
        const refnr = JobBoardConstants.arbeitsagenturRef(url);
        if (refnr) return this.arbeitsagentur.load(refnr, url);
        const result = this.fromHtml(await this.getHtml(url), url);
        return PersonioFeed.isPersonio(url) ? PersonioFeed.enrich(result, url, this) : result;
    }

    /** Extrahiert die Anzeige aus bereits vorliegendem HTML (z. B. vom Bookmarklet). */
    fromHtml(html, url) {
        return { html, ...this.page.extract(html, url) };
    }

    async getHtml(url, endpoint = "/api/fetch-url") {
        let response;
        try {
            response = await fetch(`${endpoint}?url=${encodeURIComponent(url)}`);
        } catch (error) {
            console.error(`Abruf fehlgeschlagen (${endpoint}):`, error);
            throw new Error(
                `Der lokale Server ist nicht erreichbar (${error.message}). Läuft "node server.js"?`
            );
        }

        const contentType = response.headers.get("content-type") || "";

        if (!response.ok) {
            const body = contentType.includes("application/json")
                ? (await response.json()).error
                : `HTTP-Fehler ${response.status}`;
            throw new Error(body || `HTTP-Fehler ${response.status}`);
        }

        return await response.text();
    }
}
