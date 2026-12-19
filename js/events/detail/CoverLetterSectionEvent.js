import { CoverLetterSectionController } from "../../controllers/detail/CoverLetterSectionController.js";
import { DocumentsSectionController } from "../../controllers/detail/DocumentsSectionController.js";
import { CoverLetterTemplate } from "../../templates/detail/CoverLetterTemplate.js";
import { CoverLetterHtml } from "../../ui/coverletter/CoverLetterHtml.js";
import { InfoPrompt } from "../../views/windows/InfoPrompt.js";
import { VerifyPrompt } from "../../views/windows/VerifyPrompt.js";
import { MailTestMode } from "../../store/MailTestMode.js";
import { Toast } from "../../views/windows/Toast.js";
import { FormatUtils } from "../../utils/FormatUtils.js";
import { SpellCheck } from "../../ui/coverletter/SpellCheck.js";

/**
 * Bereich "Anschreiben generieren" unter "Bewerbung & Ausgabe": Ereignisse und Anzeige.
 * Einstellungen (Absender, Vorlagen, KI-Weg, Freigaben) liegen unter ⚙ Einstellungen → KI & Anschreiben (AiSettingsView).
 * Vor der KI-Anfrage werden die Quellen aufbereitet (Daten der Firma, PDFs der Bewerbung, ohne persönliche Angaben);
 * zwei Dialoge zeigen und ändern sie. Eingaben werden verzögert gespeichert, ohne neu zu zeichnen (Cursor bleibt).
 */
export class CoverLetterSectionEvent {

    constructor(repository) {
        this.controller = new CoverLetterSectionController(repository);
        this.documents = new DocumentsSectionController(repository);
        this.template = new CoverLetterTemplate();
        this.revise = true;
        this.answer = "";
        this.busy = false;
        this.sourcesBusy = "";
        this.timers = {};
        this.openTexts = new Set();
        // Hinweis auf fehlende Absenderangaben vor dem Erstellen: nach "Trotzdem erstellen" nicht erneut
        this.incompleteAccepted = false;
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
        this.dialogs = root.querySelector("#coverLetterDialogs");
        this.application = application;
        this.onUpdate = onUpdate;
        this.profile = await this.controller.loadProfile();
        this.draft = this.controller.draft(application);
        this.draft.html = this.sanitize(this.draft.html);
        this.aiStatus = null;
        this.sourcesBusy = " ";
        this.render();
        this.listen(container);
        this.listen(this.dialogs);
        this.bindLeave();
        // Gespeicherten Inhalt (KI-Texte, Entwurf - verschlüsselte Datei) laden, bevor die Texte aufbereitet werden
        try {
            if (await this.controller.loadSources(application)) {
                this.draft.html = this.sanitize(this.draft.html);
                this.render();
            }
        } catch {
            // ohne Datei werden die Texte neu erzeugt
        }
        this.controller.aiStatus().then(status => {
            this.aiStatus = status;
            if (this.container === container) this.render();
        });
        await this.updateSources();
    }

    /** Quellen aufbereiten (neue PDFs lesen); während des Lesens Hinweis statt Knöpfe. */
    async updateSources() {
        const before = JSON.stringify(this.draft.sources);
        this.sourcesBusy = " ";
        this.render();
        try {
            await this.controller.refreshSources(this.application, this.profile, name => {
                this.sourcesBusy = name;
                this.render();
            });
        } finally {
            this.sourcesBusy = "";
        }
        if (JSON.stringify(this.draft.sources) !== before) await this.controller.saveDraft(this.application);
        this.render();
        this.drawDialog();
    }

