import { CoverLetterSectionController } from "../../controllers/detail/CoverLetterSectionController.js";
import { DocumentsSectionController } from "../../controllers/detail/DocumentsSectionController.js";
import { CoverLetterTemplate } from "../../templates/detail/CoverLetterTemplate.js";
import { CoverLetterPrompt } from "../../ui/coverletter/CoverLetterPrompt.js";
import { CoverLetterHtml } from "../../ui/coverletter/CoverLetterHtml.js";
import { ProfileModel } from "../../models/ProfileModel.js";
import { InfoPrompt } from "../../views/windows/InfoPrompt.js";
import { VerifyPrompt } from "../../views/windows/VerifyPrompt.js";
import { Toast } from "../../views/windows/Toast.js";
import { FormatUtils } from "../../utils/FormatUtils.js";
import { SpellCheck } from "../../ui/coverletter/SpellCheck.js";

/**
 * Bereich "Anschreiben generieren" unter "Bewerbung & Ausgabe": Ereignisse und Anzeige.
 * Eingaben werden ohne Neuzeichnen gespeichert (verzögert), damit der Cursor bleibt; Kopfzeilen der Schritte,
 * Briefansicht und Auftrag werden dabei an Ort und Stelle aktualisiert.
 */
export class CoverLetterSectionEvent {

    constructor(repository) {
        this.controller = new CoverLetterSectionController(repository);
        this.documents = new DocumentsSectionController(repository);
        this.template = new CoverLetterTemplate();
        this.open = null;
        this.expanded = new Set();
        this.revise = true;
        this.answer = "";
        this.busy = false;
        this.timers = {};
        // Rechtschreibprüfung: { busy, error, matches, checkedText, changed }
        this.check = null;
    }

    /**
     * @param {ParentNode} root Bereich der Detailansicht.
     * @param {object} application Bewerbung (AppModel).
     * @param {Function} onUpdate Zeichnet den ganzen Abschnitt neu (nach dem Speichern als Anschreiben).
     */
    async bind(root, application, onUpdate) {
        const container = root.querySelector("#coverLetterGenerator");
        if (!container) return;
        this.container = container;
        this.application = application;
        this.onUpdate = onUpdate;
        this.profile = await this.controller.loadProfile();
        this.draft = this.controller.draft(application);
        this.draft.html = this.sanitize(this.draft.html);
        this.aiStatus = null;
        if (!this.open) {
            this.open = new Set();
            if (this.profile.missing().length) this.open.add("sender");
            this.open.add(this.draft.html ? "edit" : "create");
        }
        this.render();
        this.listen(container);
        this.controller.aiStatus().then(status => {
            this.aiStatus = status;
            // Option "KI des Bewerbungsmanagers" erscheint erst, wenn sie eingerichtet ist
            if (this.container === container && (status?.serviceAvailable || this.profile.aiMode === "service")) this.render();
            else this.refreshLight();
        });
    }

    /** Gespeichertes HTML erneut auf die erlaubten Elemente beschränken. */
    sanitize(html) {
        if (!html) return "";
        const template = document.createElement("template");
        template.innerHTML = html;
        return CoverLetterHtml.sanitize(template.content);
    }

    state() {
        const task = this.controller.task(this.application, this.profile, { revise: this.revise });
        this.task = task;
        return {
            profile: this.profile,
            draft: this.draft,
            open: this.open,
            aiStatus: this.aiStatus,
            ownKeys: { own: this.controller.ownKey("own"), openrouter: this.controller.ownKey("openrouter") },
            openRouterModel: this.controller.openRouterModel(),
            revise: this.revise,
            answer: this.answer,
            busy: this.busy,
            uploads: this.controller.uploads(this.application),
            emailTo: this.controller.emailRecipient(this.application),
            check: this.check,
            promptText: task.full,
            promptLength: task.full.length,
            truncated: task.truncated,
            dateLine: this.controller.dateLine(this.profile),
            isDocumentSelected: id => this.controller.isDocumentSelected(this.draft, id),
            formatDate: value => FormatUtils.toGermanDate(String(value).slice(0, 10)),
            formatTime: value => new Date(value).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
        };
    }

