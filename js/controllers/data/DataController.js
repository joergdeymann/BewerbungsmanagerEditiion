import { AppDB } from "../../store/AppDB.js";
import { LocalDB } from "../../store/LocalDB.js";
import { BackupFile } from "../../io/BackupFile.js";
import { DocumentApi } from "../../api/DocumentApi.js";

/**
 * Sichern und Wiederherstellen aller Daten dieses Browsers (Bewerbungen, Kenntnisse, auf Wunsch die
 * hochgeladenen Dateien). Wiederherstellen ergänzt: Datensätze mit gleicher Id werden ersetzt, alle anderen
 * bleiben erhalten. Dateien werden für den aktuellen Benutzer neu hochgeladen und die Links angepasst.
 */
export class DataController {

    /**
     * @param {object} appCache AppCache (wird nach dem Wiederherstellen neu geladen).
     * @param {object} skillCache SkillCache (wird nach dem Wiederherstellen neu geladen).
     * @param {{db?: AppDB, documents?: typeof DocumentApi}} [options]
     */
    constructor(appCache, skillCache, options = {}) {
        this.appCache = appCache;
        this.skillCache = skillCache;
        this.db = options.db ?? new AppDB();
        this.documents = options.documents ?? DocumentApi;
    }

    async readRecords() {
        await this.db.ensureStore();
        return LocalDB.get();
    }

    /**
     * Erstellt die Sicherung.
     * @param {boolean} includeFiles Hochgeladene Dateien mitnehmen.
     * @param {Function} [onProgress] Fortschritt (Text).
     * @returns {Promise<{backup: object, applications: number, files: number, missing: string[]}>}
     */
    async createBackup(includeFiles, onProgress = () => {}) {
        const records = await this.readRecords();
        const files = {};
        const missing = [];

        if (includeFiles) {
            const list = BackupFile.collectFiles(records);
            for (const [index, file] of list.entries()) {
                onProgress(`Datei ${index + 1} von ${list.length}: ${file.name}`);
                const blob = await this.documents.download(file.link);
                if (blob) {
                    files[file.link] = { name: file.name, data: await BackupFile.toBase64(blob) };
                } else {
                    missing.push(file.name);
                }
            }
        }

        const backup = BackupFile.create(records, files);
        return {
            backup,
            applications: BackupFile.countApplications(records),
            files: Object.keys(files).length,
            missing
        };
    }

    /**
     * Stellt eine Sicherung wieder her.
     * @param {{records: object[], files: object}} parsed Ergebnis von BackupFile.parse.
     * @param {Function} [onProgress] Fortschritt (Text).
     * @returns {Promise<{records: number, files: number, failed: string[]}>}
     */
    async restore(parsed, onProgress = () => {}) {
        const links = new Map();
        const failed = [];
        const entries = Object.entries(parsed.files);

        for (const [index, [link, file]] of entries.entries()) {
            onProgress(`Datei ${index + 1} von ${entries.length}: ${file.name}`);
            try {
                const uploaded = await this.documents.upload(BackupFile.fromBase64(file.data), file.name);
                links.set(link, uploaded.link);
            } catch (error) {
                failed.push(`${file.name} (${error.message})`);
            }
        }

        BackupFile.relink(parsed.records, links);

        onProgress("Datensätze werden gespeichert ...");
        await this.db.ensureStore();
        for (const record of parsed.records) {
            await LocalDB.update(record);
        }

        await this.skillCache.load();
        await this.appCache.load();

        return { records: parsed.records.length, files: links.size, failed };
    }

    /**
     * Startet den Download der Sicherung im Browser.
     * @param {object} backup Sicherung.
     */
    download(backup) {
        const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const date = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

        link.href = url;
        link.download = `bewerbungsmanager-sicherung-${date}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
