import { VerifyPrompt } from "../../views/windows/VerifyPrompt.js";
import { ApplicationHistoryModel } from "../../models/ApplicationHistoryModel.js";
import { FormatUtils } from "../../utils/FormatUtils.js";

/**
 * Telefonate der Detailansicht (Abschnitt Telefonate / Kommunikation): Anlegen, Ändern des aktivierten
 * Telefonats, Speichern und Löschen. Welches Telefonat aktiviert ist, wird je Bewerbung in der
 * sessionStorage gemerkt, damit es nach einem Wechsel des Abschnitts wieder aktiviert ist.
 */
export class CommunicationSectionController {

    constructor(repository) {
        this.repository = repository;
    }

    /**
     * @param {object} application Bewerbung (AppModel).
     * @param {string|null} id Id des Telefonats.
     * @returns {object|null} History-Eintrag (Kanal phone) oder null.
     */
    findEntry(application, id) {
        if (!id) return null;
        return application.application.history.find(item => item.id === id && item.channel === "phone") ?? null;
    }

    /**
     * Legt ein neues Telefonat an (noch nicht gespeichert, das geschieht beim Verlassen des Feldes).
     * @param {object} application Bewerbung (AppModel).
     * @param {string} text Inhalt des Telefonats.
     * @returns {object} Neuer History-Eintrag.
     */
    createEntry(application, text) {
        const entry = new ApplicationHistoryModel();
        entry.data = {
            channel: "phone",
            entry: {
                date: new Date().toISOString(),
                phoneTo: "",
                phoneFrom: "",
                content: text
            }
        };

        application.application.history.push(entry);
        return entry;
    }

    /**
     * Übernimmt den Text in das Telefonat (nur im Model, ohne zu speichern).
     * @param {object} entry History-Eintrag.
     * @param {string} text Neuer Inhalt.
     * @returns {boolean} true, wenn sich der Inhalt geändert hat.
     */
    updateContent(entry, text) {
        const content = String(text ?? "");
        if (entry.entry.content === content) return false;

        entry.entry.content = content;
        return true;
    }

    /**
     * Speichert die Bewerbung. Ein Telefonat ohne Inhalt wird dabei entfernt.
     * @param {object} application Bewerbung (AppModel).
     * @param {object|null} entry Aktiviertes Telefonat.
     * @returns {Promise<boolean>} true, wenn das Telefonat entfernt wurde (weil leer).
     */
    async saveEntry(application, entry) {
        const removed = Boolean(entry) && !entry.entry.content.trim();
        if (removed) {
            application.application.history = application.application.history.filter(item => item.id !== entry.id);
        }

        if (application.id) {
            await this.repository.save(application);
        }
        return removed;
    }

    /**
     * Löscht ein Telefonat nach Rückfrage.
     * @param {object} application Bewerbung (AppModel).
     * @param {string} id Id des Telefonats.
     * @returns {Promise<boolean>} true, wenn gelöscht wurde.
     */
    async deleteEntry(application, id) {
        const entry = this.findEntry(application, id);
        if (!entry) return false;

        const formattedDate = FormatUtils.toGermanDateTime(entry.entry.date);

        const promptTitle = `Löschen von Telefongespräch (${formattedDate})`;
        const verifyPrompt = new VerifyPrompt();
        const confirmed = await verifyPrompt.show(entry.entry.content, promptTitle);
        if (!confirmed) return false;

        application.application.history = application.application.history.filter(
            item => item.id !== entry.id
        );

        await this.repository.save(application);
        return true;
    }

    activeKey(application) {
        return `communicationActive:${application.id}`;
    }

    /**
     * @param {object} application Bewerbung (AppModel).
     * @returns {string|null} Id des zuletzt aktivierten Telefonats.
     */
    loadActive(application) {
        try {
            return sessionStorage.getItem(this.activeKey(application));
        } catch {
            return null;
        }
    }

    /**
     * Merkt sich das aktivierte Telefonat; null hebt die Aktivierung auf.
     * @param {object} application Bewerbung (AppModel).
     * @param {string|null} id Id des Telefonats.
     */
    saveActive(application, id) {
        try {
            if (id) {
                sessionStorage.setItem(this.activeKey(application), id);
            } else {
                sessionStorage.removeItem(this.activeKey(application));
            }
        } catch {
            // sessionStorage evtl. nicht verfügbar (z.B. privater Modus) - die Aktivierung geht dann verloren
        }
    }
}