    render() {
        const container = this.container;
        const scroll = container.closest(".page-scroll") ?? document.scrollingElement;
        const top = scroll?.scrollTop;
        container.innerHTML = this.template.render(this.state());
        this.expanded.forEach(id => {
            const row = [...container.querySelectorAll("[data-text-id]")].find(element => element.dataset.textId === id);
            if (!row) return;
            row.querySelector("[data-cl-text]").hidden = false;
            row.querySelector('[data-cl-action="text-edit"]')?.setAttribute("aria-expanded", "true");
        });
        if (scroll && top !== undefined) scroll.scrollTop = top;
        this.updateCheckState(false);
    }

    /** Kopfzeilen, Zähler, Auftrag und Briefansicht aktualisieren, ohne Eingabefelder zu ersetzen. */
    refreshLight() {
        const container = this.container;
        if (!container) return;
        const temp = document.createElement("div");
        temp.innerHTML = this.template.render(this.state());
        temp.querySelectorAll("details[data-step]").forEach(step => {
            const target = container.querySelector(`details[data-step="${step.dataset.step}"] .cover-letter__step-state`);
            if (target) target.innerHTML = step.querySelector(".cover-letter__step-state").innerHTML;
        });
        const prompt = container.querySelector("[data-cl-prompt]");
        if (prompt) {
            prompt.value = this.task.full;
            prompt.closest("details").querySelector("summary").textContent = `Auftrag an die KI ansehen (${this.task.full.length.toLocaleString("de-DE")} Zeichen)`;
        }
        ["recipient", "subject", "attachments"].forEach(name => {
            const target = container.querySelector(`[data-cl-preview="${name}"]`);
            const source = temp.querySelector(`[data-cl-preview="${name}"]`);
            if (target && source) target.innerHTML = source.innerHTML;
        });
        const head = container.querySelector(".letter-page__head");
        const sourceHead = temp.querySelector(".letter-page__head");
        if (head && sourceHead) head.innerHTML = sourceHead.innerHTML;
        const returnLine = container.querySelector(".letter-page__return");
        const sourceReturn = temp.querySelector(".letter-page__return");
        if (returnLine && sourceReturn) returnLine.innerHTML = sourceReturn.innerHTML;
        this.updateCheckState();
        const service = container.querySelector("[data-cl-service]");
        if (service) service.textContent = this.template.serviceText(this.aiStatus);
        const date = container.querySelector(".letter-page__date");
        if (date) date.textContent = this.controller.dateLine(this.profile);
    }

    later(name, task, delay = 700) {
        clearTimeout(this.timers[name]);
        this.timers[name] = setTimeout(task, delay);
    }

    saveProfileLater() {
        this.later("profile", () => this.controller.saveProfile(this.profile));
    }

