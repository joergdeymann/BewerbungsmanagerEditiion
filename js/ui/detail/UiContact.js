export class UiContact {
    constructor(application) {
        this.contact = application.primaryContact ?? null;
        this.company = application.company;
    }

    get name() {
        return this.contact?.name?.full || this.company?.name || "";
    }

    get role() {
        return this.contact?.role || "";
    }

    get email() {
        return this.contact?.email || this.company?.email || "";
    }

    /** "Du" oder "Sie" (Anrede im Anschreiben). */
    get addressForm() {
        return this.contact?.addressForm === "du" ? "Du" : "Sie";
    }

    get phone() {
        return this.contact?.phone || this.company?.phone || "";
    }
}
