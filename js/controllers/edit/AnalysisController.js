import { ContactModel } from "../../models/ContactModel.js";
import { ImportConstants } from "../../constants/ImportConstants.js";
import { LocationConstants } from "../../constants/LocationConstants.js";
import { TextMerge } from "../../utils/TextMerge.js";

/**
 * Zentrale Schreibstelle der Textanalyse: Das Ergebnis des Parsers wird
 * vollstaendig in die Models uebernommen. Die Editor-Reiter lesen danach nur noch
 * aus den Models und schreiben ausschliesslich beim expliziten Speichern.
 */
export class AnalysisController {

    /**
     * Uebernimmt ein Analyseergebnis in das Application-Model.
     * @param {object} application Ziel-Model (AppModel).
     * @param {object} result Ergebnis der Textanalyse.
     */
    apply(application, result) {
        if (!application || !result) return;

        this.applyCompany(application, result.company);
        this.applyJob(application, result.job);
        this.applyQualifications(application, result.qualifications);
        this.applyBenefits(application, result.benefits);
        this.applyContacts(application, result.contacts);
    }

    /**
     * Ergänzt das Model um das Ergebnis einer Seite der Firmen-Website (Firmenseite, Kontakt, Karriere,
     * Impressum). Anders als apply() überschreibt es nichts: Leere Felder werden gefüllt, Listen und
     * Texte nur um Neues ergänzt (ohne doppelte Information). Angaben zur Stelle (Aufgaben,
     * Anforderungen, Gehalt, Arbeitsmodell) bleiben unberührt, weil auf Karriereseiten meist andere
     * Stellen stehen.
     * @param {object} application Ziel-Model (AppModel).
     * @param {object} result Ergebnis der Textanalyse der Seite.
     */
    supplement(application, result, { kind = "website", record = null } = {}) {
        if (!application || !result) return record;

        this.supplementCompany(application, result.company, record);
        this.supplementBenefits(application, result.benefits);
        const added = this.supplementContacts(application, result.contacts);

        // Arbeitsort und Ersatzkontakt folgen den (ergänzten) Firmendaten.
        this.applyWorkLocation(application, {});
        this.ensureCompanyContact(application);
        // Ansprechpartner der Karriereseite wird der aktive Kontakt, wenn bisher nur der allgemeine Firmenkontakt da
        // ist (Reihenfolge: Anzeige > Karriereseite > übrige Website); der allgemeine Kontakt bleibt in der Liste.
        if (kind === "career") this.preferCareerContact(application, added);
        return record;
    }

    /**
     * @param {object} application Ziel-Model.
     * @param {object[]} added Neu hinzugefügte Kontakte (ContactModel).
     */
    preferCareerContact(application, added) {
        const person = (added ?? []).find(contact => !this.isCompanyContact(contact, application.company));
        const first = application.contacts[0];
        if (!person || (first && !this.isCompanyContact(first, application.company))) return;
        application.contacts = [person, ...application.contacts.filter(contact => contact !== person)];
        this.setPrimaryContact(application);
    }

    /**
     * Füllt leere Firmenfelder und ergänzt Beschreibung, Schwerpunkte und Standorte um Neues.
     * @param {object} application Ziel-Model.
     * @param {object} [company] Analysierte Firmendaten.
     */
    supplementCompany(application, company, record = null) {
        if (!company) return;

        const target = application.company;

        for (const key of ["email", "phone", "website", "legalForm", "ownership", "industry", "size", "founded"]) {
            if (!target[key] && company[key]) {
                target[key] = company[key];
                // Gemerkt, damit eine spätere Auswertung in anderer Reihenfolge (Impressum zuerst) neu füllen kann
                if (record) record.company[key] = company[key];
            }
        }

        // Ein Firmenname von einer Website ist nur mit Rechtsform verlässlich (sonst oft ein Ansprechpartner).
        if (!target.name && company.name && company.legalForm) target.name = company.name;

        // Ohne das Menü der Website ("Wegbeschreibung", "Leistungen", "Karriere" ...)
        const menu = ImportConstants.menuLines(company.description);
        target.description = TextMerge.supplementText(target.description, company.description, ImportConstants.MAX_SUPPLEMENT_SENTENCES, sentence => !menu.has(sentence));
        target.specialties = TextMerge.union(target.specialties, company.specialties);

        if (company.branches?.locations?.length || company.branches?.count) {
            target.branches.data = {
                locations: TextMerge.union(target.branches.locations, company.branches.locations),
                count: target.branches.count || company.branches.count || 0
            };
        }

        this.supplementAddress(target, company, record);
    }

