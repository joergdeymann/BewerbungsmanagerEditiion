import { DetailBaseTemplate } from "./DetailBaseTemplate.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { UiContact } from "../../ui/detail/UiContact.js";

export class ContactTemplate extends DetailBaseTemplate {

    render(application) {

        this.application = application;

        const uiContact = new UiContact(application);
        const contacts = application.contacts || [];

        return `
            <section class="subsection-display">
                <section class="section-header">
                    <div>
                        ${this.sectionIcon(uiContact)}
                        <div>
                            <h2>Ansprechpartner</h2>
                            <p>Hier können die Daten des / der Ansprechpartner eingesehen werden</p>
                        </div>
                    </div>
                </section>

                <section class="section-body">
                    <div class="field">
                        <label>Name</label>
                        <p>${HtmlUtils.escape(uiContact.name || "—")}</p>
                    </div>

                    <div class="field">
                        <label>Ansprache:</label>
                        <p>${HtmlUtils.escape(uiContact.addressForm)}</p>
                    </div>
                    <div class="field">
                        <label>Position:</label>
                        <p>${HtmlUtils.escape(uiContact.role || "—")}</p>
                    </div>
                    <div class="field">
                        <label>Telefon:</label>
                        <div class="field-value-row">
                            <p>${HtmlUtils.escape(uiContact.phone || "—")}</p>
                            <button type="button" class="primary" data-call-contact>Anrufen</button>
                        </div>
                    </div>
                    <div class="field">
                        <label>E-Mail:</label>
                        <p>${HtmlUtils.escape(uiContact.email || "—")}</p>
                    </div>

                </section>

                <section class="section-body">
                    <div class="field field-ultra-wide">
                        <label>Ansprechpartner</label>
                        <div id="contactList" class="contact-list">
                            ${this.contactListRows(contacts)}
                        </div>
                        <button type="button" class="secondary" data-add-contact>+ Ansprechpartner hinzufügen</button>
                    </div>
                </section>
            </section>
        `;

    }

    /**
     * Liefert das Abschnitts-Icon: das Bild aus dem Model, sobald der
     * Primärkontakt eines gesetzt hat, sonst das Standard-Emoji.
     * @param {UiContact} uiContact Kontakt-Ansicht aus dem Model.
     * @returns {string} HTML des Icons.
     */
    sectionIcon(uiContact) {
        const image = (uiContact.contact?.img ?? "").trim();

        if (!image) return ContactTemplate.emptyPhoto("header");

        const alt = uiContact.contact?.name?.full || "Ansprechpartner";

        return this.photo(image, alt, "header");
    }

    /**
     * Foto eines Ansprechpartners. Ohne Referrer geladen, weil viele Firmenseiten Fotos sperren, wenn die
     * Anfrage von einer fremden Seite kommt (Hotlink-Schutz). Lädt das Bild nicht, ersetzt
     * ContactSectionEvent.bindPhotos es durch die Ersatzanzeige.
     * @param {string} src Bildadresse.
     * @param {string} alt Name des Ansprechpartners.
     * @param {"header"|"row"} kind Ort: Kopf der Kontaktansicht oder Zeile der Liste.
     * @returns {string} HTML des Bildes.
     */
    photo(src, alt, kind) {
        const css = kind === "row" ? "contact-photo" : "section-icon section-icon--image";

        return `<img class="${css}" data-photo="${kind}" src="${HtmlUtils.escape(src)}" alt="${HtmlUtils.escape(alt)}" referrerpolicy="no-referrer" loading="lazy">`;
    }

    /**
     * Ersatzanzeige ohne Foto (kein Bild hinterlegt oder Bild lädt nicht).
     * @param {"header"|"row"} kind Ort: Kopf der Kontaktansicht oder Zeile der Liste.
     * @returns {string} HTML der Ersatzanzeige.
     */
    static emptyPhoto(kind) {
        return kind === "row"
            ? `<span class="contact-photo contact-photo--empty">👤</span>`
            : `<span class="section-icon">👤</span>`;
    }

    contactListRows(contacts) {
        if (!contacts.length) {
            return `<p class="muted">Keine Ansprechpartner hinterlegt.</p>`;
        }

        const primaryId = this.application.primaryContact?.id ?? "";

        return contacts.map(contact => `
            <div class="field-with-button contact-row${contact.id === primaryId ? " active" : ""}" data-select-contact="${HtmlUtils.escape(contact.id)}">
                <span class="contact-row__main">
                    ${contact.img?.trim() ? this.photo(contact.img.trim(), contact.name?.full || "Ansprechpartner", "row") : ContactTemplate.emptyPhoto("row")}
                    <span>${HtmlUtils.escape(contact.name?.full || "—")}${contact.role ? " – " + HtmlUtils.escape(contact.role) : ""}</span>
                </span>
                <span>
                    <button type="button" class="success" data-edit-contact="${HtmlUtils.escape(contact.id)}">Ändern</button>
                    <button type="button" class="danger" data-remove-contact="${HtmlUtils.escape(contact.id)}">Entfernen</button>
                </span>
            </div>
        `).join("");
    }
}