import { DocumentsSectionController } from "../../controllers/detail/DocumentsSectionController.js";

export class DocumentsSectionEvent {

    constructor(repository) {
        this.controller = new DocumentsSectionController(repository);
    }

    bind(root, application, onUpdate) {
        this.bindUploadTrigger(root);
        this.bindUploadChange(root, application, onUpdate);
        this.bindView(root);
        this.bindDownload(root);
        this.bindCopy(root);
        this.bindRemove(root, application, onUpdate);
        this.bindRename(root, application);
        this.controller.refreshAvailability(root);
    }

    /** Textdateien (z.B. E-Mail-Anschreiben) in die Zwischenablage kopieren. */
    bindCopy(root) {
        root.querySelectorAll("[data-copy-upload]").forEach(button => {
            button.onclick = () => this.controller.copyFile(button.dataset.copyUpload);
        });
    }

    bindDownload(root) {
        root.querySelectorAll("[data-download-upload]").forEach(button => {
            button.onclick = () =>
                this.controller.downloadFile(button.dataset.downloadUpload, button.dataset.downloadName);
        });
    }

    bindView(root) {
        root.querySelectorAll("[data-view-upload]").forEach(button => {
            button.onclick = () =>
                this.controller.viewFile(button.dataset.viewUpload);
        });
    }

    bindUploadTrigger(root) {
        root.querySelectorAll("[data-upload-trigger]").forEach(button => {
            button.onclick = () => {
                const input = root.querySelector("#" + button.dataset.uploadTrigger);
                input?.click();
            };
        });
    }

    bindUploadChange(root, application, onUpdate) {
        root.querySelectorAll("[data-upload-field]").forEach(input => {
            if (input.tagName !== "INPUT") return;

            input.onchange = async () => {
                const file = input.files?.[0];
                if (!file) return;

                const model = await this.controller.uploadFile(
                    application,
                    input.dataset.uploadField,
                    file,
                    onUpdate
                );

                // Einmalig nach dem Upload: Namen direkt vergeben (Enter übernimmt, Escape behält den Originalnamen)
                if (model) this.startRename(root, application, input.dataset.uploadField, model.id);
            };
        });
    }

    /**
     * Knopf ✎ (erscheint beim Überfahren der Zeile): macht den Namen der Datei zum Eingabefeld.
     * @param {ParentNode} root Bereich der Detailansicht.
     * @param {object} application Bewerbung (AppModel).
     */
    bindRename(root, application) {
        root.querySelectorAll("[data-rename-upload]").forEach(button => {
            button.onclick = () =>
                this.startRename(root, application, button.dataset.renameField, button.dataset.renameUpload);
        });
    }

    /**
     * Ersetzt den Namen durch ein Eingabefeld. Gespeichert wird beim Verlassen des Feldes oder mit Enter,
     * Escape verwirft; danach steht der Name wieder als Text da (ohne den Abschnitt neu zu zeichnen).
     * @param {ParentNode} root Bereich der Detailansicht.
     * @param {object} application Bewerbung (AppModel).
     * @param {string} field resume, coverLetter oder emailCoverLetter.
     * @param {string} id Id der Datei.
     */
    startRename(root, application, field, id) {
        const text = [...root.querySelectorAll("[data-upload-name]")]
            .find(element => element.dataset.uploadName === id);
        const file = this.controller.findFile(application, field, id);
        if (!text || !file || text.hidden) return;

        const input = document.createElement("input");
        input.type = "text";
        input.className = "upload-name__input";
        input.value = file.displayName;
        input.setAttribute("aria-label", `Name der Datei (${file.originalName})`);
        input.placeholder = file.originalDisplayName;

        let done = false;
        const finish = async save => {
            if (done) return;
            done = true;

            const changed = save
                ? await this.controller.renameFile(application, field, id, input.value)
                : null;
            const current = changed ?? file;

            text.textContent = current.displayName;
            text.hidden = false;
            input.remove();

            const download = text.closest(".contact-row")?.querySelector("[data-download-upload]");
            if (download) download.dataset.downloadName = current.downloadName;
        };

        input.onkeydown = event => {
            if (event.key === "Enter") {
                event.preventDefault();
                finish(true);
            }
            if (event.key === "Escape") {
                event.preventDefault();
                finish(false);
            }
        };
        input.onblur = () => finish(true);

        text.hidden = true;
        text.after(input);
        input.focus();
        input.select();
    }

    bindRemove(root, application, onUpdate) {
        root.querySelectorAll("[data-remove-upload]").forEach(button => {
            button.onclick = () =>
                this.controller.removeFile(
                    application,
                    button.dataset.uploadField,
                    button.dataset.removeUpload,
                    onUpdate
                );
        });
    }
}