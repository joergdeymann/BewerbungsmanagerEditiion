import { BaseEditTab } from "./BaseEditTab.js";
import { JobEditTemplate } from "../../templates/edit/JobEditTemplate.js";
import { WorkDayModel } from "../../models/WorkDayModel.js";
import { AutoGrow } from "../../ui/AutoGrow.js";

export class JobEditTab extends BaseEditTab {

    render() {
        return new JobEditTemplate().render();
    }

    init(application) {
        const job = application.job;
        const wage = job?.wage;

        this.set("jobTitle", job?.title);
        this.set("salaryFrom", wage?.yearly?.min ?? "");
        this.set("salaryTo", wage?.yearly?.max ?? "");
        this.set("salaryCurrency", wage?.currency);
        this.set("salaryGross", this.grossValue(wage?.gross));
        this.set("vacationPay", wage?.holiday ?? "");
        this.set("holidayText", wage?.holidayText);
        this.set("christmasPay", wage?.christmas ?? "");
        this.set("referenceNumber", job?.referenceNumber);
        this.set("jobUrl", job?.url);
        this.set("jobTags", (job?.tags || []).join("\n"));
        this.set("tasks", (job?.tasks || []).join("\n"));
        this.set("jobIntro", (job?.intro || []).join("\n"));
        this.set("jobOther", (job?.other || []).join("\n"));
        this.set("salaryTariff", wage?.tariff ?? "");
        this.set("jobStreet", job?.workLocation?.street?.name);
        this.set("jobHouseNumber", job?.workLocation?.street?.houseNumber);
        this.set("jobZip", job?.workLocation?.city?.zip);
        this.set("jobCity", job?.workLocation?.city?.city);
        this.set("jobCountry", job?.workLocation?.city?.country);

        // Urlaubs-/Weihnachtsgeld in der Anzeige genannt, aber ohne Betrag: im leeren Feld sichtbar machen
        const tags = application.benefits?.tags ?? [];
        this.mentioned("vacationPay", tags.includes("Urlaubsgeld"));
        this.mentioned("christmasPay", tags.includes("Weihnachtsgeld"));

        this.initWorkModel(job?.workModel);
        // Jobvorstellung, Aufgaben, Sonstiges: Höhe nach Inhalt (höchstens 15 Zeilen)
        AutoGrow.fitAll(this.root);
    }

    /** Leeres Betragsfeld: "vorhanden (Betrag nicht genannt)", wenn die Anzeige die Leistung nennt. */
    mentioned(id, yes) {
        const field = this.root?.querySelector?.(`#${id}`);
        if (!field) return;
        field.placeholder = yes ? "vorhanden (Betrag nicht genannt)" : "";
        field.title = yes ? "Die Anzeige nennt die Leistung, aber keinen Betrag" : "";
        field.classList?.toggle("field-mentioned", yes);
    }

    /**
     * Füllt Art, Arbeitszeit, Arbeitstage und Hinweise aus dem WorkModel.
     * @param {WorkModel} [work] Arbeitsmodell der Stelle.
     */
    initWorkModel(work) {
        this.checkOptions(".work-type-option", work?.type);
        this.checkOptions(".work-time-option", work?.workTime);
        this.set("workNotes", (work?.notes || []).join("\n"));

        this.root.querySelectorAll(".work-day").forEach(row => {
            const type = row.dataset?.type ?? "";
            const day = (work?.workDays || []).find(entry => entry.type === type);
            const shown = day ?? WorkDayModel.forType(type);

            row.querySelector(".work-day__enabled").checked = Boolean(day);
            row.querySelector(".work-day__days").value = shown.days ?? "";
            row.querySelector(".work-day__on-site").value = shown.onSite ?? "";
            row.querySelector(".work-day__remote").value = shown.remote ?? "";
        });
    }

    /**
     * Setzt die Haken einer Checkbox-Liste.
     * @param {string} selector Selektor der Checkboxen.
     * @param {string[]} [selected] Ausgewählte Werte.
     */
    checkOptions(selector, selected = []) {
        this.root.querySelectorAll(selector).forEach(checkbox => {
            checkbox.checked = selected.includes(checkbox.value);
        });
    }