    /**
     * Füllt nur leere Teile der Firmenadresse (Strasse, Ort, Postfach).
     * @param {object} target Company-Model.
     * @param {object} company Analysierte Firmendaten.
     */
    supplementAddress(target, company, record = null) {
        const current = target.address.data;
        const found = {
            street: company.street?.name,
            houseNumber: company.street?.houseNumber,
            zip: company.location?.zip,
            city: company.location?.city,
            country: company.location?.country,
            postBox: company.postbox
        };

        const next = { ...current };
        for (const [key, value] of Object.entries(found)) {
            if (!current[key] && value) {
                next[key] = value;
                if (record) record.address[key] = value;
            }
        }

        if (JSON.stringify(next) === JSON.stringify(current)) return;
        target.address.data = this.completeCountry(next);
    }

    /**
     * Ergänzt die Benefits (Firma) um Neues; Zeilen ohne erkannten Benefit (z. B. Stellentitel) bleiben draußen.
     * @param {object} application Ziel-Model.
     * @param {{tags?: string[], content?: string[]}} [benefits] Analysierte Benefits.
     */
    supplementBenefits(application, benefits) {
        if (!benefits) return;

        // Karriereseiten führen den Benefit-Abschnitt oft in Stellenlisten weiter: nur Zeilen mit erkanntem Benefit.
        const tags = benefits.tags ?? [];
        const content = (benefits.content ?? []).filter(line =>
            tags.some(tag => TextMerge.normalize(line).includes(TextMerge.normalize(tag)))
        );

        const target = application.benefits;
        target.data = {
            tags: TextMerge.union(target.tags, tags),
            content: TextMerge.union(target.content, content)
        };
    }

    /**
     * Fügt neue Ansprechpartner hinzu (nicht, wenn Name oder E-Mail schon vorkommen); der
     * Primärkontakt bleibt unverändert.
     * @param {object} application Ziel-Model.
     * @param {Array} [contacts] Analysierte Ansprechpartner.
     */
    supplementContacts(application, contacts) {
        const fresh = (contacts ?? [])
            .filter(raw => !this.hasContact(application, raw) && !this.hasContactEmail(application, raw))
            .slice(0, ImportConstants.MAX_SUPPLEMENT_CONTACTS);

        const before = new Set(application.contacts);
        fresh.forEach(raw => this.addContact(application, raw));
        return application.contacts.filter(contact => !before.has(contact));
    }

    /**
     * Ergänzte Firmenfelder einer früheren Auswertung zurücknehmen (nur, wenn sie seitdem niemand geändert hat).
     * @param {object} application Ziel-Model.
     * @param {{company: object, address: object}|null} record Gemerkte Werte (supplement).
     */
    undoSupplement(application, record) {
        if (!record) return;
        const target = application.company;
        for (const [key, value] of Object.entries(record.company ?? {})) {
            if (target[key] === value) target[key] = "";
        }
        const address = { ...target.address.data };
        let changed = false;
        for (const [key, value] of Object.entries(record.address ?? {})) {
            if (address[key] === value) {
                address[key] = "";
                changed = true;
            }
        }
        if (changed) target.address.data = address;
    }

    /**
     * @param {object} application Ziel-Model.
     * @param {{email?: string}} raw Analyseergebnis eines Kontakts.
     * @returns {boolean} true, wenn ein Kontakt mit dieser E-Mail-Adresse vorliegt.
     */
    hasContactEmail(application, raw) {
        const email = String(raw.email ?? "").trim().toLowerCase();
        if (!email) return false;

        return application.contacts.some(contact => String(contact.email ?? "").trim().toLowerCase() === email);
    }

