import { DataController } from "../../controllers/data/DataController.js";
import { DataTemplate } from "../../templates/data/DataTemplate.js";
import { BackupFile } from "../../io/BackupFile.js";
import { VerifyPrompt } from "../../views/windows/VerifyPrompt.js";

/**
 * @param {number} count Anzahl.
 * @param {string} one Einzahl.
 * @param {string} many Mehrzahl.
 * @returns {string} z.B. "1 Bewerbung", "3 Bewerbungen".
 */
const amount = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/**
 * Bindet die Seite "Daten" (Sichern, Wiederherstellen).
 */
export class DataEvent {

    constructor(appCache, skillCache, controller = new DataController(appCache, skillCache)) {
        this.controller = controller;
        this.template = new DataTemplate();
        this.busy = false;
    }

    /**
     * @param {ParentNode} root Bereich der Seite.
     * @param {Function} onUpdate Zeichnet die Seite neu (nach dem Wiederherstellen).
     */
    bind(root, onUpdate) {
        this.root = root;

        const backupButton = root.querySelector("#createBackup");
        if (backupButton) backupButton.onclick = () => this.backup();

        const fileInput = root.querySelector("#restoreFile");
        const chooseButton = root.querySelector("#chooseRestore");
        if (chooseButton && fileInput) chooseButton.onclick = () => fileInput.click();
        if (fileInput) {
            fileInput.onchange = async () => {
                const file = fileInput.files?.[0];
                fileInput.value = "";
                if (file) await this.restore(file, onUpdate);
            };
        }
    }

    showStatus(text, type = "info") {
        const status = this.root.querySelector("#dataStatus");
        if (status) status.innerHTML = this.template.status(text, type);
    }

    setBusy(busy) {
        this.busy = busy;
        this.root.querySelectorAll("#createBackup, #chooseRestore").forEach(button => {
            button.disabled = busy;
        });
    }

    async backup() {
        if (this.busy) return;
        this.setBusy(true);
        try {
            const includeFiles = this.root.querySelector("#backupIncludeFiles")?.checked ?? true;
            const result = await this.controller.createBackup(includeFiles, text => this.showStatus(text));
            this.controller.download(result.backup);

            const lines = [`Sicherung erstellt: ${amount(result.applications, "Bewerbung", "Bewerbungen")}${includeFiles ? `, ${amount(result.files, "Datei", "Dateien")}` : ", ohne Dateien"}.`];
            if (result.missing.length) {
                lines.push(`Nicht gefunden (nicht in der Sicherung): ${result.missing.join(", ")}`);
            }
            this.showStatus(lines.join("\n"), result.missing.length ? "error" : "ok");
        } catch (error) {
            this.showStatus(`Sichern fehlgeschlagen: ${error.message}`, "error");
        } finally {
            this.setBusy(false);
        }
    }

    async restore(file, onUpdate) {
        if (this.busy) return;

        let parsed;
        try {
            parsed = BackupFile.parse(await file.text());
        } catch (error) {
            this.showStatus(error.message, "error");
            return;
        }

        const fileCount = Object.keys(parsed.files).length;
        const confirmed = await new VerifyPrompt().show(
            `${amount(parsed.applications, "Bewerbung", "Bewerbungen")}${parsed.hasSkills ? ", die Liste der Kenntnisse" : ""} und ${amount(fileCount, "Datei", "Dateien")} einlesen?<br>` +
            "Bewerbungen, die es hier schon gibt, werden durch die Fassung aus der Sicherung ersetzt.",
            "Sicherung wiederherstellen",
            {
                cancel: { class: "secondary", value: "Abbrechen" },
                confirm: { class: "primary", value: "Wiederherstellen" }
            }
        );
        if (!confirmed) return;

        this.setBusy(true);
        try {
            const result = await this.controller.restore(parsed, text => this.showStatus(text));
            onUpdate?.();

            const lines = [`Wiederhergestellt: ${amount(parsed.applications, "Bewerbung", "Bewerbungen")}, ${amount(result.files, "Datei", "Dateien")}.`];
            if (result.failed.length) lines.push(`Nicht hochgeladen: ${result.failed.join(", ")}`);
            this.showStatus(lines.join("\n"), result.failed.length ? "error" : "ok");
        } catch (error) {
            this.showStatus(`Wiederherstellen fehlgeschlagen: ${error.message}`, "error");
        } finally {
            this.setBusy(false);
        }
    }
}
