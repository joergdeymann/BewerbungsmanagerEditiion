import { CommunicationSectionController } from "../../controllers/detail/CommunicationSectionController.js";
import { CommunicationTemplate } from "../../templates/detail/CommunicationTemplate.js";
import { PageLeave } from "../../core/PageLeave.js";

/**
 * Bindet den Abschnitt Telefonate / Kommunikation der Detailansicht.
 * - Ein Klick auf ein Telefonat (oder "Ändern") aktiviert es; es wird in der Liste gekennzeichnet und im
 *   Textfeld bearbeitet. Jede Eingabe erscheint sofort im aktivierten Telefonat der Liste.
 * - Tippen ohne aktiviertes Telefonat legt ein neues Telefonat an und aktiviert es.
 * - Gespeichert wird beim Verlassen des Textfeldes und beim Wechsel auf ein anderes Telefonat.
 * - "Neues Telefonat" hebt die Aktivierung auf und leert das Textfeld.
 * - Beim Schließen des Tabs, Neuladen oder Tab-Wechsel wird ebenfalls gespeichert (PageLeave).
 */
export class CommunicationSectionEvent {

    constructor(repository) {
        this.controller = new CommunicationSectionController(repository);
        this.template = new CommunicationTemplate();
        this.activeId = null;
        this.dirty = false;
        this.pending = null;
    }

    /**
     * @param {ParentNode} root Bereich der Detailansicht.
     * @param {object} application Bewerbung (AppModel).
     * @param {Function} onUpdate Zeichnet den Abschnitt neu.
     */
    bind(root, application, onUpdate) {
        this.root = root;
        this.application = application;
        this.onUpdate = onUpdate;
        this.dirty = false;
        this.activeId = this.controller.findEntry(application, this.controller.loadActive(application))?.id ?? null;

        this.bindTextarea();
        this.bindNew();
        this.bindList();
        this.showActive();
        PageLeave.set("communication", () => this.save());
    }

    get textarea() {
        return this.root.querySelector("#communicationText");
    }

    bindTextarea() {
        const textarea = this.textarea;
        if (!textarea) return;

        // Zuweisung statt addEventListener: Wird der Abschnitt neu gebunden, bleibt es bei einem Handler.
        textarea.oninput = () => this.handleInput(textarea.value);
        textarea.onblur = () => this.save();
    }

    bindNew() {
        const button = this.root.querySelector("#newCommunication");
        if (!button) return;

        button.onclick = () => this.startNew();
    }

    bindList() {
        const list = this.root.querySelector("#communicationList");
        if (!list) return;

        list.querySelectorAll("[data-communication-id]").forEach(item => {
            item.onclick = event => {
                if (event.target.closest("button")) return;
                this.select(item.dataset.communicationId);
            };
            item.onkeydown = event => {
                if (event.target !== item || (event.key !== "Enter" && event.key !== " ")) return;
                event.preventDefault();
                this.select(item.dataset.communicationId);
            };
        });

        list.querySelectorAll("[data-edit-communication]").forEach(button => {
            button.onclick = () => this.select(button.dataset.editCommunication, true);
        });

        list.querySelectorAll("[data-delete-communication]").forEach(button => {
            button.onclick = () => this.remove(button.dataset.deleteCommunication);
        });
    }

    /**
     * Eingabe im Textfeld: ändert das aktivierte Telefonat oder legt ein neues an.
     * @param {string} text Inhalt des Textfeldes.
     */
    handleInput(text) {
        const entry = this.controller.findEntry(this.application, this.activeId);

        if (!entry) {
            if (!text.trim()) return;
            const created = this.controller.createEntry(this.application, text);
            this.setActive(created.id);
            this.dirty = true;
            this.refreshList();
            return;
        }

        if (this.controller.updateContent(entry, text)) {
            this.dirty = true;
            this.updateItemText(entry);
        }
    }

    /**
     * Speichert das aktivierte Telefonat, wenn es geändert wurde. Ein leeres Telefonat wird entfernt.
     * @returns {Promise<void>}
     */
    save() {
        if (!this.dirty) return this.pending ?? Promise.resolve();

        this.dirty = false;
        const entry = this.controller.findEntry(this.application, this.activeId);

        this.pending = (async () => {
            const removed = await this.controller.saveEntry(this.application, entry);
            if (!removed) return;

            if (this.activeId === entry.id) {
                this.setActive(null);
            }
            this.refreshList();
        })();

        return this.pending;
    }

    /**
     * Aktiviert ein Telefonat; das bisher aktivierte wird vorher gespeichert.
     * @param {string} id Id des Telefonats.
     * @param {boolean} [focus] Textfeld danach fokussieren.
     */
    async select(id, focus = false) {
        await this.save();
        if (!this.controller.findEntry(this.application, id)) return;

        if (this.activeId !== id) {
            this.setActive(id);
            this.showActive();
        }

        if (focus) this.focusTextarea();
    }

    /**
     * "Neues Telefonat": speichert, hebt die Aktivierung auf und leert das Textfeld.
     */
    async startNew() {
        await this.save();
        this.setActive(null);
        this.showActive();
        this.focusTextarea();
    }

    /**
     * @param {string} id Id des zu löschenden Telefonats.
     */
    async remove(id) {
        await this.save();
        const deleted = await this.controller.deleteEntry(this.application, id);
        if (!deleted) return;

        if (this.activeId === id) {
            this.setActive(null);
        }
        this.onUpdate?.();
    }

    /**
     * @param {string|null} id Id des aktivierten Telefonats oder null.
     */
    setActive(id) {
        this.activeId = id;
        this.controller.saveActive(this.application, id);
    }

    /**
     * Zeigt das aktivierte Telefonat im Textfeld und kennzeichnet es in der Liste.
     */
    showActive() {
        const textarea = this.textarea;
        const entry = this.controller.findEntry(this.application, this.activeId);
        if (textarea) textarea.value = entry?.entry.content ?? "";

        this.root.querySelectorAll("#communicationList [data-communication-id]").forEach(item => {
            const active = item.dataset.communicationId === this.activeId;
            item.classList.toggle("communication-item--active", active);
            item.setAttribute("aria-current", active ? "true" : "false");
        });
    }

    /**
     * Zeichnet nur die Liste neu (das Textfeld behält Fokus und Cursor).
     */
    refreshList() {
        const list = this.root.querySelector("#communicationList");
        if (!list) return;

        list.innerHTML = this.template.communicationList(this.application, this.activeId);
        this.bindList();
    }

    /**
     * Übernimmt den Inhalt sofort in den Eintrag der Liste.
     * @param {object} entry History-Eintrag.
     */
    updateItemText(entry) {
        const item = [...this.root.querySelectorAll("#communicationList [data-communication-id]")]
            .find(element => element.dataset.communicationId === entry.id);
        const text = item?.querySelector(".text-content");
        if (text) text.textContent = entry.entry.content;
    }

    focusTextarea() {
        const textarea = this.textarea;
        if (!textarea) return;

        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
}
