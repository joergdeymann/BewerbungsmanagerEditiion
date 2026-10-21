/**
 * Speichert die Notizen einer Bewerbung (ApplicationModel.notes).
 */
export class NotesSectionController {

    constructor(repository) {
        this.repository = repository;
    }

    /**
     * Übernimmt den Text in das Model und speichert die Bewerbung. Das Model wird sofort geändert, damit eine
     * Neuanzeige des Abschnitts während des Speicherns den neuen Text zeigt.
     * @param {object} application Bewerbung (AppModel).
     * @param {string} text Text der Notizen.
     * @returns {Promise<boolean>} true, wenn gespeichert wurde; false, wenn sich nichts geändert hat.
     */
    async save(application, text) {
        const notes = String(text ?? "");
        if (application.application.notes === notes) return false;

        application.application.notes = notes;
        await this.repository.save(application);
        return true;
    }
}