    /**
     * Vor dem Erstellen: Hinweis, welche Absenderangaben (auch die Unterschrift) noch fehlen.
     * @returns {Promise<boolean>} true = erstellen.
     */
    async confirmIncomplete() {
        const list = this.profile.incomplete();
        if (!list.length || this.incompleteAccepted) return true;
        const go = await new VerifyPrompt().show(
            `Noch nicht ausgefüllt: ${list.join(", ")}.<br><br>Diese Angaben setzt die App in Briefkopf, E-Mail und Unterschrift ein (sie gehen nicht an die KI). Ergänzen kannst du sie unter ⚙ Einstellungen → KI & Anschreiben → „Absender und Unterschrift“.`,
            "Angaben fehlen noch",
            { cancel: { class: "secondary", value: "Abbrechen" }, confirm: { class: "primary", value: "Trotzdem erstellen" } }
        );
        if (go) this.incompleteAccepted = true;
        return go;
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
            aiStatus: this.aiStatus,
            ownKeys: { own: this.controller.ownKey("own"), openrouter: this.controller.ownKey("openrouter") },
            revise: this.revise,
            answer: this.answer,
            busy: this.busy,
            sourcesBusy: this.sourcesBusy,
            activeSources: this.controller.activeSources(this.application, this.profile),
            openTexts: this.openTexts,
            emailTo: this.controller.emailRecipient(this.application),
            mailTest: MailTestMode.active ? MailTestMode.state.email : "",
            // Empfänger = Firmen-E-Mail aus dem Impressum (kein Ansprechpartner mit eigener Adresse)?
            emailFromImprint: Boolean(this.application.company?.emailFromImprint
                && this.controller.emailRecipient(this.application) === String(this.application.company?.email ?? "").trim()),
            careerUrl: /^https?:\/\//i.test(this.application.company?.careerUrl ?? "") ? this.application.company.careerUrl : "",
            check: this.check,
            promptText: task.full,
            promptLength: task.full.length,
            truncated: task.truncated,
            dateLine: this.controller.dateLine(this.profile),
            formatDate: value => FormatUtils.toGermanDate(String(value).slice(0, 10)),
            formatTime: value => new Date(value).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
        };
    }

    /** Eigene Unterlagen für die KI vorhanden (hochgeladene Dokumente) oder schon ein Entwurf? Sonst Bereich ausblenden. */
    hasDocuments() {
        return (this.draft?.sources ?? []).some(source => source.kind === "user" && source.type === "upload") || Boolean(this.draft?.html);
    }

    render() {
        const container = this.container;
        if (!container) return;
        const block = container.closest("[data-cl-block]");
        if (block) block.hidden = !this.hasDocuments();
        // Fokus im Editor oder einem Feld nicht durch Neuzeichnen verlieren: dann nur leicht aktualisieren
        if (container.contains(document.activeElement) && document.activeElement.matches("input[type=text], textarea, [contenteditable]")) {
            this.refreshLight();
            return;
        }
        const scroll = document.querySelector("#pageScroll") ?? document.scrollingElement;
        const top = scroll?.scrollTop;
        container.innerHTML = this.template.render(this.state());
        if (scroll && top !== undefined) scroll.scrollTop = top;
        this.updateCheckState(false);
    }

    /** Quellen-Zeile, Briefkopf, Auftrag aktualisieren, ohne Eingabefelder zu ersetzen. */
    refreshLight() {
        const container = this.container;
        if (!container) return;
        const temp = document.createElement("div");
        temp.innerHTML = this.template.render(this.state());
        const swap = selector => {
            const target = container.querySelector(selector);
            const source = temp.querySelector(selector);
            if (target && source) target.innerHTML = source.innerHTML;
        };
        swap(".cover-letter__sources-line");
        swap(".cover-letter__bar");
        ["recipient", "subject", "attachments"].forEach(name => swap(`[data-cl-preview="${name}"]`));
        swap(".letter-page__head");
        swap(".letter-page__return");
        const prompt = this.dialogs?.querySelector("[data-cl-prompt]");
        if (prompt) prompt.value = this.task.full;
        this.updateCheckState();
    }

    // ---------- Dialoge ----------

    openDialog(name) {
        this.dialogName = name;
        // Datei unter Dokumente umbenannt? Bezeichnung der Unterlage nachziehen
        if (this.controller.updateUploadTitles(this.application)) this.saveDraftLater();
        this.drawDialog();
        const dialog = this.dialogs.querySelector("dialog");
        if (dialog && !dialog.open) dialog.showModal();
    }

    /** Inhalt des offenen Dialogs neu zeichnen (bleibt offen). */
    drawDialog() {
        if (!this.dialogs || !this.dialogName) return;
        const open = this.dialogs.querySelector("dialog")?.open;
        const body = this.dialogs.querySelector(".cover-letter__dialog-body");
        const scroll = body?.scrollTop ?? 0;
        const state = this.state();
        const html = this.dialogName === "sources" ? this.template.sourcesDialog(state) : this.template.textsDialog(state);
        if (open) {
            const temp = document.createElement("div");
            temp.innerHTML = html;
            const dialog = this.dialogs.querySelector("dialog");
            dialog.dataset.clDialog = this.dialogName;
            dialog.innerHTML = temp.querySelector("dialog").innerHTML;
            const newBody = dialog.querySelector(".cover-letter__dialog-body");
            if (newBody) newBody.scrollTop = scroll;
        } else {
            this.dialogs.innerHTML = html;
            this.dialogs.querySelector("dialog")?.addEventListener("close", async () => {
                this.dialogName = null;
                // Änderungen an den Texten sofort speichern (nicht erst nach der Verzögerung)
                await this.flush();
                this.render();
            });
        }
    }

    closeDialog() {
        this.dialogs.querySelector("dialog")?.close();
    }

    source(element) {
        const id = element.closest("[data-source-id]")?.dataset.sourceId;
        return this.draft.sources.find(source => source.id === id) ?? null;
    }

    later(name, task, delay = 700) {
        clearTimeout(this.timers[name]);
        this.timers[name] = setTimeout(task, delay);
    }

    /**
     * Beim Verlassen (anderer Bereich, andere Seite, Tab schließen oder in den Hintergrund): ausstehende Änderungen
     * sofort sichern - auch ohne "Speichern".
     */
    bindLeave() {
        if (this.onLeave) return;
        this.onLeave = () => {
            if (this.pending) this.flush().catch(() => {});
            if (this.container && !this.container.isConnected) this.unbindLeave();
        };
        this.onHidden = () => {
            if (document.visibilityState === "hidden") this.onLeave();
        };
        window.addEventListener("hashchange", this.onLeave);
        window.addEventListener("pagehide", this.onLeave);
        document.addEventListener("visibilitychange", this.onHidden);
    }

    unbindLeave() {
        window.removeEventListener("hashchange", this.onLeave);
        window.removeEventListener("pagehide", this.onLeave);
        document.removeEventListener("visibilitychange", this.onHidden);
        this.onLeave = null;
    }

    saveDraftLater() {
        this.pending = true;
        this.later("draft", async () => {
            this.pending = false;
            await this.controller.saveDraft(this.application);
            const saved = this.container.querySelector("[data-cl-saved]");
            if (saved) saved.textContent = `gespeichert ${new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
        }, 900);
    }

    /** Ausstehendes Speichern sofort ausführen (vor PDF, KI und Verlassen). */
    async flush() {
        this.pending = false;
        const editor = this.container.querySelector("[data-cl-editor]");
        if (editor) this.draft.html = CoverLetterHtml.sanitize(editor);
        clearTimeout(this.timers.draft);
        clearTimeout(this.timers.editor);
        await this.controller.saveDraft(this.application);
    }

    listen(element) {
        if (!element) return;
        element.addEventListener("input", event => this.onInput(event));
        // Feld verlassen: ausstehende Änderung sofort sichern (sonst nach kurzer Pause beim Tippen)
        element.addEventListener("focusout", event => {
            if (this.pending && event.target?.matches?.("textarea, input, [data-cl-editor], [contenteditable]")) this.flush().catch(() => {});
        });
        element.addEventListener("change", event => this.onChange(event));
        element.addEventListener("click", event => this.onClick(event));
        element.addEventListener("toggle", event => {
            const details = event.target;
            if (!details.matches?.("details[data-source-id]")) return;
            if (details.open) this.openTexts.add(details.dataset.sourceId);
            else this.openTexts.delete(details.dataset.sourceId);
        }, true);
        element.addEventListener("paste", event => {
            if (!event.target.closest?.("[data-cl-editor]")) return;
            // Nur Text einfügen (keine fremden Formate aus Word oder Webseiten)
            event.preventDefault();
            const text = event.clipboardData?.getData("text/plain") ?? "";
            document.execCommand("insertText", false, text);
        });
        element.addEventListener("focusout", event => {
            if (event.target.closest?.("[data-cl-editor]")) {
                this.draft.html = CoverLetterHtml.sanitize(event.target.closest("[data-cl-editor]"));
                this.saveDraftLater();
            }
        });
    }

    onInput(event) {
        const target = event.target;
        if (target.matches("[data-src-text]")) {
            const source = this.source(target);
            if (!source) return;
            source.edited = target.value === source.generated ? null : target.value;
            this.saveDraftLater();
            this.later("light", () => this.refreshLight(), 400);
            return;
        }
        if (target.matches("[data-src-title]")) {
            const source = this.source(target);
            if (source) source.title = target.value;
            this.saveDraftLater();
            this.later("light", () => this.refreshLight(), 400);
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
        if (target.matches("[data-cl-answer]")) {
            this.answer = target.value;
            return;
        }
        if (target.closest("[data-cl-editor]")) {
            this.pending = true;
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
        if (target.matches("[data-cl-template-select]")) {
            this.profile.activeTemplateId = target.value;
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
        if (target.matches("[data-src-toggle]")) {
            const source = this.source(target);
            if (source) source.on = target.checked;
            await this.controller.saveDraft(this.application);
            this.drawDialog();
            this.refreshLight();
            return;
        }
        if ((target.id === "coverLetterCompanyPdf" || target.id === "coverLetterDocumentPdf") && target.files?.length) {
            const kind = target.id === "coverLetterCompanyPdf" ? "company" : "user";
            for (const file of [...target.files]) {
                await this.addFromPdf(kind, file);
            }
        }
    }

    /** PDF vom Rechner lesen und als eigene Quelle anlegen (gefiltert). */
    async addFromPdf(kind, file) {
        Toast.show("PDF wird gelesen ...", "info");
        let text = "";
        try {
            text = await this.controller.pdfText(file);
        } catch (error) {
            await new InfoPrompt().show(error.message || "Die PDF konnte nicht gelesen werden.", "PDF lesen");
            return;
        }
        if (!text.trim()) {
            await new InfoPrompt().show("In dieser PDF steht kein lesbarer Text - vermutlich ein eingescanntes Bild. Bitte den Text abtippen oder aus der Originaldatei (z.B. Word) kopieren und mit \"+ Text einfügen\" übernehmen.", "Kein Text gefunden");
            return;
        }
        // Leere Absenderangaben still aus dem Lebenslauf übernehmen (der Hinweis auf offene Angaben passt sich an)
        if (kind === "user") await this.controller.fillProfile(this.profile, text, file.name);
        const source = this.controller.addManual(this.application, this.profile, kind, String(file.name).replace(/\.pdf$/i, ""), text);
        await this.controller.saveDraft(this.application);
        this.openTexts.add(source.id);
        this.drawDialog();
        this.refreshLight();
        Toast.show("Text übernommen (persönliche Angaben herausgefiltert) - unter „Generierte Texte ansehen/anpassen“ prüfen.", "success");
    }

    async onClick(event) {
        if (event.target.closest("[data-cl-open-sender]")) {
            // Einstellungen mit aufgeklapptem Bereich "Absender und Unterschrift" öffnen
            try {
                const open = new Set(JSON.parse(sessionStorage.getItem("bm-ai-settings-open") ?? "[]") || []);
                open.add("sender");
                sessionStorage.setItem("bm-ai-settings-open", JSON.stringify([...open]));
            } catch {
                // ohne Speicher öffnet die Seite den Standardbereich
            }
            await this.flush();
            location.hash = "#/ki";
            return;
        }
        if (event.target.closest("[data-cl-close]")) {
            this.closeDialog();
            return;
        }
        const reset = event.target.closest("[data-src-reset]");
        if (reset) {
            const source = this.source(reset);
            if (source) source.edited = null;
            await this.controller.saveDraft(this.application);
            this.drawDialog();
            this.refreshLight();
            return;
        }
        const remove = event.target.closest("[data-src-remove]");
        if (remove) {
            const source = this.source(remove);
            if (!source) return;
            this.draft.sources = this.draft.sources.filter(item => item.id !== source.id);
            await this.controller.saveDraft(this.application);
            this.drawDialog();
            this.refreshLight();
            return;
        }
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

        switch (action) {
            case "open-sources":
                this.openDialog("sources");
                break;
            case "open-texts":
                this.openDialog("texts");
                break;
            case "company-add":
            case "document-add": {
                const kind = action === "company-add" ? "company" : "user";
                const source = this.controller.addManual(this.application, this.profile, kind, kind === "company" ? "Text der Firma" : "Unterlage", "");
                await this.controller.saveDraft(this.application);
                this.openTexts.add(source.id);
                this.openDialog("texts");
                this.dialogs.querySelector(`[data-source-id="${CSS.escape(source.id)}"] [data-src-text]`)?.focus();
                break;
            }
            case "company-pdf":
                this.dialogs.querySelector("#coverLetterCompanyPdf")?.click();
                break;
            case "document-pdf":
                this.dialogs.querySelector("#coverLetterDocumentPdf")?.click();
                break;
            case "company-reload":
            case "documents-reload": {
                const kind = action === "company-reload" ? "company" : "user";
                const confirmed = await new VerifyPrompt().show(
                    kind === "company"
                        ? "Die Texte aus Firma, Stelle, Anforderungen und Benefits werden neu erzeugt. Deine Änderungen an diesen Texten gehen verloren; selbst eingefügte Texte bleiben."
                        : "Die hochgeladenen PDFs der Bewerbung werden neu gelesen. Deine Änderungen an diesen Texten gehen verloren; selbst eingefügte Texte bleiben.",
                    "Neu erstellen?",
                    { cancel: { class: "secondary", value: "Abbrechen" }, confirm: { class: "primary", value: "Neu erstellen" } }
                );
                if (!confirmed) return;
                this.sourcesBusy = " ";
                this.drawDialog();
                await this.controller.regenerateSources(this.application, this.profile, kind);
                this.sourcesBusy = "";
                await this.controller.saveDraft(this.application);
                this.drawDialog();
                this.refreshLight();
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
                if (!(await this.confirmIncomplete())) return;
                await this.copyPrompt();
                break;
            case "apply-answer":
                await this.applyAnswer(this.answer);
                break;
            case "generate":
                if (!(await this.confirmIncomplete())) return;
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
            case "email-open": {
                await this.flush();
                // Testmodus: an die Test-Adresse, vorher Hinweis (MailTestMode)
                const { href, real } = MailTestMode.rewrite(this.controller.mailto(this.application, this.profile, this.draft));
                const go = await MailTestMode.confirm(real, (text, title) => new VerifyPrompt().show(text, title, {
                    cancel: { class: "secondary", value: "Abbrechen" },
                    confirm: { class: "primary", value: "An Test-Adresse senden" }
                }));
                if (go) location.href = href;
                break;
            }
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

    /** Namen, die keine Rechtschreibfehler sind: Firma, Ansprechpartner, Absender. */
    knownNames() {
        const app = this.application;
        const names = [app.company?.name, this.profile?.firstname, this.profile?.lastname, this.profile?.name];
        (app.contacts ?? []).forEach(contact => {
            names.push(contact.name?.firstname, contact.name?.lastname, contact.name?.full);
        });
        return names.filter(Boolean);
    }

    async runCheck() {
        if (!this.container.querySelector("[data-cl-editor]")) return;
        await this.flush();
        const joined = SpellCheck.join(this.segments());
        if (!joined.text.trim()) return;
        this.check = { busy: true };
        this.drawCheck();
        try {
            const matches = SpellCheck.ignoreNames(await SpellCheck.check(joined.text, { own: !!this.aiStatus?.spellCheckOwn }), joined.text, this.knownNames());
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

    async copyPrompt() {
        await this.flush();
        const text = this.controller.task(this.application, this.profile, { revise: this.revise }).full;
        let copied = false;
        try {
            await navigator.clipboard.writeText(text);
            copied = true;
        } catch {
            const area = document.createElement("textarea");
            area.value = text;
            document.body.append(area);
            area.select();
            copied = document.execCommand("copy");
            area.remove();
        }
        if (copied) Toast.show("Auftrag kopiert. Jetzt im KI-Chat einfügen (Strg+V) und abschicken.", "success");
        else await new InfoPrompt().show("Kopieren ging nicht automatisch. Bitte unter \"Generierte Texte ansehen/anpassen\" → \"Gesamter Auftrag an die KI\" alles markieren und kopieren.", "Kopieren");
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
        this.check = null;
        this.render();
        this.container.querySelector("[data-cl-edit]")?.scrollIntoView({ behavior: "smooth", block: "start" });
        Toast.show("Entwurf übernommen - jetzt in der Briefansicht bearbeiten.", "success");
        return true;
    }

    async generate() {
        await this.flush();
        const mode = CoverLetterTemplate.mode({ profile: this.profile, aiStatus: this.aiStatus });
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
        if (missing.length) Toast.show(`Für den Briefkopf fehlt noch: ${missing.join(", ")} (⚙ Einstellungen → KI & Anschreiben).`, "warning");
        const bytes = this.controller.pdf(this.application, this.profile);
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        window.open(url, "_blank", "noopener");
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    /**
     * E-Mail-Anschreiben zusätzlich als Textdatei unter Dokumente → Email-Anschreiben (zum Öffnen und Kopieren).
     * Eine vorhandene Datei wird nach Rückfrage ersetzt.
     * @returns {Promise<boolean>} true, wenn gespeichert.
     */
    async saveEmailFile() {
        if (!String(this.draft.email?.text ?? "").trim()) return false;
        const app = this.application.application;
        if (app.emailCoverLetter) {
            const replace = await new VerifyPrompt().show(app.emailCoverLetter.displayName || "E-Mail-Anschreiben", "Vorhandenes E-Mail-Anschreiben ersetzen?",
                { cancel: { class: "secondary", value: "Behalten" }, confirm: { class: "primary", value: "Ersetzen" } });
            if (!replace) return false;
            const deleted = await this.documents.deleteOnServer(app.emailCoverLetter.link);
            if (!deleted) return false;
            app.emailCoverLetter = null;
        }
        const text = this.controller.emailText(this.profile, this.draft);
        const file = new File([text], this.controller.emailFileName(this.application), { type: "text/plain" });
        return Boolean(await this.documents.uploadFile(this.application, "emailCoverLetter", file, () => {}));
    }

    async confirm() {
        await this.flush();
        const missing = this.profile.missing();
        if (missing.length) {
            await new InfoPrompt().show(`Für den Briefkopf fehlt noch: ${missing.join(", ")}. Bitte unter ⚙ Einstellungen → KI & Anschreiben → „Absender und Unterschrift“ eintragen.`, "Angaben fehlen");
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
        if (!model) {
            this.busy = false;
            this.draft.confirmedAt = "";
            await this.controller.saveDraft(this.application);
            this.render();
            return;
        }
        const emailSaved = await this.saveEmailFile();
        this.busy = false;
        Toast.show(emailSaved
            ? "Anschreiben als PDF und E-Mail als Text gespeichert (Dokumente → Anschreiben / Email-Anschreiben)."
            : "Anschreiben als PDF gespeichert (Dokumente → Anschreiben).", "success");
        this.onUpdate();
    }
}
