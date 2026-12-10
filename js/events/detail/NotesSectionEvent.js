import { NotesSectionController } from "../../controllers/detail/NotesSectionController.js";
import { PageLeave } from "../../core/PageLeave.js";

/**
 * Bindet das Notizfeld der Bewerbung (#notes im Abschnitt Bewerbung): Gespeichert wird beim Verlassen des
 * Feldes und kurz nach der letzten Eingabe (nicht bei jedem Buchstaben).
 */
export class NotesSectionEvent {
    static DEFAULT_DELAY_MS = 800;

    /**
     * @param {object} repository Speicher der Bewerbungen (save).
     * @param {number} [delayMs] Wartezeit nach der letzten Eingabe bis zum Speichern.
     */
    constructor(repository, delayMs = NotesSectionEvent.DEFAULT_DELAY_MS) {
        this.controller = new NotesSectionController(repository);
        this.delayMs = delayMs;
        this.timer = null;
    }

    /**
     * @param {ParentNode} root Bereich der Detailansicht.
     * @param {object} application Bewerbung (AppModel).
     */
    bind(root, application) {
        const field = root.querySelector("#notes");
        if (!field) return;

        const save = () => {
            clearTimeout(this.timer);
            this.timer = null;
            return this.controller.save(application, field.value);
        };

        // Zuweisung statt addEventListener: Wird der Abschnitt neu gebunden, bleibt es bei einem Handler.
        field.oninput = () => {
            clearTimeout(this.timer);
            this.timer = setTimeout(save, this.delayMs);
        };
        field.onchange = save;

        // Tab schließen, neu laden oder wechseln: noch nicht gespeicherte Eingabe sofort speichern
        PageLeave.set("notes", () => {
            if (this.timer) save();
        });
    }
}
