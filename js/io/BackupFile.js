import { ProfileModel } from "../models/ProfileModel.js";
import { SkillListModel } from "../models/SkillListModel.js";

/**
 * Aufbau und Prüfung einer Datensicherung (JSON). Enthält alle Datensätze aus der IndexedDB (Bewerbungen und
 * die Liste der Kenntnisse) und auf Wunsch die hochgeladenen Dateien (Base64), damit sie an einer anderen
 * Adresse oder auf einem anderen Rechner wieder hochgeladen werden können.
 *
 * Format: { format, version, createdAt, records: [...], files: { "<link>": { name, data } } }
 * Gelesen wird auch die ältere Sicherung der Admin-Seite: { app: [...] } (ohne Dateien).
 */
export class BackupFile {
    static FORMAT = "bewerbungsmanager-backup";
    static VERSION = 1;
    static UPLOAD_FIELDS = ["coverLetter", "emailCoverLetter"];

    /**
     * Alle Dateien der Bewerbungen (Anschreiben, Lebensläufe, E-Mail-Anschreiben).
     * @param {object[]} records Datensätze aus der IndexedDB.
     * @returns {{link: string, name: string}[]} Eindeutige Links mit Originalnamen.
     */
    static collectFiles(records) {
        const files = new Map();
        const add = file => {
            if (file?.link && !files.has(file.link)) {
                files.set(file.link, { link: file.link, name: BackupFile.fileName(file) });
            }
        };

        records.forEach(record => {
            const application = record?.application;
            if (!application) return;
            BackupFile.UPLOAD_FIELDS.forEach(field => add(application[field]));
            (application.resume ?? []).forEach(add);
            add(application.coverLetterDraft?.sourcesFile);
        });

        return [...files.values()];
    }

    /**
     * Dateiname für den erneuten Upload: Originalname ohne Pfad, sonst der Name aus dem Link.
     */
    static fileName(file) {
        const original = String(file.originalName ?? "").split(/[\\/]/).pop();
        return original || String(file.link).split("/").pop();
    }

    /**
     * @param {object[]} records Datensätze.
     * @param {Object<string, {name: string, data: string}>} [files] Dateien je Link (Base64).
     * @param {Date} [now] Zeitpunkt.
     * @returns {object} Sicherung.
     */
    static create(records, files = {}, now = new Date()) {
        return {
            format: BackupFile.FORMAT,
            version: BackupFile.VERSION,
            createdAt: now.toISOString(),
            records,
            files
        };
    }

    /**
     * Liest eine Sicherung und prüft sie.
     * @param {string} text Inhalt der Datei.
     * @returns {{records: object[], files: Object<string, {name: string, data: string}>, applications: number, hasSkills: boolean}}
     * @throws {Error} Wenn die Datei keine gültige Sicherung ist.
     */
    static parse(text) {
        let data;
        try {
            data = JSON.parse(text);
        } catch {
            throw new Error("Die Datei ist keine gültige Sicherung (kein JSON).");
        }

        let records;
        let files = {};
        if (data?.format === BackupFile.FORMAT) {
            if (data.version > BackupFile.VERSION) {
                throw new Error("Die Sicherung stammt aus einer neueren Version des Programms.");
            }
            records = data.records;
            files = data.files && typeof data.files === "object" ? data.files : {};
        } else if (Array.isArray(data?.app)) {
            records = data.app;
        } else {
            throw new Error("Die Datei ist keine Sicherung des Bewerbungsmanagers.");
        }

        if (!Array.isArray(records) || records.some(record => !record || typeof record.id !== "string" || !record.id)) {
            throw new Error("Die Sicherung ist beschädigt (Datensätze ohne Id).");
        }

        const validFiles = {};
        Object.entries(files).forEach(([link, file]) => {
            if (typeof file?.data === "string" && typeof file?.name === "string") validFiles[link] = file;
        });

        return {
            records,
            files: validFiles,
            applications: BackupFile.countApplications(records),
            hasSkills: records.some(record => record.id === SkillListModel.GLOBAL_ID)
        };
    }

    /**
     * @param {object[]} records Datensätze.
     * @returns {number} Anzahl Bewerbungen (ohne die Liste der Kenntnisse und "Meine Angaben").
     */
    static countApplications(records) {
        return records.filter(record => record.id !== SkillListModel.GLOBAL_ID && record.id !== ProfileModel.ID).length;
    }

    /**
     * Ersetzt alte Links in den Bewerbungen durch die neuen (nach dem erneuten Upload).
     * @param {object[]} records Datensätze (werden geändert).
     * @param {Map<string, string>} links Alter Link -> neuer Link.
     */
    static relink(records, links) {
        const update = file => {
            if (file?.link && links.has(file.link)) file.link = links.get(file.link);
        };

        records.forEach(record => {
            const application = record?.application;
            if (!application) return;
            BackupFile.UPLOAD_FIELDS.forEach(field => update(application[field]));
            (application.resume ?? []).forEach(update);
            update(application.coverLetterDraft?.sourcesFile);
        });
    }

    /**
     * @param {Blob} blob Inhalt.
     * @returns {Promise<string>} Base64 ohne Präfix.
     */
    static async toBase64(blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let index = 0; index < bytes.length; index += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
        }
        return btoa(binary);
    }

    /**
     * @param {string} base64 Inhalt als Base64.
     * @returns {Blob}
     */
    static fromBase64(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
        return new Blob([bytes]);
    }
}
