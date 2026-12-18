import { DetailBaseTemplate } from "./DetailBaseTemplate.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { FormatUtils } from "../../utils/FormatUtils.js";
import { TextBlockFormatter } from "../../utils/TextBlockFormatter.js";
import { LegalFormConstants } from "../../constants/LegalFormConstants.js";

export class CompanyTemplate extends DetailBaseTemplate {

    render(application) {
        const description = application.company?.description;

        return `
            <section class="subsection-display">
                <section class="section-header">
                    <div>
                        <span class="section-icon">🏢</span>
                        <div>
                            <h2>Firmeninformation</h2>
                            <p>Alle Informationen über das Unternehmen.</p>
                        </div>
                    </div>
                </section>
                
                <section class="section-body field-grid">
                    <div class="field">
                        <label>Firmenname</label>
                        <p>${HtmlUtils.escape(application.company?.name || "—")}</p>
                    </div>

                    <div class="field">
                        <label>Rechtsform</label>
                        <p>${HtmlUtils.escape(LegalFormConstants.shortLabel(application.company?.legalForm) || "—")}</p>
                    </div>
 
                    <div class="field">
                        <label>Eigentumsform</label>
                        <p>${HtmlUtils.escape(application.company?.ownership || "—")}</p>
                    </div>

                    <div class="field">
                        <label>Adresse</label>
                        <p>
                            ${HtmlUtils.escape(application.company?.address?.data?.street || "")}
                            ${HtmlUtils.escape(application.company?.address?.data?.houseNumber || "")}<br>

                            ${HtmlUtils.escape(
                                application.company?.address?.data?.zip || ""
                            )}
                            ${HtmlUtils.escape(
                                application.company?.address?.data?.city || ""
                            )}<br>

                            ${HtmlUtils.escape(
                                application.company?.address?.data?.country || ""
                            )}
                        </p>
                    </div>
                    <div class="field">
                        <label>Telefon</label>
                        <p>${application.company?.phone ? `<a href="tel:${HtmlUtils.escape(String(application.company.phone).replace(/[^+\d]/g, ""))}">${HtmlUtils.escape(application.company.phone)}</a>` : "—"}</p>
                    </div>
                    <div class="field">
                        <label>E-Mail</label>
                        <p>${application.company?.email ? `<a href="mailto:${HtmlUtils.escape(application.company.email)}">${HtmlUtils.escape(application.company.email)}</a>` : "—"}</p>
                        ${application.company?.email && application.company?.emailFromImprint ? `<p class="muted">aus dem Impressum - besser über das Karriereportal bewerben</p>` : ""}
                    </div>
                    <div class="field field-ultra-wide">
                        <label>Webseite</label>
                        <p>${this.link(application.company?.website)}</p>
                    </div>
                    <div class="field field-ultra-wide">
                        <label>Karriereportal</label>
                        <p>${this.link(application.company?.careerUrl)}</p>
                    </div>
                    <div class="field">
                        <label>Branche</label>
                        <p>${HtmlUtils.escape(application.company?.industry || "—")}</p>
                    </div>
                    <div class="field">
                        <label>Unternehmensgröße</label>
                        <p>${HtmlUtils.escape(application.company?.size || "—")}</p>
                    </div>
                    <div class="field">
                        <label>Gegründet</label>
                        <p>${HtmlUtils.escape(application.company?.founded || "—")}</p>
                    </div>
                    <div class="field">
                        <label>Standorte</label>
                        <p>${HtmlUtils.escape(String(application.company?.branches?.count || "—"))}</p>
                    </div>
                    <div class="field">
                        <label>Verifiziert am</label>
                        <p>${HtmlUtils.escape(FormatUtils.toGermanDate(application.company?.verifiedAt || "—"))}</p>
                    </div>
                </section>

                <section class="section-body">
                    <div class="field">
                        <label>Standorte (Liste)</label>
                        ${this.list(application.company?.branches?.locations)}
                    </div>
                    <div class="field">
                        <label>Spezialisierungen</label>
                        ${this.list(application.company?.specialties)}
                    </div>
                    <div class="field">
                        <label>Selbstbeschreibung</label>
                        <p class="text-content">${description ? new TextBlockFormatter().toHtml(description) : "—"}</p>
                    </div>
                </section>
            </section>
        `;
    }
}