    /**
     * Uebernimmt die analysierten Firmendaten in das Company-Model.
     * @param {object} application Ziel-Model.
     * @param {object} company Analysierte Firmendaten.
     */
    applyCompany(application, company) {
        if (!company) return;

        const target = application.company;

        target.name = company.name || target.name;
        target.email = company.email || target.email;
        target.phone = company.phone || target.phone;
        target.website = company.website || target.website;
        target.legalForm = company.legalForm || target.legalForm;
        target.ownership = company.ownership || target.ownership;
        target.industry = company.industry || target.industry;
        target.size = company.size || target.size;
        target.founded = company.founded || target.founded;
        target.verifiedAt = company.verifiedAt || target.verifiedAt;
        target.description = company.description || target.description;

        if (company.specialties?.length) target.specialties = company.specialties;
        this.applyBranches(target, company.branches);

        this.applyAddress(target, company);
    }

    /**
     * Uebernimmt Standortliste und -anzahl (leere Analyse ueberschreibt nichts).
     * @param {object} target Company-Model.
     * @param {{locations: string[], count: number}} [branches] Analysierte Standorte.
     */
    applyBranches(target, branches) {
        if (!branches?.locations?.length && !branches?.count) return;

        target.branches.data = {
            locations: branches.locations?.length ? branches.locations : target.branches.locations,
            count: branches.count || target.branches.count
        };
    }

    /**
     * Uebernimmt Strasse, Ort und Postfach der analysierten Adresse.
     * @param {object} target Company-Model.
     * @param {object} company Analysierte Firmendaten.
     */
    applyAddress(target, company) {
        const current = target.address.data;
        const next = {
            street: company.street?.name,
            houseNumber: company.street?.houseNumber,
            zip: company.location?.zip,
            city: company.location?.city,
            country: company.location?.country,
            postBox: company.postbox
        };

        if (!Object.values(next).some(Boolean)) return;

        target.address.data = {
            street: next.street ?? current.street,
            houseNumber: next.houseNumber ?? current.houseNumber,
            zipCountry: current.zipCountry,
            zip: next.zip ?? current.zip,
            city: next.city ?? current.city,
            country: next.country ?? current.country,
            postBox: next.postBox ?? current.postBox
        };
        target.address.data = this.completeCountry(target.address.data);
    }

    /**
     * Ergänzt fehlendes Länderkürzel und Land einer Adresse (nur wenn die Adresse etwas enthält):
     * aus dem jeweils anderen Wert, sonst nach den Browsereinstellungen, sonst D / Deutschland.
     * @param {object} data Adressdaten (flach, siehe AddressModel.data).
     * @returns {object} Adressdaten mit Länderkürzel und Land.
     */
    completeCountry(data) {
        if (!data.street && !data.zip && !data.city) return data;

        const known = LocationConstants.COUNTRY_NAMES;
        let zipCountry = data.zipCountry;
        let country = data.country;

        if (!zipCountry) {
            zipCountry = LocationConstants.codeForCountry(country)
                || (country ? "" : LocationConstants.defaultCountryCode());
        }
        if (!country) country = known[zipCountry.toUpperCase()] ?? "";

        return { ...data, zipCountry, country };
    }

    /**
     * Uebernimmt Gehalt und Aufgaben der analysierten Stelle.
     * @param {object} application Ziel-Model.
     * @param {object} job Analysierte Stellendaten.
     */
    applyJob(application, job) {
        if (!job) return;

        if (job.title) application.job.title = job.title;
        if (job.referenceNumber) application.job.referenceNumber = job.referenceNumber;
        this.applyWorkModel(application.job.workModel, job.workModel);
        if (job.tags?.length) application.job.tags = job.tags;
        if (job.field) application.job.field = job.field;
        if (job.tasks?.length) application.job.tasks = job.tasks;
        if (job.intro?.length) application.job.intro = job.intro;
        if (job.other?.length) application.job.other = job.other;
        if (job.wage) application.job.wage.data = job.wage;

        this.applyWorkLocation(application, job);
    }

