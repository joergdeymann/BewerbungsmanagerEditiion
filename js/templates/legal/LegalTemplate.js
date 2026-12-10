import { HtmlUtils } from "../../utils/HtmlUtils.js";

/**
 * Rahmen für Impressum und Datenschutzerklärung (der Text kommt vom eigenen Server).
 */
export class LegalTemplate {

    render(html) {
        return `
            <section class="subsection-display content-frame legal-page">
                <section class="section-body legal-text">${html}</section>
            </section>
        `;
    }

    error(message) {
        return this.render(`<p class="data-status--error">${HtmlUtils.escape(message)}</p>`);
    }
}
