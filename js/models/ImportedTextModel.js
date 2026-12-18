import { CapturedContentModel } from "./CapturedContentModel.js";

/**
 * Roher, importierter Textblock. Zusatzfeld gegenüber CapturedContentModel:
 * supplement = true bei Seiten der Firmen-Website (Firmenseite, Kontakt, Karriere, Impressum).
 * Sie werden getrennt von der Anzeige ausgewertet und füllen nur leere Felder oder ergänzen
 * Neues (AnalysisController.supplement), statt Werte der Anzeige zu überschreiben.
 * facts = sichere Angaben aus den Stellendaten der Seite ({company, street, houseNumber, zip, city, country}) oder
 * null; sie zählen im Punktesystem der Analyse am meisten (js/analysis/scoring/CompanyScorer.js).
 */
export class ImportedTextModel extends CapturedContentModel {

    constructor() {
        super();
        this.supplement = false;
        this.facts = null;
    }

    get data() {
        return { ...super.data, supplement: this.supplement, facts: this.facts };
    }

    set data(raw) {
        super.data = raw;
        if (!raw) return;
        this.supplement = raw.supplement ?? this.supplement;
        this.facts = raw.facts && typeof raw.facts === "object" ? raw.facts : null;
    }
}
