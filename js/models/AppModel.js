import { CompanyModel } from './CompanyModel.js';
import { ContactModel } from './ContactModel.js';
import { BenefitsModel } from './BenefitsModel.js';
import { ApplicationModel } from './ApplicationModel.js';
import { ReferenceModel } from './ReferenceModel.js';
import { JobModel } from './JobModel.js';
import { QualificationModel } from './QualificationModel.js';
import { ImportedTextModel } from './ImportedTextModel.js';

export class AppModel {
    constructor() {
        this.id = 0;
        this.createDate = new Date().toISOString();
        this.status = "";
        this.updatedAt = "";
        // Papierkorb: Zeitpunkt des Löschens (leer = aktiv); nach AppCache.TRASH_DAYS endgültig gelöscht
        this.trashedAt = "";
        // KI-Ergänzung beim Import: Kennung für "je Bewerbung nur einmal" (auch vor dem ersten Speichern) und Zeitpunkt
        this.aiFillKey = "";
        this.aiFilledAt = "";
        this.job = new JobModel();
        this.company = new CompanyModel();

        // Jetzt als leere Listen (Arrays) initialisiert
        this.contacts = [];
        this.qualifications = new QualificationModel();
        this.benefits = new BenefitsModel();
        this.application = new ApplicationModel();
        this.references = [];

        this.actionHistory = [];
        this.importedRawData = [];
    }

    get data() {
        return {
            id: this.id,
            createDate: this.createDate,
            status: this.status,
            updatedAt: this.updatedAt,
            trashedAt: this.trashedAt,
            aiFillKey: this.aiFillKey,
            aiFilledAt: this.aiFilledAt,
            job: this.job.data,
            company: this.company.data,
            contacts: this.contacts.map(contact => contact.data),
            qualifications: this.qualifications.data,
            benefits: this.benefits.data,
            application: this.application.data,
            references: this.references.map(reference => reference.data),
            actionHistory: this.actionHistory,
            importedRawData: this.importedRawData.map(entry => entry.data)
        };
    }

    set data(raw) {
        if (!raw) return;

        this.id = raw.id ?? this.id;
        this.createDate = raw.createDate ?? this.createDate;
        this.status = raw.status ?? this.status;
        this.updatedAt = raw.updatedAt ?? this.updatedAt;
        this.trashedAt = raw.trashedAt ?? this.trashedAt;
        this.aiFillKey = raw.aiFillKey ?? this.aiFillKey;
        this.aiFilledAt = raw.aiFilledAt ?? this.aiFilledAt;
        this.actionHistory = raw.actionHistory ?? this.actionHistory;

        if (raw.job) {
            this.job.data = raw.job;
        }

        if (raw.company) {
            this.company.data = raw.company;
        }

        if (raw.qualifications) {
            this.qualifications.data = raw.qualifications;
        }

        if (raw.benefits) {
            this.benefits.data = raw.benefits;
        }

        if (raw.application) {
            this.application.data = raw.application;
        }

        // DIE ARRAYS IM SETTER ANPASSEN:
        if (raw.contacts && Array.isArray(raw.contacts)) {
            // Wir leeren das aktuelle Array, um Duplikate beim erneuten Laden zu verhindern
            this.contacts = [];

            // Jeden rohen Kontakteintrag in ein echtes Modell umwandeln
            for (const rawContact of raw.contacts) {
                const contactInstance = new ContactModel();
                contactInstance.data = rawContact; // Nutzt den Setter von ContactModel
                this.contacts.push(contactInstance); // Ab in die Liste!
            };
        }

        if (raw.references && Array.isArray(raw.references)) {
            this.references = [];

            for (const rawReference of raw.references) {
                const referenceInstance = new ReferenceModel();
                referenceInstance.data = rawReference;
                this.references.push(referenceInstance);
            }
        }

        if (raw.importedRawData && Array.isArray(raw.importedRawData)) {
            this.importedRawData = raw.importedRawData.map(rawEntry => {
                const entry = new ImportedTextModel();
                // Abwärtskompatibel: alte Testdaten waren reine Strings.
                entry.data = typeof rawEntry === "string"
                    ? { content: rawEntry }
                    : rawEntry;
                return entry;
            });
        }
    }

	static fromData(raw) {
        const model = new AppModel();
        model.id = raw.id;
        model.company = raw.company;
        model.createDate = raw.createDate;
        // ... hier alle Felder zuweisen
        return model;
    }
	
    /**
     * Liefert den Primaerkontakt der Bewerbung. Anzeige, Listen-Markierung und
     * Aendern-Popup verwenden diesen Kontakt, damit alle denselben Ursprung haben.
     * @returns {ContactModel|null} Primaerkontakt oder null.
     */
    get primaryContact() {
        return this.contacts.find(contact => contact.id === this.job?.contactId)
            ?? this.contacts[0]
            ?? null;
    }

    /**
     * Setzt den Primaerkontakt (job.contactId).
     * @param {ContactModel|null} contact Kontakt oder null.
     */
    setPrimaryContact(contact) {
        this.job.contactId = contact?.id ?? "";
    }

    /**
     * Prueft, ob der gesetzte Primaerkontakt noch existiert, und setzt ihn
     * andernfalls auf den ersten Eintrag der Liste.
     */
    releasePrimaryContact() {
        const exists = this.contacts.some(contact => contact.id === this.job?.contactId);
        if (!exists) this.setPrimaryContact(this.contacts[0] ?? null);
    }

	// HILFSMETHODE: Erstellt und pusht einen neuen Kontakt direkt als Modell
	addContact(contactOrName, email = "", phone = "") {
        if (contactOrName instanceof ContactModel) {
            this.contacts.push(contactOrName);
            return contactOrName;
        }

        const newContact = new ContactModel();
        newContact.name.data =
            typeof contactOrName === "string"
                ? { lastname: contactOrName }
                : contactOrName;
        newContact.email = email;
        newContact.phone = phone;
        
        this.contacts.push(newContact);
        return newContact;
    }

    addContact(contact) {	
		this.contacts.push(contact)
	
	}	
}