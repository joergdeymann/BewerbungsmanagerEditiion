import { DetailBaseTemplate } from "./DetailBaseTemplate.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";

export class SourcesTemplate extends DetailBaseTemplate {

    render(application) {

        const combinedSources = this.combineSources(application);

        return `
            <section class="subsection-display">
                <section class="section-header">
                    <div>
                        <span class="section-icon">🌐</span>
                        <div>
                            <h2>Quellen</h2>
                            <p>Information wo die Daten herkommen</p>
                        </div>
                    </div>
                </section>
                
                <section class="section-body sources-body">
                    <div class="field">
                        <label>Gesuchte Stelle</label>
                        <p>${HtmlUtils.escape(application.job?.title || "—")}</p>
                    </div>

                    
                    <div class="field">
                        <label>Stellenanzeige</label>
                        <p>${this.sourceLink(this.postingUrl(application))}</p>
                    </div>

                    <div class="field">
                        <label>Unternehmensseite</label>
                        <p>${this.sourceLink(application.company?.website)}</p>
                    </div>

                    <div class="field field-ultra-wide">
                        <label>Weitere Quellen</label>
                        <div id="sourcesList" class="contact-list">
                            <div class="field-with-button contact-row sources-header">
                                <span data-sort="date">Datum <span class="sort-arrow" data-sort-arrow="date"></span></span>
                                <span data-sort="name">Name <span class="sort-arrow" data-sort-arrow="name"></span></span>
                            </div>
                            ${this.sourceRows(combinedSources)}
                        </div>
                    </div>
                </section>
            </section>
        `;

    }

    /**
     * Link, dessen Anzeige ohne den Teil ab "?" auskommt; aufgerufen wird die vollständige Adresse.
     * @param {string} url Adresse.
     * @returns {string} HTML des Links oder "—".
     */
    sourceLink(url) {
        if (!url || typeof url !== "string") return this.link(url);
        return this.link(url, this.urlLabel(url));
    }

    /**
     * Link zur Stellenanzeige: das Feld job.url, bei älteren Datensätzen ohne Eintrag die Adresse des
     * ersten importierten Textes der Anzeige (Seiten der Firmen-Website zählen nicht).
     * @param {object} application Application-Model.
     * @returns {string} Adresse oder "".
     */
    postingUrl(application) {
        if (application.job?.url) return application.job.url;

        return (application.importedRawData ?? []).find(entry => entry.url && !entry.supplement)?.url ?? "";
    }

    sourceRows(references) {
        if (!references.length) {
            return `<p class="muted">Keine weiteren Quellen erfasst.</p>`;
        }

        return references.map(reference => `
            <div class="field-with-button contact-row sources-row" data-url="${HtmlUtils.escape(reference.url)}" data-date="${HtmlUtils.escape(reference.capturedAt || "")}" data-name="${HtmlUtils.escape(reference.name || "")}">
                <span>${HtmlUtils.escape(reference.capturedAt || "—")}</span>
                <span>${reference.name ? this.link(reference.url, reference.name) : this.sourceLink(reference.url)}</span>
            </div>
        `).join("");
    }

    // Fasst die Quellen-Liste und den (nur lesend genutzten) Import-Verlauf des
    // Editors für die Anzeige zusammen. Es fließt nichts in umgekehrter
    // Richtung zurück - "references" bleibt von "importedRawData" unabhängig.
    combineSources(application) {
        const references = application.references || [];
        const imported = (application.importedRawData || []).map(entry => ({
            url: entry.url,
            capturedAt: entry.capturedAt,
            name: this.importName(entry.url)
        }));

        return [...references, ...imported];
    }

    // "Import (linkedin.com)" statt "Import (URL)", wenn die Adresse eine Domain hat.
    importName(url) {
        if (!url) return "Import (manuell)";

        try {
            return `Import (${new URL(url).hostname.replace(/^www\./, "")})`;
        } catch {
            return "Import (URL)";
        }
    }
}