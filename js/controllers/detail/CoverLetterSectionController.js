import { CoverLetterPrompt } from "../../ui/coverletter/CoverLetterPrompt.js";
import { CoverLetterHtml } from "../../ui/coverletter/CoverLetterHtml.js";
import { LetterPdf } from "../../ui/coverletter/LetterPdf.js";
import { ContactModel } from "../../models/ContactModel.js";
import { ProfileModel } from "../../models/ProfileModel.js";
import { ProfileStore } from "../../store/ProfileStore.js";
import { AiApi } from "../../api/AiApi.js";
import { DocumentApi } from "../../api/DocumentApi.js";
import { PdfText } from "../../io/PdfText.js";

/**
 * Logik des Bereichs "Anschreiben generieren": Entwurf anlegen und speichern, Auftrag bauen, KI fragen,
 * PDF-Texte lesen, Brief-PDF erzeugen. Die Anzeige macht CoverLetterSectionEvent.
 */
export class CoverLetterSectionController {
    // Eigene Schlüssel nur im Browser (nicht im Profil, nicht im Abgleich): je Anbieter ein Eintrag
    static KEY_STORAGE = { own: "bm-ai-own-key", openrouter: "bm-ai-openrouter-key" };
    static MODEL_STORAGE = "bm-ai-openrouter-model";
    static OPENROUTER_MODEL = "openrouter/free";

    constructor(repository) {
        this.repository = repository;
        this.profiles = new ProfileStore();
    }

    loadProfile() {
        return this.profiles.get();
    }

    saveProfile(profile) {
        return this.profiles.save(profile);
    }

    /**
     * Entwurf der Bewerbung; beim ersten Öffnen mit Vorschlägen für die Texte der Firma und der Anschrift.
     * @param {object} application Bewerbung (AppModel).
     * @returns {object} Entwurf (application.application.coverLetterDraft).
     */
    draft(application) {
        const app = application.application;
        if (!app.coverLetterDraft) {
            app.coverLetterDraft = {
                companyTexts: CoverLetterPrompt.companyTexts(application),
                documentIds: null,
                subject: "",
                html: "",
                recipient: this.recipient(application),
                attachments: "",
                wish: "",
                // Kurzes E-Mail-Anschreiben (für den Versand der Unterlagen) im selben Auftrag
                withEmail: true,
                email: null,
                createdAt: "",
                updatedAt: "",
                confirmedAt: ""
            };
        }
        const draft = app.coverLetterDraft;
        draft.companyTexts = Array.isArray(draft.companyTexts) ? draft.companyTexts : [];
        draft.recipient = Array.isArray(draft.recipient) ? draft.recipient : [];
        if (!draft.recipient.length) draft.recipient = this.recipient(application);
        if (typeof draft.withEmail !== "boolean") draft.withEmail = true;
        if (draft.email && typeof draft.email !== "object") draft.email = null;
        return draft;
    }

    /** Anschrift: Firma, Ansprechpartner, Straße, Ort (aus den Firmendaten). */
    recipient(application) {
        const raw = CoverLetterPrompt.contact(application);
        let contact = null;
        if (raw) {
            contact = new ContactModel();
            contact.data = raw;
        }
        const lines = application.company?.address?.lines?.(application.company, contact) ?? [];
        if (!lines.length && application.company?.name) lines.push(application.company.name);
        return lines.filter(line => line && line !== "Deutschland");
    }

    async saveDraft(application) {
        const draft = application.application.coverLetterDraft;
        if (draft) draft.updatedAt = new Date().toISOString();
        await this.repository.save(application);
    }

    /**
     * @param {object} application Bewerbung.
     * @param {object} profile ProfileModel.
     * @param {{revise?: boolean}} [options]
     * @returns {{system: string, prompt: string, full: string, truncated: boolean}} Auftrag.
     */
    task(application, profile, options = {}) {
        const draft = this.draft(application);
        return CoverLetterPrompt.build({
            app: application,
            profile,
            companyTexts: draft.companyTexts,
            documentTexts: profile.documentTexts.filter(entry => this.isDocumentSelected(draft, entry.id)),
            current: options.revise && draft.html ? CoverLetterHtml.toText(draft.html) : "",
            wish: draft.wish,
            withEmail: draft.withEmail,
            currentEmail: options.revise && draft.email?.text ? draft.email.text : ""
        });
    }

    isDocumentSelected(draft, id) {
        return !Array.isArray(draft.documentIds) || draft.documentIds.includes(id);
    }

    /**
     * Antwort der KI in den Entwurf übernehmen.
     * @returns {boolean} false, wenn die Antwort keinen Text enthielt.
     */
    applyAnswer(application, answer) {
        const draft = this.draft(application);
        const result = CoverLetterHtml.fromAnswer(answer);
        if (!result.html) return false;
        draft.html = result.html;
        if (result.subject) draft.subject = result.subject;
        else if (!draft.subject) draft.subject = this.defaultSubject(application);
        if (result.email) {
            draft.email = { subject: result.email.subject || draft.subject || this.defaultSubject(application), text: result.email.text };
        }
        draft.createdAt = new Date().toISOString();
        draft.confirmedAt = "";
        return true;
    }

    /** E-Mail-Adresse für die Bewerbung: Ansprechpartner, sonst Firma. */
    emailRecipient(application) {
        const contact = CoverLetterPrompt.contact(application);
        return String(contact?.email || application.company?.email || "").trim();
    }

