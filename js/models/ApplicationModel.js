import { SourcesStorage } from "../ui/coverletter/SourcesStorage.js";
import { ApplicationStatusHistoryModel } from "./ApplicationStatusHistoryModel.js";
import { ApplicationHistoryModel } from "./ApplicationHistoryModel.js";
import { UploadFileModel } from "./UploadFileModel.js";

export class ApplicationModel {
    constructor() {
        this.status = "";
        this.appliedAt = "";
        // "portal", "email", "phone" oder "personal"
        this.channel = "";
        this.coverLetter = null;
        this.resume = [];
        this.emailCoverLetter = null;
        this.signature = "";
        // Freie Notizen zur Bewerbung (Detailansicht, Abschnitt Bewerbung)
        this.notes = "";
        // Anschreiben mit KI (Abschnitt "Anschreiben"): siehe CoverLetterDraft.empty()
        this.coverLetterDraft = null;
        this.statusHistory = [];
        this.history = [];
    }

    get data() {
        return {
            status: this.status,
            appliedAt: this.appliedAt,
            channel: this.channel,
            coverLetter: this.coverLetter ? this.coverLetter.data : null,
            resume: this.resume.map(file => file.data),
            emailCoverLetter: this.emailCoverLetter ? this.emailCoverLetter.data : null,
            signature: this.signature,
            notes: this.notes,
            coverLetterDraft: this.draftData(),
            statusHistory: this.statusHistory.map(entry => entry.data),
            history: this.history.map(entry => entry.data)
        };
    }

    /** Entwurf für den Datensatz: Texte und Brieftext entfallen, wenn sie in ihrer Datei gespeichert sind (SourcesStorage). */
    draftData() {
        if (!this.coverLetterDraft) return null;
        const draft = structuredClone(this.coverLetterDraft);
        return SourcesStorage.isStored(this.coverLetterDraft) ? SourcesStorage.strip(draft) : draft;
    }

    set data(raw) {
        if (!raw) return;

        this.status = raw.status ?? this.status;
        this.appliedAt = raw.appliedAt ?? this.appliedAt;
        this.channel = raw.channel ?? this.channel;
        this.signature = raw.signature ?? this.signature;
        this.notes = raw.notes ?? this.notes;
        if (raw.coverLetterDraft && typeof raw.coverLetterDraft === "object") this.coverLetterDraft = structuredClone(raw.coverLetterDraft);

        if (raw.coverLetter) {
            this.coverLetter = new UploadFileModel();
            this.coverLetter.data = raw.coverLetter;
        }

        if (raw.emailCoverLetter) {
            this.emailCoverLetter = new UploadFileModel();
            this.emailCoverLetter.data = raw.emailCoverLetter;
        }

        if (raw.resume && Array.isArray(raw.resume)) {
            this.resume = [];
            for (const rawFile of raw.resume) {
                const file = new UploadFileModel();
                file.data = rawFile;
                this.resume.push(file);
            }
        }

        if (raw.statusHistory && Array.isArray(raw.statusHistory)) {
            this.statusHistory = [];
            for (const rawEntry of raw.statusHistory) {
                const entry = new ApplicationStatusHistoryModel();
                entry.data = rawEntry;
                this.statusHistory.push(entry);
            }
        }

        if (raw.history && Array.isArray(raw.history)) {
            this.history = [];
            for (const rawEntry of raw.history) {
                const entry = new ApplicationHistoryModel();
                entry.data = rawEntry;
                this.history.push(entry);
            }
        }
    }

    addStatus(status, reason = "") {
        const entry = new ApplicationStatusHistoryModel();
        entry.date = new Date().toISOString();
        entry.status = status;
        entry.reason = reason;

        this.statusHistory.push(entry);
        this.status = status;
        return entry;
    }
}