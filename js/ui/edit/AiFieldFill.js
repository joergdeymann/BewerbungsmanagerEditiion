// js/ui/edit/AiFieldFill.js
import { AiFieldConstants } from "../../../shared/AiFieldConstants.js";
import { ContactModel } from "../../models/ContactModel.js";
import { PersonalDataFilter } from "../coverletter/PersonalDataFilter.js";

/**
 * "Fehlende Felder mit KI ergänzen" beim Import: welche Felder (shared/AiFieldConstants.js) in der Bewerbung leer
 * sind, welcher Text an die KI geht und wohin die Antwort gehört. Reine Funktionen auf dem Model (auch in Node).
 */
export class AiFieldFill {
    static MAX_TEXT = 40000;

    /** Ansprechperson mit Namen (nicht der Firmenkontakt). */
    static person(application) {
        return (application.contacts ?? []).find(contact => String(contact.name?.lastname ?? "").trim()) ?? null;
    }

    /** Zugriff je Feld: [lesen, schreiben]. */
    static ACCESS = {
        companyName: [app => app.company.name, (app, value) => { app.company.name = value; }],
        companyIndustry: [app => app.company.industry, (app, value) => { app.company.industry = value; }],
        companyWebsite: [app => app.company.website, (app, value) => { app.company.website = value; }],
        careerUrl: [app => app.company.careerUrl, (app, value) => { app.company.careerUrl = value; }],
        companyEmail: [app => app.company.email, (app, value) => { app.company.email = value; app.company.emailFromImprint = false; }],
        companyPhone: [app => app.company.phone, (app, value) => { app.company.phone = value; }],
        companyStreet: [app => app.company.address?.data?.street, (app, value) => AiFieldFill.address(app.company.address, { street: value })],
        companyHouseNumber: [app => app.company.address?.data?.houseNumber, (app, value) => AiFieldFill.address(app.company.address, { houseNumber: value })],
        companyZip: [app => app.company.address?.data?.zip, (app, value) => AiFieldFill.address(app.company.address, { zip: value })],
        companyCity: [app => app.company.address?.data?.city, (app, value) => AiFieldFill.address(app.company.address, { city: value })],
        companyDescription: [app => app.company.description, (app, value) => { app.company.description = value; }],
        jobTitle: [app => app.job.title, (app, value) => { app.job.title = value; }],
        workCity: [app => app.job.workLocation?.data?.city, (app, value) => AiFieldFill.address(app.job.workLocation, { city: value })],
        workZip: [app => app.job.workLocation?.data?.zip, (app, value) => AiFieldFill.address(app.job.workLocation, { zip: value })],
        contactName: [app => (AiFieldFill.person(app) ? "vorhanden" : ""), (app, value) => { AiFieldFill.contact(app).name.data = AiFieldFill.splitName(value); }],
        contactRole: [app => AiFieldFill.person(app)?.role, (app, value) => { AiFieldFill.contact(app).role = value; }],
        contactEmail: [app => AiFieldFill.person(app)?.email, (app, value) => { AiFieldFill.contact(app).email = value; }],
        contactPhone: [app => AiFieldFill.person(app)?.phone, (app, value) => { AiFieldFill.contact(app).phone = value; }]
    };

    static address(model, change) {
        if (model) model.data = { ...model.data, ...change };
    }

    static splitName(value) {
        const parts = String(value).replace(/^(?:frau|herr|herrn)\s+/i, "").trim().split(/\s+/);
        const lastname = parts.pop() ?? "";
        return { salutation: "", title: "", firstname: parts.join(" "), lastname };
    }

    /** Ansprechperson, die die KI füllt (vorhandene oder neue). */
    static contact(application) {
        let contact = AiFieldFill.person(application) ?? application.contacts.find(entry => entry.aiFilled);
        if (!contact) {
            contact = new ContactModel();
            contact.aiFilled = true;
            application.contacts.push(contact);
            if (!application.job.contactId) application.job.contactId = contact.id;
        }
        return contact;
    }

    /** Leere Felder (die die KI füllen darf). */
    static missing(application) {
        return AiFieldConstants.FIELDS
            .map(field => field.key)
            .filter(key => !String(AiFieldFill.ACCESS[key]?.[0](application) ?? "").trim());
    }

    /**
     * Text für die KI: übernommene Texte (Anzeige, Firmenseiten), ohne eigene Angaben des Benutzers
     * (Name, Anschrift, Telefon, E-Mail aus "Meine Angaben").
     */
    static text(application, profile = {}) {
        const texts = (application.importedRawData ?? [])
            .map(entry => `${entry.url ? `[Seite: ${entry.url}]\n` : ""}${entry.content ?? ""}`)
            .filter(text => text.trim());
        let value = texts.join("\n\n").slice(0, AiFieldFill.MAX_TEXT);
        const own = [
            [profile.firstname, profile.lastname].filter(Boolean).join(" "),
            [profile.lastname, profile.firstname].filter(Boolean).join(", "),
            profile.email,
            profile.phone,
            profile.street
        ];
        value = PersonalDataFilter.removeExact(value, own, "");
        return value;
    }

    /**
     * Antwort übernehmen - nur in leere Felder.
     * @returns {string[]} Bezeichnungen der ergänzten Felder.
     */
    static apply(application, values) {
        const filled = [];
        for (const [key, value] of Object.entries(values ?? {})) {
            const access = AiFieldFill.ACCESS[key];
            if (!access || String(access[0](application) ?? "").trim()) continue;
            access[1](application, value);
            filled.push(AiFieldConstants.byKey(key)?.label ?? key);
        }
        return filled;
    }
}
