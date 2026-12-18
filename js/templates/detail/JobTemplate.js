import { BenefitConstants } from "../../constants/BenefitConstants.js";
import { ProfessionConstants } from "../../constants/ProfessionConstants.js";
import { DetailBaseTemplate } from "./DetailBaseTemplate.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { FormatUtils } from "../../utils/FormatUtils.js";

export class JobTemplate extends DetailBaseTemplate {

    render(application, skills = []) {

        const workLocation = this.workLocationText(application);

        return `
            <section class="subsection-display">
                <section class="section-header">
                    <div>
                        <span class="section-icon">💼</span>
                        <div>
                            <h2>Stelle: ${HtmlUtils.escape(application.job?.title || "—")}</h2>
                            <p>Arbeitsstelle, die das Unternehmen anbietet</p>
                        </div>
                    </div>
                </section>

                <section class="section-body field-grid">
                    ${application.job?.field ? `<div class="field">
                        <label>Berufsfeld</label>
                        <p>${HtmlUtils.escape(ProfessionConstants.label(application.job.field) || application.job.field)}</p>
                    </div>` : ""}
                    <div class="field">
                        <label>Arbeitsort</label>
                        <p>${workLocation ? HtmlUtils.escape(workLocation).replace(/\n/g, "<br>") : "—"}</p>
                    </div>
                    <div class="field">
                        <label>Beschäftigungsart</label>
                        <p>${HtmlUtils.escape((application.job?.workModel?.type || []).join(", ") || "—")}</p>
                    </div>
                    <div class="field">
                        <label>Arbeitszeit</label>
                        <p>${HtmlUtils.escape((application.job?.workModel?.workTime || []).join(", ") || "—")}</p>
                    </div>
                    <div class="field-column">
                        <div class="field">
                            <label>Arbeitsmodell</label>
                            <p>${HtmlUtils.escape((application.job?.workModel?.workDays || []).map(day => day.type).join(", ") || "—")}</p>
                        </div>
                        <div class="field">
                            <label>Arbeitstage pro Woche</label>
                            ${this.workDays(application)}
                            ${this.workNotes(application)}
                        </div>
                    </div>
                    <div class="field-column">
                        <div class="field">
                            <label>Gehalt</label>
                            ${this.wageWithExtras(application)}
                        </div>
                        ${application.job?.wage?.tariff ? `
                        <div class="field">
                            <label>Tarif / Eingruppierung</label>
                            <p>${HtmlUtils.escape(application.job.wage.tariff)}</p>
                        </div>` : ""}
                        <div class="field">
                            <label>Urlaubsgeld</label>
                            <p>${HtmlUtils.escape(FormatUtils.formatCurrency(application.job?.wage?.holiday) || this.extraMentioned(application, "Urlaubsgeld"))}</p>
                            ${this.holidayNote(application)}
                        </div>
                        <div class="field">
                            <label>Weihnachtsgeld</label>
                            <p>${HtmlUtils.escape(FormatUtils.formatCurrency(application.job?.wage?.christmas) || this.extraMentioned(application, "Weihnachtsgeld"))}</p>
                        </div>
                    </div>
                    <div class="field-column">
                        <div class="field">
                            <label>Kennziffer</label>
                            <p>${HtmlUtils.escape(application.job?.referenceNumber || "—")}</p>
                        </div>
                    </div>
                </section>

                <section class="section-body">
                    <div class="field field-ultra-wide">
                        <label>Badges</label>
                        <p>${this.skillBadges(application.job?.tags, skills)}</p>
                    </div>
                    ${application.job?.intro?.length ? `
                    <div class="field field-ultra-wide">
                        <label>Jobvorstellung</label>
                        ${this.paragraphs(application.job.intro)}
                    </div>` : ""}
                    <div class="field field-ultra-wide">
                        <label>Aufgaben</label>
                        ${this.list(application.job?.tasks)}
                    </div>
                    ${application.job?.other?.length ? `
                    <div class="field field-ultra-wide">
                        <label>Sonstiges</label>
                        ${this.paragraphs(application.job.other)}
                    </div>` : ""}
                </section>
            </section>
        `;

    }