    /** Fertiger Text der E-Mail: Text der KI, Grußformel der Vorlage, Name und Kontakt. */
    emailBody(profile, draft) {
        const signature = [profile.activeTemplate.closing, profile.name, profile.phone ? `Tel. ${profile.phone}` : "", profile.email].filter(Boolean);
        return `${String(draft.email?.text ?? "").trim()}\n\n${signature.join("\n")}`;
    }

    /** mailto-Link (Anhänge muss der Benutzer im Mailprogramm selbst anfügen). */
    mailto(application, profile, draft) {
        const subject = encodeURIComponent(draft.email?.subject || draft.subject || "");
        const body = encodeURIComponent(this.emailBody(profile, draft));
        return `mailto:${encodeURIComponent(this.emailRecipient(application)).replace(/%40/g, "@")}?subject=${subject}&body=${body}`;
    }

    defaultSubject(application) {
        const title = application.job?.title || "Ihre Stellenanzeige";
        const reference = application.job?.referenceNumber ? `, Kennziffer ${application.job.referenceNumber}` : "";
        return `Bewerbung als ${title}${reference}`;
    }

    static storage(name, value) {
        try {
            if (value === undefined) return localStorage.getItem(name) ?? "";
            if (value) localStorage.setItem(name, value);
            else localStorage.removeItem(name);
        } catch {
            // Speicher nicht verfügbar (privater Modus): gilt nur bis zum Neuladen
        }
        return value ?? "";
    }

    /** @param {"own"|"openrouter"} provider */
    ownKey(provider = "own") {
        return CoverLetterSectionController.storage(CoverLetterSectionController.KEY_STORAGE[provider] ?? CoverLetterSectionController.KEY_STORAGE.own);
    }

    setOwnKey(provider, key) {
        CoverLetterSectionController.storage(CoverLetterSectionController.KEY_STORAGE[provider] ?? CoverLetterSectionController.KEY_STORAGE.own, key || "");
    }

    openRouterModel() {
        return CoverLetterSectionController.storage(CoverLetterSectionController.MODEL_STORAGE) || CoverLetterSectionController.OPENROUTER_MODEL;
    }

    setOpenRouterModel(model) {
        const value = String(model ?? "").trim();
        CoverLetterSectionController.storage(CoverLetterSectionController.MODEL_STORAGE, value && value !== CoverLetterSectionController.OPENROUTER_MODEL ? value : "");
    }

    aiStatus() {
        return AiApi.status().catch(() => null);
    }

    /** @returns {Promise<{text: string, balanceCents?: number}>} */
    generate(task, mode) {
        if (mode === "service") return AiApi.coverLetter(task, mode);
        return AiApi.coverLetter(task, mode, this.ownKey(mode), mode === "openrouter" ? this.openRouterModel() : "");
    }

    /** Text aus einer PDF-Datei (Blob/File). */
    async pdfText(blob) {
        const result = await PdfText.extract(await blob.arrayBuffer());
        return result.text;
    }

    /** Text aus einer hochgeladenen Datei dieser Bewerbung. */
    async uploadText(link) {
        const blob = await DocumentApi.download(link);
        if (!blob) throw new Error("Die Datei ist nicht verfügbar.");
        return this.pdfText(blob);
    }

    /** PDF-Dateien dieser Bewerbung (für die Auswahl unter "Meine Unterlagen"). */
    uploads(application) {
        const app = application.application;
        return [...(app.resume ?? []), app.coverLetter, app.emailCoverLetter]
            .filter(file => file?.link && /\.pdf$/i.test(file.originalName || file.link))
            .map(file => ({ link: file.link, name: file.displayName || file.originalName || "PDF" }));
    }

    dateLine(profile, date = new Date()) {
        const day = date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
        return profile.city ? `${profile.city}, ${day}` : day;
    }

    /**
     * Brief als PDF.
     * @returns {Uint8Array} PDF.
     */
    pdf(application, profile, date = new Date()) {
        const draft = this.draft(application);
        const pdf = new LetterPdf().build({
            sender: { name: profile.name, street: profile.street, cityLine: profile.cityLine, phone: profile.phone, email: profile.email },
            recipient: draft.recipient,
            dateLine: this.dateLine(profile, date),
            subject: draft.subject,
            blocks: CoverLetterHtml.toBlocks(draft.html),
            signatureImage: profile.signatureImage,
            attachments: draft.attachments,
            closing: profile.activeTemplate.closing,
            style: this.style(profile)
        });
        return pdf.toBytes({ title: draft.subject || "Anschreiben", author: profile.name });
    }

    /** Gestaltung aus der aktiven Vorlage (Farbe als Hex). */
    style(profile) {
        const template = profile.activeTemplate;
        const accent = ProfileModel.ACCENTS.find(([id]) => id === template.accent)?.[2] ?? null;
        return { layout: template.layout, fontSize: template.fontSize, accent };
    }

    fileName(application) {
        const company = String(application.company?.name || "Bewerbung").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
        return `Anschreiben ${company}.pdf`;
    }

    /**
     * Unterschrift aus einem Bild: verkleinert, weißer Hintergrund, JPEG.
     * @param {File} file Bild.
     * @returns {Promise<string>} data-URL.
     */
    async signatureFromFile(file) {
        const url = URL.createObjectURL(file);
        try {
            const image = await new Promise((resolve, reject) => {
                const element = new Image();
                element.onload = () => resolve(element);
                element.onerror = () => reject(new Error("Das Bild konnte nicht gelesen werden."));
                element.src = url;
            });
            const scale = Math.min(1, 900 / image.naturalWidth, 300 / image.naturalHeight);
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            const context = canvas.getContext("2d");
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL("image/jpeg", 0.88);
        } finally {
            URL.revokeObjectURL(url);
        }
    }
}
