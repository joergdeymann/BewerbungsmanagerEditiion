import { CoverLetterPrompt } from "../../ui/coverletter/CoverLetterPrompt.js";
import { CoverLetterHtml } from "../../ui/coverletter/CoverLetterHtml.js";
import { LetterPdf } from "../../ui/coverletter/LetterPdf.js";
import { ContactModel } from "../../models/ContactModel.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { ProfileModel } from "../../models/ProfileModel.js";
import { ProfileStore } from "../../store/ProfileStore.js";
import { AiApi } from "../../api/AiApi.js";
import { DocumentApi } from "../../api/DocumentApi.js";
import { PdfText } from "../../io/PdfText.js";
import { CoverLetterSources } from "../../ui/coverletter/CoverLetterSources.js";
import { SkillCache } from "../../store/SkillCache.js";
import { ProfileFromText } from "../../ui/coverletter/ProfileFromText.js";
import { PersonalDataFilter } from "../../ui/coverletter/PersonalDataFilter.js";
import { LocationConstants } from "../../constants/LocationConstants.js";
import { SourcesStorage } from "../../ui/coverletter/SourcesStorage.js";

/**
 * Logik des Bereichs "Anschreiben generieren": Entwurf anlegen und speichern, Auftrag bauen, KI fragen,
 * PDF-Texte lesen, Brief-PDF erzeugen. Die Anzeige macht CoverLetterSectionEvent.
 */