    saveDraftLater() {
        this.later("draft", async () => {
            await this.controller.saveDraft(this.application);
            const saved = this.container.querySelector("[data-cl-saved]");
            if (saved) saved.textContent = `gespeichert ${new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
        }, 900);
    }

    /** Ausstehendes Speichern sofort ausführen (vor PDF, KI und Verlassen). */
    async flush() {
        const editor = this.container.querySelector("[data-cl-editor]");
        if (editor) this.draft.html = CoverLetterHtml.sanitize(editor);
        clearTimeout(this.timers.profile);
        clearTimeout(this.timers.draft);
        await this.controller.saveProfile(this.profile);
        await this.controller.saveDraft(this.application);
    }

    listen(container) {
        container.addEventListener("toggle", event => {
            const step = event.target.closest?.("details[data-step]");
            if (!step || event.target !== step) return;
            if (step.open) this.open.add(step.dataset.step);
            else this.open.delete(step.dataset.step);
        }, true);

        container.addEventListener("input", event => this.onInput(event));
        container.addEventListener("change", event => this.onChange(event));
        container.addEventListener("click", event => this.onClick(event));
        container.addEventListener("paste", event => {
            if (!event.target.closest?.("[data-cl-editor]")) return;
            // Nur Text einfügen (keine fremden Formate aus Word oder Webseiten)
            event.preventDefault();
            const text = event.clipboardData?.getData("text/plain") ?? "";
            document.execCommand("insertText", false, text);
        });
        container.addEventListener("focusout", event => {
            if (event.target.closest?.("[data-cl-editor]")) {
                this.draft.html = CoverLetterHtml.sanitize(event.target.closest("[data-cl-editor]"));
                this.saveDraftLater();
            }
        });
    }

    /** Eintrag (Text der Firma oder eigene Unterlage) zu einer Zeile. */
    entry(row) {
        const list = row.dataset.textKind === "company" ? this.draft.companyTexts : this.profile.documentTexts;
        return list.find(entry => entry.id === row.dataset.textId) ?? null;
    }

    saveEntryKind(kind) {
        if (kind === "company") this.saveDraftLater();
        else this.saveProfileLater();
    }

    onInput(event) {
        const target = event.target;
        if (target.dataset.templateField && target.tagName !== "SELECT") {
            const template = this.profile.activeTemplate;
            template[target.dataset.templateField] = target.value;
            this.saveProfileLater();
            this.later("light", () => this.refreshLight(), 250);
            return;
        }
        if (target.matches("[data-cl-model]")) {
            this.controller.setOpenRouterModel(target.value);
            return;
        }
        if (target.dataset.profileField) {
            this.profile[target.dataset.profileField] = target.value;
            this.saveProfileLater();
            this.later("light", () => this.refreshLight(), 250);
            return;
        }
        if (target.dataset.draftEmail) {
            this.draft.email = { ...(this.draft.email ?? {}), [target.dataset.draftEmail]: target.value };
            this.saveDraftLater();
            this.later("light", () => this.refreshLight(), 400);
            return;
        }
        if (target.dataset.draftField) {
            const name = target.dataset.draftField;
            this.draft[name] = name === "recipient" ? target.value.split("\n").map(line => line.trim()).filter(Boolean) : target.value;
            this.saveDraftLater();
            this.later("light", () => this.refreshLight(), 250);
            return;
        }
        const row = target.closest("[data-text-id]");
        if (row && (target.matches("[data-cl-title]") || target.matches("[data-cl-text]"))) {
            const entry = this.entry(row);
            if (!entry) return;
            if (target.matches("[data-cl-title]")) entry.title = target.value;
            else {
                entry.text = target.value;
                row.querySelector("[data-cl-count]").textContent = `${target.value.length.toLocaleString("de-DE")} Zeichen`;
            }
            if (row.dataset.textKind === "company") entry.auto = false;
            this.saveEntryKind(row.dataset.textKind);
            this.later("light", () => this.refreshLight(), 400);
            return;
        }
        if (target.matches("[data-cl-answer]")) {
            this.answer = target.value;
            return;
        }
        if (target.closest("[data-cl-editor]")) {
            this.later("editor", () => {
                const editor = this.container.querySelector("[data-cl-editor]");
                if (!editor) return;
                this.draft.html = CoverLetterHtml.sanitize(editor);
                this.draft.confirmedAt = "";
                this.saveDraftLater();
                this.refreshLight();
            }, 600);
        }
    }

    async onChange(event) {
        const target = event.target;
        if (target.dataset.templateField === "name") {
            const option = this.container.querySelector(`[data-cl-template-select] option[value="${CSS.escape(this.profile.activeTemplate.id)}"]`);
            if (option) option.textContent = target.value || "Vorlage";
            return;
        }
        if (target.matches("[data-cl-template-select]")) {
            this.profile.activeTemplateId = target.value;
            await this.controller.saveProfile(this.profile);
            this.render();
            return;
        }
        if (target.name === "coverLetterLayout" || (target.dataset.templateField && target.tagName === "SELECT")) {
            const template = this.profile.activeTemplate;
            if (target.name === "coverLetterLayout") template.layout = target.value;
            else template[target.dataset.templateField] = target.dataset.templateField === "fontSize" ? Number(target.value) : target.value;
            await this.controller.saveProfile(this.profile);
            this.render();
            return;
        }
        if (target.name === "coverLetterMode") {
            this.profile.aiMode = target.value;
            await this.controller.saveProfile(this.profile);
            this.render();
            return;
        }
        if (target.matches("[data-cl-with-email]")) {
            this.draft.withEmail = target.checked;
            await this.controller.saveDraft(this.application);
            this.render();
            return;
        }
        if (target.matches("[data-cl-revise]")) {
            this.revise = target.checked;
            this.refreshLight();
            return;
        }
        if (target.matches("[data-cl-toggle]")) {
            const row = target.closest("[data-text-id]");
            if (row.dataset.textKind === "company") {
                const entry = this.entry(row);
                if (entry) entry.on = target.checked;
                this.saveDraftLater();
            } else {
                const all = this.profile.documentTexts.map(entry => entry.id);
                const selected = new Set(all.filter(id => this.controller.isDocumentSelected(this.draft, id)));
                if (target.checked) selected.add(row.dataset.textId);
                else selected.delete(row.dataset.textId);
                this.draft.documentIds = all.filter(id => selected.has(id));
                this.saveDraftLater();
            }
            this.refreshLight();
            return;
        }
        if (target.id === "coverLetterSignatureFile" && target.files?.[0]) {
            try {
                this.profile.signatureImage = await this.controller.signatureFromFile(target.files[0]);
                await this.controller.saveProfile(this.profile);
                this.render();
            } catch (error) {
                await new InfoPrompt().show(error.message, "Unterschrift");
            }
            return;
        }
        if ((target.id === "coverLetterCompanyPdf" || target.id === "coverLetterDocumentPdf") && target.files?.length) {
            const kind = target.id === "coverLetterCompanyPdf" ? "company" : "document";
            for (const file of [...target.files]) {
                await this.addFromPdf(kind, file.name, () => this.controller.pdfText(file));
            }
            return;
        }
        if (target.matches("[data-cl-upload-select]") && target.value) {
            const option = target.selectedOptions[0];
            await this.addFromPdf("document", option.textContent, () => this.controller.uploadText(target.value));
        }
    }

    /** Text aus einer PDF lesen und als neuen Eintrag anlegen (aufgeklappt zum Prüfen). */
    async addFromPdf(kind, name, read) {
        Toast.show("PDF wird gelesen ...", "info");
        let text = "";
        try {
            text = await read();
        } catch (error) {
            await new InfoPrompt().show(error.message || "Die PDF konnte nicht gelesen werden.", "PDF lesen");
            return;
        }
        if (!text.trim()) {
            await new InfoPrompt().show("In dieser PDF steht kein lesbarer Text - vermutlich ein eingescanntes Bild. Bitte den Text abtippen oder aus der Originaldatei (z.B. Word) kopieren und mit \"+ Text einfügen\" übernehmen.", "Kein Text gefunden");
            return;
        }
        const title = String(name).replace(/\.pdf$/i, "");
        const entry = { id: CoverLetterPrompt.id(), title, text: CoverLetterPrompt.clean(text), source: "pdf" };
        if (kind === "company") {
            this.draft.companyTexts.push({ ...entry, on: true, auto: false });
            await this.controller.saveDraft(this.application);
        } else {
            this.profile.documentTexts.push(entry);
            if (Array.isArray(this.draft.documentIds)) this.draft.documentIds.push(entry.id);
            await this.controller.saveProfile(this.profile);
            await this.controller.saveDraft(this.application);
        }
        this.expanded.add(entry.id);
        this.open.add(kind === "company" ? "company" : "documents");
        this.render();
        Toast.show(`Text übernommen (${entry.text.length.toLocaleString("de-DE")} Zeichen) - bitte kurz prüfen.`, "success");
    }

    async onClick(event) {
        const fix = event.target.closest("[data-cl-fix]");
        if (fix) {
            this.applyFix(fix.dataset.clFix, Number(fix.dataset.fixIndex));
            return;
        }
        const ignore = event.target.closest("[data-cl-ignore]");
        if (ignore && this.check?.matches) {
            this.check.matches = this.check.matches.filter(match => match.key !== ignore.dataset.clIgnore);
            this.drawCheck();
            return;
        }
        const format = event.target.closest("[data-cl-format]");
        if (format) {
            const editor = this.container.querySelector("[data-cl-editor]");
            editor?.focus();
            document.execCommand(format.dataset.clFormat, false);
            return;
        }
        const button = event.target.closest("[data-cl-action]");
        if (!button || button.disabled) return;
        const action = button.dataset.clAction;
        const row = button.closest("[data-text-id]");

        switch (action) {
            case "signature-pick":
                this.container.querySelector("#coverLetterSignatureFile")?.click();
                break;
            case "signature-remove":
                this.profile.signatureImage = "";
                await this.controller.saveProfile(this.profile);
                this.render();
                break;
            case "text-edit": {
                const area = row.querySelector("[data-cl-text]");
                area.hidden = !area.hidden;
                button.setAttribute("aria-expanded", String(!area.hidden));
                if (area.hidden) this.expanded.delete(row.dataset.textId);
                else {
                    this.expanded.add(row.dataset.textId);
                    area.focus();
                }
                break;
            }
            case "text-remove":
                await this.removeEntry(row);
                break;
            case "company-add":
            case "document-add":
                await this.addEmpty(action === "company-add" ? "company" : "document");
                break;
            case "company-pdf":
                this.container.querySelector("#coverLetterCompanyPdf")?.click();
                break;
            case "document-pdf":
                this.container.querySelector("#coverLetterDocumentPdf")?.click();
                break;
            case "company-reload":
                await this.reloadSuggestions();
                break;
            case "rules-reset":
                this.profile.activeTemplate.rules = ProfileModel.DEFAULT_RULES;
                await this.controller.saveProfile(this.profile);
                this.render();
                break;
            case "template-new":
            case "template-copy": {
                const base = action === "template-copy" ? this.profile.activeTemplate : {};
                const template = ProfileModel.template({ ...base, id: "", name: action === "template-copy" ? `${base.name} (Kopie)` : "Neue Vorlage" });
                this.profile.templates.push(template);
                this.profile.activeTemplateId = template.id;
                await this.controller.saveProfile(this.profile);
                this.render();
                this.container.querySelector('[data-template-field="name"]')?.select();
                break;
            }
            case "template-remove": {
                if (this.profile.templates.length < 2) return;
                const template = this.profile.activeTemplate;
                const confirmed = await new VerifyPrompt().show(template.name, "Vorlage löschen?");
                if (!confirmed) return;
                this.profile.templates = this.profile.templates.filter(item => item.id !== template.id);
                this.profile.activeTemplateId = this.profile.templates[0].id;
                await this.controller.saveProfile(this.profile);
                this.render();
                break;
            }
            case "credit-topup":
                await this.flush();
                try {
                    sessionStorage.setItem("bm-account-area", "guthaben");
                } catch {
                    // ohne Speicher öffnet die Kontoseite den zuletzt gewählten Bereich
                }
                location.hash = "#/konto";
                break;
            case "copy-prompt":
                await this.copyPrompt();
                break;
            case "apply-answer":
                await this.applyAnswer(this.answer);
                break;
            case "key-save": {
                const value = this.container.querySelector("[data-cl-key]")?.value.trim() ?? "";
                if (!value) return;
                this.controller.setOwnKey(this.profile.aiMode, value);
                this.render();
                Toast.show("Schlüssel in diesem Browser gespeichert.", "success");
                break;
            }
            case "key-remove":
                this.controller.setOwnKey(this.profile.aiMode, "");
                this.render();
                break;
            case "generate":
                await this.generate();
                break;
            case "email-copy": {
                await this.flush();
                const text = `Betreff: ${this.draft.email?.subject ?? ""}\n\n${this.controller.emailBody(this.profile, this.draft)}`;
                try {
                    await navigator.clipboard.writeText(text);
                    Toast.show("E-Mail-Text kopiert.", "success");
                } catch {
                    await new InfoPrompt().show("Kopieren ging nicht automatisch. Bitte den Text markieren und kopieren.", "Kopieren");
                }
                break;
            }
            case "email-open":
                await this.flush();
                location.href = this.controller.mailto(this.application, this.profile, this.draft);
                break;
            case "spellcheck":
                await this.runCheck();
                break;
            case "pdf-download":
                await this.showPdf();
                break;
            case "confirm":
                await this.confirm();
                break;
            default:
                break;
        }
    }

    // ---------- Rechtschreibprüfung ----------

    /** Absätze des Brieftextes im Editor (in Reihenfolge). */
    bodyBlocks() {
        const editor = this.container.querySelector("[data-cl-editor]");
        return editor ? [...editor.querySelectorAll("p, li")].filter(element => !element.querySelector("p, li")) : [];
    }

    /** Zu prüfende Bereiche mit aktuellem Text. */
    segments() {
        const email = this.draft.email;
        return [
            { id: "subject", label: "Betreff", text: this.draft.subject ?? "" },
            { id: "body", label: "Anschreiben", text: this.bodyBlocks().map(block => block.textContent).join(SpellCheck.SEPARATOR) },
            ...(email ? [
                { id: "emailSubject", label: "E-Mail-Betreff", text: email.subject ?? "" },
                { id: "emailText", label: "E-Mail", text: email.text ?? "" }
            ] : [])
        ];
    }

    segmentText(id) {
        return this.segments().find(segment => segment.id === id)?.text ?? "";
    }

    async runCheck() {
        if (!this.container.querySelector("[data-cl-editor]")) return;
        await this.flush();
        const joined = SpellCheck.join(this.segments());
        if (!joined.text.trim()) return;
        this.check = { busy: true };
        this.drawCheck();
        try {
            const matches = await SpellCheck.check(joined.text, { own: !!this.aiStatus?.spellCheckOwn });
            this.check = { matches: SpellCheck.split(matches, joined), checkedText: joined.text, changed: false };
        } catch (error) {
            this.check = { error: error.message || "Die Prüfung ist fehlgeschlagen." };
        }
        this.drawCheck();
    }

    drawCheck() {
        const panel = this.container?.querySelector("[data-cl-check]");
        if (panel) panel.innerHTML = this.template.checkPanel(this.check);
        this.updateCheckState(false);
    }

    /** Knopf "Text prüfen" hervorheben, wenn der Text seit der letzten Prüfung geändert wurde; ggf. automatisch prüfen. */
    updateCheckState(maybeAuto = true) {
        const button = this.container?.querySelector('[data-cl-action="spellcheck"]');
        if (!button || !this.container.querySelector("[data-cl-editor]")) return;
        const current = SpellCheck.join(this.segments()).text;
        const changed = !this.check?.checkedText || this.check.checkedText !== current;
        button.classList.toggle("cover-letter__check-button--changed", changed && !!this.draft.createdAt);
        button.textContent = changed && this.check?.checkedText ? "✓ Text prüfen (geändert)" : "✓ Text prüfen";
        if (this.check?.matches && changed && !this.check.changed) {
            this.check.changed = true;
            const panel = this.container.querySelector("[data-cl-check]");
            if (panel) panel.innerHTML = this.template.checkPanel(this.check);
        }
        // Nur mit eigenem LanguageTool-Server automatisch (die öffentliche Schnittstelle erlaubt das nicht)
        if (maybeAuto && changed && this.aiStatus?.spellCheckOwn && this.draft.html && !this.check?.busy) {
            this.later("spell", () => this.runCheck(), 3000);
        }
    }

    /** Vorschlag übernehmen: Text im passenden Bereich ersetzen, übrige Fundstellen verschieben. */
    async applyFix(key, index) {
        const match = this.check?.matches?.find(item => item.key === key);
        if (!match) return;
        const replacement = match.replacements[index] ?? "";
        const text = this.segmentText(match.segment);
        if (text.slice(match.offset, match.offset + match.length) !== match.found) {
            Toast.show("Der Text wurde inzwischen geändert - bitte neu prüfen.", "warning");
            return;
        }
        if (match.segment === "body") {
            if (!this.replaceInBody(match.offset, match.length, replacement)) {
                Toast.show("Die Stelle wurde nicht gefunden - bitte neu prüfen.", "warning");
                return;
            }
            this.draft.html = CoverLetterHtml.sanitize(this.container.querySelector("[data-cl-editor]"));
        } else {
            const updated = text.slice(0, match.offset) + replacement + text.slice(match.offset + match.length);
            if (match.segment === "subject") {
                this.draft.subject = updated;
                const input = this.container.querySelector('[data-draft-field="subject"]');
                if (input) input.value = updated;
            } else {
                const field = match.segment === "emailSubject" ? "subject" : "text";
                this.draft.email = { ...this.draft.email, [field]: updated };
                const input = this.container.querySelector(`[data-draft-email="${field}"]`);
                if (input) input.value = updated;
            }
        }
        this.draft.confirmedAt = "";
        this.check.matches = SpellCheck.shift(this.check.matches, match, replacement);
        this.check.checkedText = SpellCheck.join(this.segments()).text;
        this.check.changed = false;
        this.saveDraftLater();
        this.drawCheck();
        this.refreshLight();
    }

    /** Ersetzt im Editor ab Position (über alle Absätze gezählt wie in segments()). */
    replaceInBody(offset, length, replacement) {
        let start = offset;
        for (const block of this.bodyBlocks()) {
            const blockLength = block.textContent.length;
            if (start <= blockLength) {
                if (start + length > blockLength) return false;
                const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
                const range = document.createRange();
                let position = 0;
                let startSet = false;
                let node;
                while ((node = walker.nextNode())) {
                    const end = position + node.nodeValue.length;
                    if (!startSet && start <= end) {
                        range.setStart(node, start - position);
                        startSet = true;
                    }
                    if (startSet && start + length <= end) {
                        range.setEnd(node, start + length - position);
                        range.deleteContents();
                        if (replacement) range.insertNode(document.createTextNode(replacement));
                        block.normalize();
                        return true;
                    }
                    position = end;
                }
                return false;
            }
            start -= blockLength + SpellCheck.SEPARATOR.length;
            if (start < 0) return false;
        }
        return false;
    }

    async addEmpty(kind) {
        const entry = { id: CoverLetterPrompt.id(), title: kind === "company" ? "Text der Firma" : "Unterlage", text: "", source: "text" };
        if (kind === "company") {
            this.draft.companyTexts.push({ ...entry, on: true, auto: false });
            await this.controller.saveDraft(this.application);
        } else {
            this.profile.documentTexts.push(entry);
            if (Array.isArray(this.draft.documentIds)) this.draft.documentIds.push(entry.id);
            await this.controller.saveProfile(this.profile);
            await this.controller.saveDraft(this.application);
        }
        this.expanded.add(entry.id);
        this.render();
        const row = [...this.container.querySelectorAll("[data-text-id]")].find(element => element.dataset.textId === entry.id);
        row?.querySelector("[data-cl-text]")?.focus();
    }

    async removeEntry(row) {
        const entry = this.entry(row);
        if (!entry) return;
        if (row.dataset.textKind === "document") {
            const confirmed = await new VerifyPrompt().show(entry.title || "Unterlage", "Text für alle Bewerbungen entfernen?");
            if (!confirmed) return;
            this.profile.documentTexts = this.profile.documentTexts.filter(item => item.id !== entry.id);
            await this.controller.saveProfile(this.profile);
        } else {
            this.draft.companyTexts = this.draft.companyTexts.filter(item => item.id !== entry.id);
            await this.controller.saveDraft(this.application);
        }
        this.render();
    }

    async reloadSuggestions() {
        const confirmed = await new VerifyPrompt().show(
            "Die Vorschläge aus Anzeige, Anforderungen und Firmendaten werden neu erstellt. Selbst eingefügte oder geänderte Texte bleiben.",
            "Vorschläge neu laden?",
            { cancel: { class: "secondary", value: "Abbrechen" }, confirm: { class: "primary", value: "Neu laden" } }
        );
        if (!confirmed) return;
        const own = this.draft.companyTexts.filter(entry => !entry.auto);
        this.draft.companyTexts = [...CoverLetterPrompt.companyTexts(this.application), ...own];
        await this.controller.saveDraft(this.application);
        this.render();
    }

    async copyPrompt() {
        await this.flush();
        const text = this.controller.task(this.application, this.profile, { revise: this.revise }).full;
        let copied = false;
        try {
            await navigator.clipboard.writeText(text);
            copied = true;
        } catch {
            const area = this.container.querySelector("[data-cl-prompt]");
            if (area) {
                area.closest("details").open = true;
                area.value = text;
                area.select();
                copied = document.execCommand("copy");
            }
        }
        if (copied) Toast.show("Auftrag kopiert. Jetzt im KI-Chat einfügen (Strg+V) und abschicken.", "success");
        else await new InfoPrompt().show("Kopieren ging nicht automatisch. Bitte unter \"Auftrag an die KI ansehen\" alles markieren und kopieren.", "Kopieren");
    }

    async applyAnswer(answer) {
        if (!String(answer ?? "").trim()) {
            await new InfoPrompt().show("Bitte zuerst die Antwort der KI einfügen.", "Antwort fehlt");
            return false;
        }
        if (!this.controller.applyAnswer(this.application, answer)) {
            await new InfoPrompt().show("In der Antwort wurde kein Text für das Anschreiben gefunden.", "Antwort");
            return false;
        }
        await this.controller.saveDraft(this.application);
        this.answer = "";
        this.open.add("edit");
        this.render();
        this.container.querySelector('details[data-step="edit"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
        Toast.show("Entwurf übernommen - jetzt in der Briefansicht bearbeiten.", "success");
        return true;
    }

    async generate() {
        await this.flush();
        const mode = this.profile.aiMode === "service" && !this.aiStatus?.serviceAvailable ? "chat" : this.profile.aiMode;
        const task = this.controller.task(this.application, this.profile, { revise: this.revise });
        this.busy = true;
        this.render();
        try {
            const result = await this.controller.generate(task, mode);
            if (result.balanceCents !== undefined && this.aiStatus) {
                this.aiStatus.balanceCents = result.balanceCents;
                this.aiStatus.letters = Math.floor(result.balanceCents / this.aiStatus.priceCents);
            }
            this.busy = false;
            await this.applyAnswer(result.text);
        } catch (error) {
            this.busy = false;
            if (mode === "service") this.aiStatus = await this.controller.aiStatus();
            this.render();
            await new InfoPrompt().show(error.message || "Die KI konnte nicht erreicht werden.", "Anschreiben erstellen");
        }
    }

    async showPdf() {
        await this.flush();
        const missing = this.profile.missing();
        if (missing.length) Toast.show(`Für den Briefkopf fehlt noch: ${missing.join(", ")} (Schritt 1).`, "warning");
        const bytes = this.controller.pdf(this.application, this.profile);
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        window.open(url, "_blank", "noopener");
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    async confirm() {
        await this.flush();
        const missing = this.profile.missing();
        if (missing.length) {
            this.open.add("sender");
            this.render();
            await new InfoPrompt().show(`Für den Briefkopf fehlt noch: ${missing.join(", ")}. Bitte unter "1. Meine Angaben" eintragen.`, "Angaben fehlen");
            return;
        }
        if (!this.draft.recipient.length) {
            await new InfoPrompt().show("Bitte die Anschrift der Firma eintragen.", "Anschrift fehlt");
            return;
        }
        if (!this.profile.signatureImage) {
            const go = await new VerifyPrompt().show("Ohne Unterschrift bleibt über deinem Namen eine Lücke zum Unterschreiben von Hand.", "Ohne Unterschrift speichern?",
                { cancel: { class: "secondary", value: "Abbrechen" }, confirm: { class: "primary", value: "Trotzdem speichern" } });
            if (!go) return;
        }

        const app = this.application.application;
        if (app.coverLetter) {
            const replace = await new VerifyPrompt().show(app.coverLetter.displayName || "Anschreiben", "Vorhandenes Anschreiben ersetzen?",
                { cancel: { class: "secondary", value: "Abbrechen" }, confirm: { class: "primary", value: "Ersetzen" } });
            if (!replace) return;
            const deleted = await this.documents.deleteOnServer(app.coverLetter.link);
            if (!deleted) return;
            app.coverLetter = null;
        }

        this.busy = true;
        this.render();
        const bytes = this.controller.pdf(this.application, this.profile);
        const file = new File([bytes], this.controller.fileName(this.application), { type: "application/pdf" });
        this.draft.confirmedAt = new Date().toISOString();
        const model = await this.documents.uploadFile(this.application, "coverLetter", file, () => {});
        this.busy = false;
        if (!model) {
            this.draft.confirmedAt = "";
            await this.controller.saveDraft(this.application);
            this.render();
            return;
        }
        Toast.show("Anschreiben als PDF gespeichert (Dokumente → Anschreiben).", "success");
        this.onUpdate();
    }
}
