import { UploadFileModel } from "../../models/UploadFileModel.js";
import { VerifyPrompt } from "../../views/windows/VerifyPrompt.js";
import { InfoPrompt } from "../../views/windows/InfoPrompt.js";
import { DocumentApi } from "../../api/DocumentApi.js";
import { Toast } from "../../views/windows/Toast.js";
import { FileConstants } from "../../../shared/FileConstants.js";

export class DocumentsSectionController {

    constructor(repository) {
        this.repository = repository;
    }

    /** Inhalt einer Textdatei in die Zwischenablage. */
    async copyFile(link) {
        const blob = await DocumentApi.download(link);
        if (!blob) {
            await new InfoPrompt().show("Die Datei ist nicht verfügbar.", "Datei nicht gefunden");
            return;
        }
        const text = await blob.text();
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            const area = document.createElement("textarea");
            area.value = text;
            document.body.append(area);
            area.select();
            document.execCommand("copy");
            area.remove();
        }
        Toast.show("Text kopiert - jetzt in die E-Mail einfügen (Strg+V).", "success");
    }

    async viewFile(link) {
        const available = await this.checkAvailability(link);

        if (!available) {
            const infoPrompt = new InfoPrompt();
            await infoPrompt.show(
                "Die Datei ist nicht verfügbar.",
                "Datei nicht gefunden"
            );
            return;
        }

        window.open(link, "_blank", "noopener");
    }

    async downloadFile(link, displayName) {
        const available = await this.checkAvailability(link);

        if (!available) {
            const infoPrompt = new InfoPrompt();
            await infoPrompt.show(
                "Die Datei ist nicht verfügbar.",
                "Datei nicht gefunden"
            );
            return;
        }

        const a = document.createElement("a");
        a.href = link;
        a.download = displayName || "";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    // Prüft beim Rendern alle Anzeigen-/Download-Buttons und deaktiviert sie,
    // falls die Datei nicht (mehr) existiert. Die Prüfung beim Klick bleibt
    // trotzdem bestehen, da sich der Zustand zwischen Rendern und Klick ändern kann.
    async refreshAvailability(root) {
        const buttons = Array.from(root.querySelectorAll("[data-view-upload], [data-download-upload]"));

        const links = [...new Set(
            buttons
                .map(button => button.dataset.viewUpload || button.dataset.downloadUpload)
                .filter(Boolean)
        )];

        const availability = new Map();
        await Promise.all(links.map(async link => {
            availability.set(link, await this.checkAvailability(link));
        }));

        buttons.forEach(button => {
            const link = button.dataset.viewUpload || button.dataset.downloadUpload;
            if (!link) return;
            button.disabled = !availability.get(link);
        });
    }


    async checkAvailability(link) {
        try {
            const response = await fetch(`/api/document-exists?link=${encodeURIComponent(link)}`);
            if (!response.ok) return false;

            const data = await response.json();
            return data.exists;
        } catch {
            return false;
        }
    }

    /**
     * Lädt eine Datei hoch, hängt sie an die Bewerbung und zeichnet den Abschnitt neu.
     * @returns {Promise<object|null>} Neue Datei (UploadFileModel) oder null bei Fehler.
     */
    async uploadFile(application, field, file, onUpdate) {
        const uploaded = await this.upload(file);
        if (!uploaded) return null; // Fehler wurde bereits per InfoPrompt gemeldet

        const model = new UploadFileModel();
        model.originalName = uploaded.originalName;
        model.link = uploaded.link;

        this.assign(application, field, model);

        await this.repository.save(application);
        onUpdate();
        return model;
    }

    assign(application, field, model) {
        if (field === "resume") {
            application.application.resume.push(model);
        } else {
            application.application[field] = model;
        }
    }

    async upload(file) {
        if (file.size > FileConstants.MAX_UPLOAD_SIZE) {
            const infoPrompt = new InfoPrompt();
            await infoPrompt.show(
                `Datei zu groß. Maximal zulässig sind ${FileConstants.MAX_UPLOAD_SIZE_MB} MB.`,
                "Upload fehlgeschlagen"
            );
            return;
        }        
 
        try {
            return await DocumentApi.upload(file, file.name);
        } catch (error) {
            const infoPrompt = new InfoPrompt();
            await infoPrompt.show(
                error.message || "Der Server ist nicht erreichbar.",
                "Upload fehlgeschlagen"
            );
            return null;
        }
    }

    /**
     * @param {object} application Bewerbung (AppModel).
     * @param {string} field resume, coverLetter oder emailCoverLetter.
     * @param {string} id Id der Datei.
     * @returns {object|null} UploadFileModel oder null.
     */
    findFile(application, field, id) {
        const model = field === "resume"
            ? application.application.resume.find(file => file.id === id)
            : application.application[field];

        return model?.id === id ? model : null;
    }

    /**
     * Ändert den Namen einer Datei und speichert die Bewerbung. Ein leerer Name setzt auf den Originalnamen zurück.
     * @param {object} application Bewerbung (AppModel).
     * @param {string} field resume, coverLetter oder emailCoverLetter.
     * @param {string} id Id der Datei.
     * @param {string} value Neuer Name.
     * @returns {Promise<object|null>} Geänderte Datei oder null, wenn nichts geändert wurde.
     */
    async renameFile(application, field, id, value) {
        const model = this.findFile(application, field, id);
        if (!model || !model.rename(value)) return null;

        await this.repository.save(application);
        return model;
    }

    async removeFile(application, field, id, onUpdate) {
        const model = field === "resume"
            ? application.application.resume.find(file => file.id === id)
            : application.application[field];

        if (!model) return;

        const verifyPrompt = new VerifyPrompt();
        const confirmed = await verifyPrompt.show(model.displayName, "Datei wirklich löschen?");
        if (!confirmed) return;

        const deleted = await this.deleteOnServer(model.link);
        if (!deleted) return; // Fehler wurde bereits per InfoPrompt gemeldet

        if (field === "resume") {
            application.application.resume = application.application.resume.filter(file => file.id !== id);
        } else {
            application.application[field] = null;
        }

        await this.repository.save(application);
        onUpdate();
    }

    async deleteOnServer(link) {
        try {
            const response = await fetch(`/api/delete?link=${encodeURIComponent(link)}`, {
                method: "DELETE"
            });

            // 404 zählt als Erfolg: Datei ist ohnehin schon weg
            if (!response.ok && response.status !== 404) {
                throw new Error("Die Datei konnte auf dem Server nicht gelöscht werden.");
            }

            return true;
        } catch (error) {
            const infoPrompt = new InfoPrompt();
            await infoPrompt.show(
                error.message || "Der Server ist nicht erreichbar.",
                "Löschen fehlgeschlagen"
            );
            return false;
        }
    }
}