export class CoverLetterSectionController {
    // Eigene Schlüssel nur im Browser (nicht im Profil, nicht im Abgleich): je Anbieter ein Eintrag
    static KEY_STORAGE = { own: "bm-ai-own-key", openrouter: "bm-ai-openrouter-key" };
    static MODEL_STORAGE = "bm-ai-openrouter-model";
    static SCAN_STORAGE = "bm-profile-scanned";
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
     * Entwurf der Bewerbung (application.application.coverLetterDraft); legt ihn beim ersten Öffnen an.
     * Ältere Entwürfe (companyTexts) werden übernommen: selbst eingefügte Texte werden zu eigenen Quellen.
     * @param {object} application Bewerbung (AppModel).
     * @returns {object} Entwurf.
     */
    draft(application) {
        const app = application.application;
        if (!app.coverLetterDraft) {
            app.coverLetterDraft = {
                sources: [],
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
        if (!Array.isArray(draft.sources)) {
            draft.sources = (draft.companyTexts ?? [])
                .filter(entry => entry && entry.auto === false && String(entry.text ?? "").trim())
                .map(entry => ({ ...CoverLetterSources.manual("company", entry.title || "Text der Firma", entry.text), on: entry.on !== false }));
        }
        delete draft.companyTexts;
        delete draft.documentIds;
        draft.recipient = CoverLetterSectionController.uniqueLines(Array.isArray(draft.recipient) ? draft.recipient : []);
        // Anschrift folgt den Firmendaten, solange sie nicht von Hand geändert wurde (recipientAuto = zuletzt erzeugt).
        // Ältere Entwürfe ohne Merker: mit Länderkürzel vor der PLZ ("D-49076") stammen sie von der App.
        const computed = this.recipient(application);
        const auto = typeof draft.recipientAuto === "string"
            ? JSON.stringify(draft.recipient) === draft.recipientAuto
            : draft.recipient.some(line => /^[A-Z]{1,3}-\d{4,5}\b/.test(line));
        if (!draft.recipient.length || auto) draft.recipient = computed;
        draft.recipientAuto = JSON.stringify(draft.recipient) === JSON.stringify(computed) ? JSON.stringify(computed) : (draft.recipientAuto ?? "");
        if (typeof draft.withEmail !== "boolean") draft.withEmail = true;
        if (draft.email && typeof draft.email !== "object") draft.email = null;
        return draft;
    }

    /**
     * Quellen auf den Stand bringen: Texte aus den Daten neu erzeugen, neue PDFs der Bewerbung lesen (im Browser),
     * persönliche Angaben herausfiltern.
     * @param {object} application Bewerbung.
     * @param {object} profile Meine Angaben (für den Filter).
     * @param {Function} [onProgress] Meldung je gelesener Datei.
     * Aus einem Lebenslauf werden leere Absenderangaben übernommen (vor dem Filtern, damit sie mit herausfallen).
     * @returns {Promise<{read: number, failed: string[], filled: string[]}>} Anzahl gelesener PDFs, Namen mit Fehler,
     *   übernommene Absenderangaben.
     */
    async refreshSources(application, profile, onProgress = () => {}) {
        const draft = this.draft(application);
        const uploads = profile.aiSources.documents === false ? [] : this.uploads(application);
        const { sources, missing } = CoverLetterSources.refresh(draft.sources, application, uploads, await this.skills());
        draft.sources = sources;
        const failed = [];
        const filled = [];
        let read = 0;
        for (const file of missing) {
            onProgress(file.name);
            let text = "";
            try {
                text = await this.uploadText(file.link);
            } catch {
                failed.push(file.name);
            }
            filled.push(...await this.fillProfile(profile, text, file.name));
            draft.sources.push(CoverLetterSources.fromUpload(file, text, profile));
            read++;
        }
        filled.push(...await this.scanUploads(application, profile, missing.map(file => file.id), onProgress));
        return { read, failed, filled: [...new Set(filled)] };
    }

    /**
     * Fehlen noch Absenderangaben, werden bereits gelesene PDFs der Bewerbung (höchstens 5) einmal je Sitzung erneut
     * gelesen; ausgewertet wird nur, was nach einem Lebenslauf aussieht (z.B. nach einem Update der Erkennung). Werden Angaben übernommen, filtert die App die Texte dieser
     * Unterlagen gleich neu, damit die übernommenen Angaben nicht an die KI gehen.
     * @param {string[]} skip Datei-IDs, die gerade schon gelesen wurden.
     * @returns {Promise<string[]>} Übernommene Felder.
     */
    async scanUploads(application, profile, skip = [], onProgress = () => {}) {
        const empty = ["firstname", "lastname", "street", "zip", "city", "phone", "email"].some(key => !String(profile[key] ?? "").trim());
        if (!empty) return [];
        let scanned = [];
        try {
            scanned = JSON.parse(sessionStorage.getItem(CoverLetterSectionController.SCAN_STORAGE) ?? "[]") || [];
        } catch {
            scanned = [];
        }
        const files = this.uploads(application)
            .filter(file => !skip.includes(file.id) && !scanned.includes(file.id))
            .slice(0, 5);
        const filled = [];
        for (const file of files) {
            scanned.push(file.id);
            onProgress(file.name);
            let text = "";
            try {
                text = await this.uploadText(file.link);
            } catch {
                continue;
            }
            const found = await this.fillProfile(profile, text, file.name);
            if (!found.length) continue;
            filled.push(...found);
            const draft = this.draft(application);
            draft.sources.forEach(source => {
                if (source.type !== "upload") return;
                if (source.fileId === file.id) source.generated = PersonalDataFilter.user(text, profile);
                else source.generated = PersonalDataFilter.user(source.generated, profile);
                if (typeof source.edited === "string") source.edited = PersonalDataFilter.user(source.edited, profile);
            });
        }
        try {
            sessionStorage.setItem(CoverLetterSectionController.SCAN_STORAGE, JSON.stringify(scanned.slice(-200)));
        } catch {
            // ohne Speicher wird beim nächsten Öffnen erneut gelesen
        }
        return filled;
    }

    /** Bezeichnungen der Unterlagen an umbenannte Dateien anpassen (ohne PDFs zu lesen). @returns {boolean} geändert */
    updateUploadTitles(application) {
        return CoverLetterSources.updateTitles(this.draft(application).sources, this.uploads(application));
    }

    /** Meine Kenntnisse (gleicher Speicher wie die Bewerbungen). */
    async skills() {
        try {
            const cache = new SkillCache();
            await cache.load();
            return cache.getAll();
        } catch {
            return [];
        }
    }

    /**
     * Leere Absenderangaben aus einem Lebenslauf übernehmen und speichern (im Browser, nichts geht an die KI).
     * @returns {Promise<string[]>} Beschriftungen der übernommenen Felder.
     */
    async fillProfile(profile, text, fileName) {
        if (!String(text ?? "").trim() || !ProfileFromText.isResume(text, fileName)) return [];
        const filled = ProfileFromText.fill(profile, ProfileFromText.extract(text));
        if (filled.length) await this.saveProfile(profile);
        return filled;
    }

    /** Quellen neu aus den Daten bzw. PDFs erzeugen (eigene Änderungen an diesen Texten gehen verloren). */
    async regenerateSources(application, profile, kind) {
        const draft = this.draft(application);
        draft.sources = draft.sources.filter(source => source.type === "manual" || source.kind !== kind);
        if (kind === "company") draft.sources.forEach(source => { if (source.kind === "company" && source.type !== "manual") source.edited = null; });
        return this.refreshSources(application, profile);
    }

    /** Selbst eingefügter oder aus einer PDF vom Rechner gelesener Text - ebenfalls gefiltert. */
    addManual(application, profile, kind, title, text) {
        const filter = kind === "user" ? value => PersonalDataFilter.user(value, profile) : value => PersonalDataFilter.company(value, application);
        const source = CoverLetterSources.manual(kind, title, text, text ? filter : null);
        this.draft(application).sources.push(source);
        return source;
    }

    /** Quellen, die an die KI gehen. */
    activeSources(application, profile) {
        return CoverLetterSources.active(this.draft(application).sources, profile.aiSources);
    }

    /** Anschrift: Firma, Ansprechpartner, Straße, Ort (aus den Firmendaten). */
    recipient(application) {
        const raw = CoverLetterPrompt.contact(application);
        let contact = null;
        if (raw) {
            contact = new ContactModel();
            contact.data = raw;
        }
        const address = application.company?.address;
        const lines = address?.lines?.(application.company, contact) ?? [];
        // Inland (DIN 5008): PLZ ohne Länderkürzel ("49076 Osnabrück" statt "D-49076 Osnabrück"), ohne Land
        const country = LocationConstants.countryOf(address?.city?.country) || LocationConstants.countryOf(address?.city?.zipCountry);
        const domestic = !country || country === LocationConstants.DEFAULT_COUNTRY;
        const cityText = address?.city?.text;
        if (domestic && cityText) {
            const plain = `${address.city.zip ?? ""} ${address.city.city ?? ""}`.trim();
            const index = lines.indexOf(cityText);
            if (index >= 0) lines[index] = plain;
        }
        if (!lines.length && application.company?.name) lines.push(application.company.name);
        return CoverLetterSectionController.uniqueLines(lines.filter(line => line && !(domestic && LocationConstants.countryOf(line))));
    }

    /** Doppelte Zeilen der Anschrift entfernen (z.B. Firmenname zweimal, Ansprechpartner = Firma). */
    static uniqueLines(lines) {
        const seen = new Set();
        return (lines ?? []).filter(line => {
            const key = String(line ?? "").trim().toLowerCase().replace(/\s+/g, " ");
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    async saveDraft(application) {
        const draft = application.application.coverLetterDraft;
        if (!draft) {
            await this.repository.save(application);
            return;
        }
        draft.updatedAt = new Date().toISOString();
        // Zuerst im Gerät sichern (enthält den Inhalt, solange die Datei nicht aktuell ist), dann die Datei schreiben
        // und den Datensatz ohne Inhalt speichern
        const stored = SourcesStorage.isStored(draft);
        if (!stored) await this.repository.save(application);
        await this.storeSources(application);
        if (stored || SourcesStorage.isStored(draft)) await this.repository.save(application);
    }

    /**
     * Inhalt des Entwurfs (KI-Texte, Brieftext, E-Mail ...) aus seiner Datei laden (verschlüsselt auf dem Server, Link
     * im Entwurf). Ältere Entwürfe haben den Inhalt noch im Datensatz - er wandert beim nächsten Speichern in die Datei.
     * @returns {Promise<boolean>} true, wenn der Inhalt geladen wurde.
     */
    async loadSources(application) {
        const draft = this.draft(application);
        const link = draft.sourcesFile?.link;
        if (!link) return false;
        if (draft[SourcesStorage.SAVED] !== undefined) return true;
        // Konnte die Datei zuletzt nicht geschrieben werden, ist der Inhalt im Datensatz neuer
        if (draft.sourcesPending) return false;
        const exists = await this.fileExists(link);
        if (exists === false) {
            // Datei gelöscht: Texte neu erzeugen, beim Speichern neue Datei anlegen
            draft.sourcesFile = null;
            return false;
        }
        const blob = exists ? await DocumentApi.download(link) : null;
        const content = blob ? SourcesStorage.parse(await blob.text()) : null;
        if (!content) {
            // Server nicht erreichbar oder Datei unlesbar: Datei nicht überschreiben, Inhalt bleibt im Datensatz
            draft[SourcesStorage.BLOCKED] = true;
            return false;
        }
        // Ältere Datei (nur Texte): Brieftext usw. aus dem Datensatz übernehmen
        Object.entries(content).forEach(([key, value]) => {
            draft[key] = value;
        });
        delete draft[SourcesStorage.BLOCKED];
        // Fehlt in der Datei etwas (ältere Fassung), gilt sie als nicht aktuell und wird beim Speichern ergänzt
        const complete = Object.keys(SourcesStorage.CONTENT_KEYS).every(key => key in content);
        SourcesStorage.markStored(draft, complete ? SourcesStorage.serialize(draft) : "");
        return true;
    }

    /** @returns {Promise<boolean|null>} true/false = Datei vorhanden/nicht; null = Server nicht erreichbar. */
    async fileExists(link) {
        try {
            const response = await fetch(`/api/document-exists?link=${encodeURIComponent(link)}`);
            if (!response.ok) return null;
            return Boolean((await response.json())?.exists);
        } catch {
            return null;
        }
    }

    /**
     * KI-Texte in ihre Datei schreiben, wenn sie sich geändert haben (nacheinander, nie zwei Dateien gleichzeitig).
     * Schlägt das fehl, bleiben sie im Datensatz (ApplicationModel lässt sie nur weg, wenn die Datei aktuell ist).
     */
    storeSources(application) {
        const run = async () => {
            const draft = this.draft(application);
            if (draft[SourcesStorage.BLOCKED]) return;
            const content = SourcesStorage.serialize(draft);
            if (draft.sourcesFile?.link && draft[SourcesStorage.SAVED] === content) return;
            const blob = new Blob([content], { type: "text/plain" });
            try {
                let stored = false;
                if (draft.sourcesFile?.link) stored = await DocumentApi.replace(draft.sourcesFile.link, blob);
                if (!stored) {
                    const result = await DocumentApi.upload(blob, SourcesStorage.FILE_NAME);
                    draft.sourcesFile = { link: result.link, originalName: result.originalName || SourcesStorage.FILE_NAME };
                }
                SourcesStorage.markStored(draft, content);
                delete draft.sourcesPending;
            } catch {
                // offline / Speicher voll: Texte bleiben im Datensatz und gelten beim nächsten Laden
                draft.sourcesPending = true;
            }
        };
        this.storing = (this.storing ?? Promise.resolve()).then(run, run);
        return this.storing;
    }

    /**
     * @param {object} application Bewerbung.
     * @param {object} profile ProfileModel.
     * @param {{revise?: boolean}} [options]
     * @returns {{system: string, prompt: string, full: string, truncated: boolean}} Auftrag.
     */
    task(application, profile, options = {}) {
        const draft = this.draft(application);
        this.updateUploadTitles(application);
        const withoutSalutation = text => CoverLetterHtml.withoutSalutation(String(text ?? "").split(/\n\s*\n/)).join("\n\n");
        return CoverLetterPrompt.build({
            app: application,
            profile,
            sources: this.activeSources(application, profile),
            current: options.revise && draft.html ? withoutSalutation(CoverLetterHtml.toText(draft.html)) : "",
            wish: draft.wish,
            withEmail: draft.withEmail,
            currentEmail: options.revise && draft.email?.text ? withoutSalutation(draft.email.text) : ""
        });
    }

    /** Anrede mit dem Ansprechpartner der Bewerbung (setzt die App selbst ein). */
    salutation(application) {
        return CoverLetterPrompt.salutation(CoverLetterPrompt.contact(application));
    }

    /**
     * Antwort der KI in den Entwurf übernehmen.
     * @returns {boolean} false, wenn die Antwort keinen Text enthielt.
     */
    applyAnswer(application, answer) {
        const draft = this.draft(application);
        const result = CoverLetterHtml.fromAnswer(answer);
        if (!result.html) return false;
        const salutation = this.salutation(application);
        draft.html = `<p>${HtmlUtils.escape(salutation)}</p>${result.html}`;
        if (result.subject) draft.subject = result.subject;
        else if (!draft.subject) draft.subject = this.defaultSubject(application);
        if (result.email) {
            draft.email = { subject: result.email.subject || draft.subject || this.defaultSubject(application), text: `${salutation}\n\n${result.email.text}` };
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

    /** Hochgeladene PDFs der Bewerbung (Lebenslauf und weitere Unterlagen; nicht das Anschreiben selbst). */
    uploads(application) {
        const app = application.application;
        return (app.resume ?? [])
            .filter(file => file?.link && /\.pdf$/i.test(file.originalName || file.name || file.link))
            .map(file => ({ id: file.id || file.link, link: file.link, name: file.displayName || file.originalName || "PDF" }));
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
        return `Anschreiben ${this.companyFilePart(application)}.pdf`;
    }

    /** Dateiname der E-Mail (Textdatei unter Dokumente → Email-Anschreiben). */
    emailFileName(application) {
        return `E-Mail-Anschreiben ${this.companyFilePart(application)}.txt`;
    }

    companyFilePart(application) {
        return String(application.company?.name || "Bewerbung").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    }

    /** E-Mail als Text zum Kopieren: Betreff, Leerzeile, Text mit Grußformel und Name. */
    emailText(profile, draft) {
        const subject = draft.email?.subject || draft.subject || "";
        return `${subject ? `Betreff: ${subject}\n\n` : ""}${this.emailBody(profile, draft)}\n`;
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