    /**
     * Übernimmt das erkannte Arbeitsmodell. Nur gefundene Teile überschreiben das Model;
     * leere Ergebnisse lassen bereits erfasste Werte unverändert.
     * @param {WorkModel} target Ziel-Model (application.job.workModel).
     * @param {{type?: string[], workTime?: string[], workDays?: object[], notes?: string[]}} [found]
     *        Analysierte Daten passend zu WorkModel.data.
     */
    applyWorkModel(target, found) {
        if (!found) return;

        const next = target.data;
        if (found.type?.length) next.type = found.type;
        if (found.workTime?.length) next.workTime = found.workTime;
        if (found.workDays?.length) next.workDays = found.workDays;
        if (found.notes?.length) next.notes = found.notes;

        target.data = next;
    }

    /**
     * Übernimmt die Adresse des Arbeitsplatzes. Findet die Analyse keine Adresse,
     * wird nach dem Parsen die Firmenadresse übernommen.
     * @param {object} application Ziel-Model.
     * @param {{workLocation?: object}} job Analysierte Stellendaten.
     */
    applyWorkLocation(application, job) {
        const target = application.job.workLocation;
        target.data = { ...target.data, ...(job.workLocation ?? {}) };

        const own = target.data;
        const company = application.company.address.data;

        if (!own.street && !own.zip && !own.city && !own.country) target.data = company;
        target.data = this.completeCountry(target.data);
    }

    /**
     * Uebernimmt die analysierten Qualifikationen.
     * @param {object} application Ziel-Model.
     * @param {object} qualifications Analysierte Qualifikationen.
     */
    applyQualifications(application, qualifications) {
        if (!qualifications) return;
        application.qualifications.data = qualifications;
    }

    /**
     * Uebernimmt die analysierten Benefits.
     * @param {object} application Ziel-Model.
     * @param {object} benefits Analysierte Benefits.
     */
    applyBenefits(application, benefits) {
        if (!benefits) return;
        application.benefits.data = benefits;
    }

    /**
     * Uebernimmt die Ansprechpartner. Ohne Treffer wird ein Ersatzkontakt aus
     * den Firmendaten angelegt (Sprint aus AI/workflow/WORKFLOW.md). Der erste
     * Kontakt wird als Primaerkontakt in job.contactId hinterlegt, damit
     * Anzeige und Aendern-Popup denselben Kontakt verwenden.
     * @param {object} application Ziel-Model.
     * @param {Array} contacts Analysierte Ansprechpartner.
     */
    applyContacts(application, contacts) {
        if (contacts?.length) {
            contacts.forEach(raw => this.addContact(application, raw));
            this.setPrimaryContact(application);
            return;
        }

        this.ensureCompanyContact(application);
    }

    /**
     * Stellt sicher, dass fuer die Firma ein Ansprechpartner im Model existiert.
     * Wird nach der Analyse und beim Speichern aufgerufen.
     * @param {object} application Ziel-Model.
     */
    ensureCompanyContact(application) {
        if (application.contacts.length) {
            this.refreshCompanyContact(application);
            this.setPrimaryContact(application);
            return;
        }

        const contact = this.createCompanyContact(application);
        if (!contact) return;

        application.contacts.push(contact);
        this.setPrimaryContact(application);
    }

    /**
     * Aktualisiert einen Ersatzkontakt (Name = Firmenname, keine Anrede) mit den
     * aktuellen Firmendaten. Damit weicht die Anzeige nicht von den Firmendaten ab.
     * @param {object} application Ziel-Model.
     */
    refreshCompanyContact(application) {
        const company = application.company;

        application.contacts
            .filter(contact => this.isCompanyContact(contact, company))
            .forEach(contact => {
                contact.name.lastname = company.name;
                contact.email = company.email;
                contact.phone = company.phone;
                // Die Stellenbezeichnung ist keine Position der Firma: früher automatisch eingetragenen Wert entfernen.
                if (contact.role && contact.role === application.job?.title) contact.role = "";
            });
    }

    /**
     * Prüft, ob ein Kontakt aus den Firmendaten erzeugt wurde.
     * @param {object} contact Kontakt aus application.contacts.
     * @param {object} company Company-Model.
     * @returns {boolean} true, wenn der Kontakt ein Ersatzkontakt ist.
     */
    isCompanyContact(contact, company) {
        return !contact.name?.salutation
            && contact.name?.firstname === ""
            && contact.name?.lastname === company.name;
    }

