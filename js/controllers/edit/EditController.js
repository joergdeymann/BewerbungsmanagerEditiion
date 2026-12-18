import { Toast } from "../../views/windows/Toast.js";
import { AnalysisController } from "./AnalysisController.js";

export class EditController {

    constructor(repository) {
        this.repository = repository;
        this.analysisController = new AnalysisController();
    }

    async save(application, tabs) {
        tabs.forEach(tab => tab.save(application));
        this.analysisController.ensureCompanyContact(application);

        // Neue Bewerbung mit gleicher Firma und Stelle wie eine vorhandene: die vorhandene aktualisieren
        const existing = !application.id ? this.repository.findSame?.(application) : null;
        if (existing) {
            EditController.mergeInto(application, existing);
            Toast.show(existing.trashedAt ? "Bewerbung aus dem Papierkorb geholt und aktualisiert." : "Vorhandene Bewerbung mit gleicher Firma und Stelle aktualisiert.", "info");
            application.trashedAt = "";
        }

        await this.repository.save(application);
        location.hash = "#/detail/" + encodeURIComponent(application.id);
    }

    /**
     * Neue Fassung übernimmt die Angaben der Anzeige (Firma, Stelle, Anforderungen, Benefits); der Bewerbungsstand
     * der vorhandenen bleibt: Kennung, Anlagedatum, Status, Verlauf, Dokumente, Anschreiben. Ansprechpartner,
     * Quellen und übernommene Texte werden zusammengeführt (ohne doppelte).
     * @param {object} application Neue Bewerbung (wird angepasst und dann gespeichert).
     * @param {object} existing Vorhandene Bewerbung.
     */
    static mergeInto(application, existing) {
        application.id = existing.id;
        application.createDate = existing.createDate;
        application.application = existing.application;
        application.actionHistory = existing.actionHistory ?? [];
        // Schon mit KI ergänzt? Dann gilt das auch für die zusammengeführte Bewerbung
        if (existing.aiFilledAt) {
            application.aiFillKey = existing.aiFillKey;
            application.aiFilledAt = existing.aiFilledAt;
        }
        const contactKey = contact => String(contact.email || contact.name?.full || `${contact.name?.firstname ?? ""} ${contact.name?.lastname ?? ""}`).trim().toLowerCase();
        const known = new Set(application.contacts.map(contactKey));
        application.contacts = [...application.contacts, ...(existing.contacts ?? []).filter(contact => !known.has(contactKey(contact)))];
        const referenceKey = reference => String(reference.url ?? reference.link ?? JSON.stringify(reference.data ?? reference)).toLowerCase();
        const references = new Set(application.references.map(referenceKey));
        application.references = [...(existing.references ?? []).filter(reference => !references.has(referenceKey(reference))), ...application.references];
        const texts = new Set(application.importedRawData.map(entry => entry.content));
        application.importedRawData = [...(existing.importedRawData ?? []).filter(entry => !texts.has(entry.content)), ...application.importedRawData];
    }

    cancel(application) {
        location.hash = application.id
            ? "#/detail/" + encodeURIComponent(application.id)
            : "#/";
    }
}