    /**
     * Gewählte Werte einer Checkbox-Liste.
     * @param {string} selector Selektor der Checkboxen.
     * @returns {string[]} Werte der gesetzten Checkboxen.
     */
    checkedOptions(selector) {
        return [...this.root.querySelectorAll(selector)]
            .filter(checkbox => checkbox.checked)
            .map(checkbox => checkbox.value);
    }

    /**
     * Liest die Arbeitstage: eine Zeile je Typ, nur angehakte Zeilen zählen.
     * Leere Zahlenfelder bleiben null (unbekannt).
     * @returns {object[]} Daten passend zu WorkDayModel.data.
     */
    readWorkDays() {
        const days = [];

        this.root.querySelectorAll(".work-day").forEach(row => {
            if (!row.querySelector(".work-day__enabled").checked) return;

            const day = new WorkDayModel(row.dataset?.type ?? "");
            day.days = this.numberOf(row, ".work-day__days") ?? day.days;
            day.onSite = this.numberOf(row, ".work-day__on-site");
            day.remote = this.numberOf(row, ".work-day__remote");
            days.push(day.data);
        });

        return days;
    }

    /**
     * @param {Element} row Zeile mit dem Eingabefeld.
     * @param {string} selector Selektor des Eingabefelds.
     * @returns {number|null} Zahl oder null bei leerem/ungültigem Feld.
     */
    numberOf(row, selector) {
        const value = String(row.querySelector(selector)?.value ?? "").trim();
        if (value === "") return null;

        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    /**
     * Wandelt die boolesche Angabe "brutto/netto" in den Feldwert um.
     * @param {boolean|null} gross true = brutto, false = netto.
     * @returns {string} "brutto", "netto" oder "".
     */
    grossValue(gross) {
        if (gross === true) return "brutto";
        if (gross === false) return "netto";

        return "";
    }

    /**
     * Wandelt den Feldwert "brutto/netto" in die boolesche Angabe um.
     * @param {string} value Feldwert.
     * @returns {boolean|null} true, false oder null ohne Angabe.
     */
    grossFromValue(value) {
        if (value === "brutto") return true;
        if (value === "netto") return false;

        return null;
    }

    /**
     * Liest eine Zahl aus einem Eingabefeld.
     * @param {string} id Feld-ID.
     * @returns {number|null} Zahl oder null bei leerem Feld.
     */
    number(id) {
        const value = this.get(id).trim();
        if (!value) return null;

        const parsed = Number(value.replace(",", "."));

        return Number.isNaN(parsed) ? null : parsed;
    }

    /**
     * Baut die Gehaltsspanne aus den beiden Gehaltsfeldern.
     * @returns {object|null} { min, max } oder null ohne Angabe.
     */
    salaryRange() {
        const min = this.number("salaryFrom");
        const max = this.number("salaryTo");
        if (min === null && max === null) return null;
        if (min === null || max === null) return { min: min ?? max, max: max ?? min };

        return { min, max };
    }

    save(application) {
        application.job.title = this.get("jobTitle");
        application.job.wage.yearly = this.salaryRange();
        application.job.wage.gross = this.grossFromValue(this.get("salaryGross"));
        application.job.wage.currency = this.get("salaryCurrency").trim();
        application.job.wage.holiday = this.number("vacationPay");
        application.job.wage.holidayText = this.get("holidayText").trim();
        application.job.wage.christmas = this.number("christmasPay");
        application.job.referenceNumber = this.get("referenceNumber");
        application.job.url = String(this.get("jobUrl") ?? "").trim();
        application.job.tags = this.list("jobTags");
        application.job.tasks = this.list("tasks");
        application.job.intro = this.list("jobIntro");
        application.job.other = this.list("jobOther");
        application.job.wage.tariff = String(this.get("salaryTariff") ?? "").trim();
        application.job.workModel.data = {
            type: this.checkedOptions(".work-type-option"),
            workTime: this.checkedOptions(".work-time-option"),
            workDays: this.readWorkDays(),
            notes: this.list("workNotes")
        };

        application.job.workLocation.street.name = this.get("jobStreet");
        application.job.workLocation.street.houseNumber = this.get("jobHouseNumber");
        application.job.workLocation.city.zip = this.get("jobZip");
        application.job.workLocation.city.city = this.get("jobCity");
        application.job.workLocation.city.country = this.get("jobCountry");
        // companyId/contactId bleiben unangetastet (reserviert für spätere Verknüpfung).
    }
}