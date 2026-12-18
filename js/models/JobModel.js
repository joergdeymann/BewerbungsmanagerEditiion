import { AddressModel } from "./AddressModel.js";
import { WageModel } from "./WageModel.js";
import { WorkModel } from "./WorkModel.js";

export class JobModel {
    constructor() {
        this.companyId = 0;
        this.contactId = 0;
        this.title = "";
        this.url = "";
        this.workLocation = new AddressModel();
        this.workModel = new WorkModel();
        this.wage = new WageModel();
        this.referenceNumber = "";
        this.tasks = [];
        // A Jobvorstellung und G Sonstiges (Vergütung, Bewerbungshinweise) - Absätze der Anzeige
        this.intro = [];
        this.other = [];
        this.tags = [];
        // Berufsfeld (ProfessionConstants.FIELDS key), beim Import erkannt
        this.field = "";
    }

    get data() {
        return {
            companyId: this.companyId,
            contactId: this.contactId,
            title: this.title,
            url: this.url,
            workLocation: this.workLocation.data,
            workModel: this.workModel.data,
            wage: this.wage.data,
            referenceNumber: this.referenceNumber,
            tasks: this.tasks,
            intro: this.intro,
            other: this.other,
            tags: this.tags,
            field: this.field
        };
    }

    set data(raw) {
        if (!raw) return;
        this.companyId = raw.companyId ?? this.companyId;
        this.contactId = raw.contactId ?? this.contactId;
        this.title = raw.title ?? this.title;
        this.url = raw.url ?? this.url;
        if (raw.workLocation) this.workLocation.data = raw.workLocation;
        if (raw.workModel) this.workModel.data = raw.workModel;
        if (raw.wage) this.wage.data = raw.wage;
        this.referenceNumber = raw.referenceNumber ?? this.referenceNumber;
        this.tasks = raw.tasks ?? this.tasks;
        this.intro = Array.isArray(raw.intro) ? raw.intro : this.intro;
        this.other = Array.isArray(raw.other) ? raw.other : this.other;
        this.tags = raw.tags ?? this.tags;
        this.field = typeof raw.field === "string" ? raw.field : this.field;

        // Abwärtskompatibilität: die frühere Beschäftigungsart (Text) ist jetzt workModel.type.
        if (raw.employmentType && !this.workModel.type.includes(raw.employmentType)) {
            this.workModel.type = [...this.workModel.type, raw.employmentType];
        }
    }
}