    /**
     * Legt einen Ersatzkontakt aus den Firmendaten an. Der Kontakt erhaelt seine
     * eigene ID ueber ContactModel und liegt danach in application.contacts.
     * @param {object} application Ziel-Model.
     * @returns {object|null} Neuer Kontakt oder null, wenn keine Firmdaten vorliegen.
     */
    createCompanyContact(application) {
        const company = application.company;
        if (!company.name && !company.email && !company.phone) return null;

        const contact = new ContactModel();
        contact.name.data = { lastname: company.name };
        contact.email = company.email;
        contact.phone = company.phone;

        return contact;
    }

    /**
     * Hinterlegt den ersten Kontakt als Primaerkontakt (job.contactId).
     * @param {object} application Ziel-Model.
     */
    setPrimaryContact(application) {
        application.setPrimaryContact(application.contacts[0] ?? null);
    }

    /**
     * Liefert den Kontakt, den Anzeige und Aendern-Popup verwenden.
     * @param {object} application Ziel-Model.
     * @returns {object|null} Primaerkontakt oder der erste Kontakt der Liste.
     */
    primaryContact(application) {
        return application.primaryContact;
    }

    /**
     * Haelt den Primaerkontakt aktuell, wenn die Liste veraendert wurde.
     * @param {object} application Ziel-Model.
     */
    releasePrimaryContact(application) {
        application.releasePrimaryContact();
    }

    /**
     * Fuegt einen Ansprechpartner hinzu, sofern er noch nicht existiert.
     * @param {object} application Ziel-Model.
     * @param {{name?: object}} raw Analyseergebnis eines Kontakts.
     */
    addContact(application, raw) {
        const existing = this.findContact(application, raw);
        if (existing) {
            this.fillContact(existing, raw);
            return;
        }

        const contact = new ContactModel();
        contact.name.data = raw.name;
        contact.role = raw.role ?? "";
        contact.email = raw.email ?? "";
        contact.phone = raw.phone ?? "";
        contact.addressForm = raw.addressForm === "du" ? "du" : "";

        application.contacts.push(contact);
    }

    /**
     * Ergänzt einen vorhandenen Ansprechpartner um fehlende Angaben (Anrede, Titel, Position, E-Mail,
     * Telefon). Gefüllte Felder bleiben unverändert.
     * @param {object} contact Vorhandener Ansprechpartner (ContactModel).
     * @param {{name?: object, role?: string, email?: string, phone?: string}} raw Analyseergebnis.
     */
    fillContact(contact, raw) {
        for (const key of ["salutation", "title"]) {
            if (!contact.name[key] && raw.name?.[key]) contact.name[key] = raw.name[key];
        }

        for (const key of ["role", "email", "phone"]) {
            if (!contact[key] && raw[key]) contact[key] = raw[key];
        }
        if (!contact.addressForm && raw.addressForm === "du") contact.addressForm = "du";
    }

    /**
     * Liefert den gleichnamigen Ansprechpartner, falls er schon vorliegt.
     * @param {object} application Ziel-Model.
     * @param {{name?: object}} raw Analyseergebnis eines Kontakts.
     * @returns {object|undefined} Vorhandener Ansprechpartner.
     */
    findContact(application, raw) {
        const full = `${raw.name?.firstname} ${raw.name?.lastname}`.trim().toLowerCase();
        if (!full) return undefined;

        return application.contacts.find(contact =>
            `${contact.name?.firstname} ${contact.name?.lastname}`.trim().toLowerCase() === full
        );
    }

    /**
     * Prueft, ob ein gleichnamiger Ansprechpartner bereits vorliegt.
     * @param {object} application Ziel-Model.
     * @param {{name?: object}} raw Analyseergebnis eines Kontakts.
     * @returns {boolean} true, wenn der Kontakt bereits existiert.
     */
    hasContact(application, raw) {
        return Boolean(this.findContact(application, raw));
    }
}