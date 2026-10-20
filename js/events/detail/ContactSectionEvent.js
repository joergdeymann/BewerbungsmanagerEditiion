import { ContactSectionController } from "../../controllers/detail/ContactSectionController.js";
import { ContactTemplate } from "../../templates/detail/ContactTemplate.js";

export class ContactSectionEvent {

    constructor(repository) {
        this.controller = new ContactSectionController(repository);
    }

    bind(root, application, onUpdate) {
        this.bindAdd(root, application, onUpdate);
        this.bindSelect(root, application, onUpdate);
        this.bindEdit(root, application, onUpdate);
        this.bindRemove(root, application, onUpdate);
        this.bindCall(root, application, onUpdate);
        this.bindPhotos(root);
    }

    /**
     * Ersetzt Fotos, die nicht laden (Adresse tot, Hotlink-Schutz, kein Bild), durch die Ersatzanzeige.
     * Auch Bilder, die schon vor dem Binden fehlgeschlagen sind, werden erfasst.
     * @param {ParentNode} root Bereich der Kontaktansicht.
     */
    bindPhotos(root) {
        root.querySelectorAll("img[data-photo]").forEach(image => {
            const replace = () => {
                image.insertAdjacentHTML("afterend", ContactTemplate.emptyPhoto(image.dataset.photo));
                image.remove();
            };

            if (image.complete && image.naturalWidth === 0) replace();
            else image.addEventListener("error", replace, { once: true });
        });
    }

    bindCall(root, application, onUpdate) {
        const button = root.querySelector("[data-call-contact]");
        if (!button) return;

        button.onclick = () =>
            this.controller.callContact(application, onUpdate);
    }

    bindAdd(root, application, onUpdate) {
        const button = root.querySelector("[data-add-contact]");
        if (!button) return;

        button.onclick = () =>
            this.controller.addContact(application, onUpdate);
    }

    bindSelect(root, application, onUpdate) {
        root.querySelectorAll("[data-select-contact]").forEach(row => {
            row.onclick = (event) => {
                if (event.target.closest("button")) return;

                this.controller.selectContact(
                    application,
                    row.dataset.selectContact,
                    onUpdate
                );
            };
        });
    }

    bindEdit(root, application, onUpdate) {
        root.querySelectorAll("[data-edit-contact]").forEach(button => {
            button.onclick = () =>
                this.controller.editContact(
                    application,
                    button.dataset.editContact,
                    onUpdate
                );
        });
    }

    bindRemove(root, application, onUpdate) {
        root.querySelectorAll("[data-remove-contact]").forEach(button => {
            button.onclick = () =>
                this.controller.removeContact(
                    application,
                    button.dataset.removeContact,
                    onUpdate
                );
        });
    }
}