    /**
     * Zeigt unter dem Urlaubsgeld den Originaltext der Anzeige und den Hinweis,
     * dass der Betrag aus einem Gehaltsanteil berechnet wurde (WageModel).
     * @param {object} application Application-Model.
     * @returns {string} HTML oder "".
     */
    /** Absätze (Jobvorstellung, Sonstiges) als Text. */
    paragraphs(items) {
        // Ein Feld, Absätze durch Leerzeile getrennt
        return `<p class="job-paragraphs">${(items ?? []).filter(Boolean).map(item => HtmlUtils.escape(item)).join("<br><br>")}</p>`;
    }

    holidayNote(application) {
        const wage = application.job?.wage;
        if (!wage) return "";

        const note = wage.holidayNote ?? "";
        if (!note && !wage.holidayText) return "";

        return `
            <p class="muted">${HtmlUtils.escape(wage.holidayText || "")}</p>
            ${note ? `<p class="muted">${HtmlUtils.escape(note)}</p>` : ""}
        `;
    }

    /**
     * Arbeitstage je Arbeitsmodell, eine Zeile je Typ mit den Daten des Models (Tage, vor Ort, zuhause).
     * @param {object} application Application-Model.
     * @returns {string} HTML, ohne Angaben ein Strich.
     */
    workDays(application) {
        const days = application.job?.workModel?.workDays ?? [];
        if (!days.length) return "<p>—</p>";

        return days.map(day => `<p>${HtmlUtils.escape(day.label)}</p>`).join("");
    }

    /**
     * Hinweise zum Arbeitsmodell (Originalwortlaut), je Hinweis eine Zeile.
     * @param {object} application Application-Model.
     * @returns {string} HTML oder "".
     */
    workNotes(application) {
        const notes = application.job?.workModel?.notes ?? [];

        return notes
            .map(note => `<p class="muted">${HtmlUtils.escape(note)}</p>`)
            .join("");
    }

    /** Vergütungs-Benefits der Anzeige (BenefitConstants, Rubrik "Vergütung"): 13. Gehalt, Bonus, Sonderzahlung ... */
    wageExtras(application) {
        const rubric = BenefitConstants.BENEFIT_TAGS.find(entry => entry.label === "Vergütung")?.tags ?? [];
        const tags = application.benefits?.tags ?? [];
        return rubric.filter(tag => tags.includes(tag));
    }

    /** Gehalt mit den Zusatzleistungen darunter ("13. Gehalt", "Bonus") - auch ohne genannten Betrag. */
    wageWithExtras(application) {
        const wage = this.wageRangeText(application.job?.wage?.yearly, application.job?.wage);
        const extras = this.wageExtras(application).filter(tag => !["Urlaubsgeld", "Weihnachtsgeld"].includes(tag));
        if (!extras.length) return `<p>${wage}</p>`;
        if (wage === "—") return `<p>${HtmlUtils.escape(extras.join(", "))}</p><p class="muted">Betrag nicht genannt</p>`;
        return `<p>${wage}</p><p class="muted">zusätzlich: ${HtmlUtils.escape(extras.join(", "))}</p>`;
    }

    /** Urlaubs-/Weihnachtsgeld ohne Betrag, aber in der Anzeige genannt. */
    extraMentioned(application, tag) {
        return this.wageExtras(application).includes(tag) ? "ja (Betrag nicht genannt)" : "—";
    }

    // Adresse der Arbeitsstelle - fehlen Angaben, wird die Firmenadresse verwendet.
    wageRangeText(range, wage) {
        if (!range) return "—";
        const currency = wage?.currency || "";
        const min = FormatUtils.formatCurrency(range.min) || range.min;
        if (range.min === range.max) return HtmlUtils.escape(`${min} ${currency}`.trim());
        const max = FormatUtils.formatCurrency(range.max) || range.max;
        return HtmlUtils.escape(`${min} - ${max} ${currency}`.trim());
    }

    workLocationText(application) {
        const own = application.job?.workLocation;
        const ownData = own?.data;
        const hasOwnAddress = ownData?.street || ownData?.city;

        const address = hasOwnAddress
            ? own
            : application.company?.address;

        if (!address) return "";

        return address.text();
    }
}