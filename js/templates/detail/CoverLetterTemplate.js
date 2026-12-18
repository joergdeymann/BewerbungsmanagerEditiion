import { MailTestMode } from "../../store/MailTestMode.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { CoverLetterSources } from "../../ui/coverletter/CoverLetterSources.js";

/**
 * Bereich "Anschreiben generieren" unter "Bewerbung & Ausgabe": Kopfzeile (Absender, Vorlage, KI-Weg),
 * Erstellen (je nach KI-Weg), Briefansicht zum Bearbeiten mit E-Mail, Prüfung und PDF.
 * Zwei Dialoge: "KI-Dokumente anpassen" (Quellen an/aus, hinzufügen) und "Generierte Texte ansehen/anpassen"
 * (die vor der KI aufbereiteten Texte ändern). Die Einstellungen liegen unter ⚙ Einstellungen → KI & Anschreiben.
 */
export class CoverLetterTemplate {

    static CHATS = [
        ["ChatGPT", "https://chatgpt.com/"],
        ["Claude", "https://claude.ai/new"],
        ["Gemini", "https://gemini.google.com/app"],
        ["Le Chat (Mistral)", "https://chat.mistral.ai/chat"]
    ];

    static MODES = { chat: "KI-Chat (kostenlos)", openrouter: "OpenRouter (kostenlos)", own: "Mistral (eigener Schlüssel)", service: "KI des Bewerbungsmanagers" };

    /** Platzhalter in "Bewerbung & Ausgabe"; der Inhalt kommt nach dem Laden der eigenen Angaben. */
    static placeholder() {
        // Ohne eigene Unterlagen für die KI (und ohne Entwurf) bleibt der ganze Bereich unsichtbar (CoverLetterSectionEvent)
        return `
            <div data-cl-block hidden>
            <div class="section-header">
                <div>
                    <span class="section-icon">✍️</span>
                    <div>
                        <h2>Anschreiben generieren</h2>
                        <p>Aus deinen Unterlagen und den Angaben der Firma schreibt eine KI einen Entwurf - du bearbeitest ihn und erzeugst das PDF.</p>
                    </div>
                </div>
            </div>
            <div id="coverLetterGenerator" class="cover-letter section-body" aria-live="polite">
                <p class="muted">Wird geladen ...</p>
            </div>
            <div id="coverLetterDialogs" class="cover-letter"></div>
            </div>`;
    }

    static money(cents) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((cents ?? 0) / 100);
    }

    /** Tatsächlich genutzter Weg (KI des Bewerbungsmanagers nur, wenn eingerichtet). */
    static mode(state) {
        return state.profile.aiMode === "service" && !state.aiStatus?.serviceAvailable ? "chat" : state.profile.aiMode;
    }

    render(state) {
        return `${this.headerBar(state)}${this.createArea(state)}${this.editArea(state)}`;
    }

    /** Absender, Vorlage (Auswahl), KI-Weg und Link zu den Einstellungen. */
    headerBar(state) {
        const profile = state.profile;
        const missing = profile.missing();
        const template = profile.activeTemplate;
        const options = profile.templates.map(item => `<option value="${HtmlUtils.escape(item.id)}" ${item.id === template.id ? "selected" : ""}>${HtmlUtils.escape(item.name || "Vorlage")}</option>`).join("");
        return `
            <div class="cover-letter__bar">
                <span class="cover-letter__bar-item">Absender:
                    ${missing.length
                        ? `<span class="cover-letter__badge cover-letter__badge--todo">fehlt: ${HtmlUtils.escape(missing.join(", "))}</span>`
                        : `<span class="cover-letter__badge cover-letter__badge--ok">✓ ${HtmlUtils.escape(profile.name)}</span>`}
                </span>
                <label class="cover-letter__bar-item cover-letter__inline">Vorlage:
                    <select data-cl-template-select aria-label="Vorlage für dieses Anschreiben">${options}</select>
                </label>
                <span class="cover-letter__bar-item">KI-Weg: <strong>${CoverLetterTemplate.MODES[CoverLetterTemplate.mode(state)]}</strong></span>
                <a class="cover-letter__bar-link" href="#/ki">⚙ KI-Einstellungen</a>
            </div>`;
    }

    /** Hinweis auf noch leere Absenderangaben (auch Unterschrift) - erscheint vor dem Erstellen. */
    incompleteHint(profile) {
        const list = profile.incomplete();
        if (!list.length) return "";
        return `<p class="cover-letter__warning">Noch nicht ausgefüllt: <strong>${HtmlUtils.escape(list.join(", "))}</strong>. Diese Angaben setzt die App in Briefkopf, E-Mail und Unterschrift ein. <button type="button" data-cl-open-sender>⚙ Einstellungen</button></p>`;
    }

    /** Erstellen: Quellen-Übersicht mit den zwei Dialog-Knöpfen, Wunsch, Optionen, je nach KI-Weg. */
    createArea(state) {
        const mode = CoverLetterTemplate.mode(state);
        const draft = state.draft;
        const active = state.activeSources;
        const companyCount = active.filter(source => source.kind !== "user").length;
        const userCount = active.filter(source => source.kind === "user").length;
        const documentCount = active.filter(source => source.kind === "user" && source.type !== "skills").length;
        const sourcesLine = state.sourcesBusy
            ? `<span class="cover-letter__hint">Unterlagen werden gelesen ... ${HtmlUtils.escape(state.sourcesBusy)}</span>`
            : `<span>Für die KI: <strong>${companyCount}</strong> ${companyCount === 1 ? "Text" : "Texte"} der Firma, <strong>${userCount}</strong> ${userCount === 1 ? "Unterlage" : "Unterlagen"} (${state.promptLength.toLocaleString("de-DE")} Zeichen, ohne persönliche Angaben)</span>`;
        return `
            <section class="cover-letter__create" aria-label="Anschreiben erstellen">
                <div class="cover-letter__sources-line">
                    ${sourcesLine}
                    <div class="cover-letter__actions">
                        <button type="button" data-cl-action="open-sources">KI-Dokumente anpassen</button>
                        <button type="button" data-cl-action="open-texts">Generierte Texte ansehen/anpassen</button>
                    </div>
                </div>
                ${this.incompleteHint(state.profile)}
                ${!documentCount && !state.sourcesBusy ? `<p class="cover-letter__warning">Keine Unterlagen für die KI. Lade unter „Dokumente“ deinen Lebenslauf als PDF hoch oder füge unter „KI-Dokumente anpassen“ einen Text ein.</p>` : ""}
                ${state.truncated ? `<p class="cover-letter__warning">Die Texte sind sehr lang und werden für die KI gekürzt. Bitte unter „KI-Dokumente anpassen“ Unnötiges abwählen.</p>` : ""}

                <label class="cover-letter__field cover-letter__field--wide">
                    <span>Wunsch an die KI (optional)</span>
                    <input type="text" data-draft-field="wish" value="${HtmlUtils.escape(draft.wish ?? "")}" placeholder="z.B. meine Erfahrung im Kundenservice betonen">
                </label>
                <label class="cover-letter__check">
                    <input type="checkbox" data-cl-with-email ${draft.withEmail ? "checked" : ""}>
                    <span>Auch ein kurzes E-Mail-Anschreiben schreiben (zum Verschicken der Unterlagen per E-Mail)</span>
                </label>
                ${draft.html ? `
                <label class="cover-letter__check">
                    <input type="checkbox" data-cl-revise ${state.revise ? "checked" : ""}>
                    <span>Bisherigen Entwurf überarbeiten lassen (statt ganz neu)</span>
                </label>` : ""}

                ${mode === "chat" ? this.chatMode(state) : this.apiMode(state, mode)}
            </section>`;
    }

    chatMode(state) {
        const links = CoverLetterTemplate.CHATS
            .map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`)
            .join(" · ");
        return `
            <ol class="cover-letter__howto">
                <li><button type="button" class="primary" data-cl-action="copy-prompt" ${state.sourcesBusy ? "disabled" : ""}>Anschreiben erstellen: Auftrag kopieren</button></li>
                <li>Einen KI-Chat öffnen, einfügen (Strg+V) und abschicken: ${links}</li>
                <li>Die Antwort kopieren und hier einfügen:</li>
            </ol>
            <textarea class="cover-letter__answer" data-cl-answer rows="6" placeholder="Antwort der KI hier einfügen ...">${HtmlUtils.escape(state.answer ?? "")}</textarea>
            <div class="cover-letter__actions">
                <button type="button" class="primary" data-cl-action="apply-answer">Antwort übernehmen</button>
            </div>`;
    }

    apiMode(state, mode) {
        const status = state.aiStatus;
        let ready = true;
        let hint = "";
        if (mode === "own" && !state.ownKeys.own) {
            ready = false;
            hint = `Noch kein Mistral-Schlüssel - unter <a href="#/ki">⚙ KI-Einstellungen</a> eintragen.`;
        } else if (mode === "openrouter" && !state.ownKeys.openrouter) {
            ready = false;
            hint = `Noch kein OpenRouter-Schlüssel - unter <a href="#/ki">⚙ KI-Einstellungen</a> eintragen (kostenlos, mit Anleitung).`;
        } else if (mode === "service") {
            if (!status?.loggedIn) {
                ready = false;
                hint = `Bitte <a href="#/konto">anmelden</a> - die KI des Bewerbungsmanagers wird aus dem KI-Guthaben bezahlt.`;
            } else if (status.balanceCents < status.priceCents) {
                ready = false;
                hint = "Dein KI-Guthaben reicht nicht für ein Anschreiben.";
            }
        }
        const balance = mode === "service" && status?.loggedIn
            ? `<span class="cover-letter__hint" data-cl-service>KI-Guthaben: ${CoverLetterTemplate.money(status.balanceCents)} (${status.letters} Anschreiben, je ${CoverLetterTemplate.money(status.priceCents)})</span>`
            : "";
        return `
            ${hint ? `<p class="cover-letter__warning">${hint}</p>` : ""}
            <div class="cover-letter__actions">
                <button type="button" class="primary" data-cl-action="generate" ${ready && !state.busy && !state.sourcesBusy ? "" : "disabled"}>${state.busy ? "KI schreibt ..." : state.draft.html ? "Anschreiben neu erstellen" : "Anschreiben erstellen"}</button>
                ${balance}
                ${mode === "service" && status?.loggedIn ? `<button type="button" data-cl-action="credit-topup">Guthaben aufladen</button>` : ""}
            </div>`;
    }

    /** Zeile einer Quelle im Dialog "KI-Dokumente anpassen". */
    sourceRow(source, state) {
        const area = CoverLetterSources.area(source);
        const blocked = Boolean(area && state.profile.aiSources[area] === false) || (!area && source.kind === "user" && state.profile.aiSources.documents === false);
        const text = CoverLetterSources.text(source);
        const info = [
            source.type === "upload" ? "aus PDF der Bewerbung" : source.type === "manual" ? "selbst eingefügt" : source.type === "skills" ? "aus ⚙ Kenntnisse" : "aus den Daten",
            `${text.length.toLocaleString("de-DE")} Zeichen`,
            typeof source.edited === "string" ? "geändert" : ""
        ].filter(Boolean).join(" · ");
        return `
            <li class="cover-letter__text ${blocked ? "cover-letter__text--blocked" : ""}" data-source-id="${HtmlUtils.escape(source.id)}">
                <div class="cover-letter__text-head">
                    <input type="checkbox" data-src-toggle aria-label="An die KI geben" ${source.on !== false && !blocked ? "checked" : ""} ${blocked ? "disabled" : ""}>
                    ${source.type === "manual"
                        ? `<input type="text" class="cover-letter__text-title" data-src-title value="${HtmlUtils.escape(source.title)}" aria-label="Bezeichnung">`
                        : `<span class="cover-letter__text-title cover-letter__text-title--fixed" title="${source.type === "upload" ? "Name der Datei - ändern unter Dokumente → Lebenslauf" : ""}">${HtmlUtils.escape(source.title)}</span>`}
                    <span class="cover-letter__count">${blocked ? "in den KI-Einstellungen nicht freigegeben" : HtmlUtils.escape(info)}</span>
                    ${source.type === "manual" ? `<button type="button" class="danger" data-src-remove title="Entfernen" aria-label="Entfernen">×</button>` : ""}
                </div>
                ${source.error ? `<p class="cover-letter__warning">${HtmlUtils.escape(source.error)}</p>` : ""}
            </li>`;
    }

    dialogFrame(name, title, body, footer) {
        return `
            <dialog class="cover-letter__dialog" data-cl-dialog="${name}" aria-label="${HtmlUtils.escape(title)}">
                <div class="cover-letter__dialog-inner">
                    <header class="cover-letter__dialog-head">
                        <h3>${title}</h3>
                        <button type="button" class="cover-letter__dialog-close" data-cl-close aria-label="Schließen">×</button>
                    </header>
                    <div class="cover-letter__dialog-body">${body}</div>
                    <footer class="cover-letter__actions cover-letter__actions--end">${footer}</footer>
                </div>
            </dialog>`;
    }

    /** Dialog "KI-Dokumente anpassen": welche Quellen an die KI gehen, Texte hinzufügen, neu einlesen. */
    sourcesDialog(state) {
        const company = state.draft.sources.filter(source => source.kind !== "user");
        const user = state.draft.sources.filter(source => source.kind === "user");
        const list = items => items.length ? `<ul class="cover-letter__texts">${items.map(source => this.sourceRow(source, state)).join("")}</ul>` : `<p class="muted">Keine.</p>`;
        return this.dialogFrame("sources", "KI-Dokumente anpassen", `
            <p class="cover-letter__hint">Diese Texte bereitet die App vor der KI-Anfrage auf - ohne persönliche Angaben. Häkchen entfernen = für dieses Anschreiben nicht verwenden. Den Inhalt siehst und änderst du unter „Generierte Texte ansehen/anpassen“.</p>
            <h4 class="cover-letter__label">Firma und Stelle</h4>
            ${list(company)}
            <div class="cover-letter__actions">
                <button type="button" data-cl-action="company-add">+ Text einfügen</button>
                <button type="button" data-cl-action="company-pdf">+ aus PDF</button>
                <button type="button" data-cl-action="company-reload" title="Texte aus Firma, Stelle, Anforderungen und Benefits neu erzeugen">Neu aus den Daten erstellen</button>
                <input type="file" id="coverLetterCompanyPdf" accept="application/pdf,.pdf" hidden>
            </div>
            <h4 class="cover-letter__label">Meine Unterlagen</h4>
            ${list(user)}
            <div class="cover-letter__actions">
                <button type="button" data-cl-action="document-add">+ Text einfügen</button>
                <button type="button" data-cl-action="document-pdf">+ PDF vom Rechner</button>
                <button type="button" data-cl-action="documents-reload" title="Hochgeladene PDFs der Bewerbung neu lesen">Unterlagen neu einlesen</button>
                <input type="file" id="coverLetterDocumentPdf" accept="application/pdf,.pdf" multiple hidden>
            </div>
            <p class="cover-letter__hint">PDFs unter „Dokumente → Lebenslauf und Unterlagen“ dieser Bewerbung werden automatisch gelesen. Welche Bereiche die KI überhaupt lesen darf, stellst du unter <a href="#/ki">⚙ KI-Einstellungen</a> ein.</p>`,
            `<button type="button" data-cl-action="open-texts">Generierte Texte ansehen/anpassen</button>
             <button type="button" class="primary" data-cl-close>Fertig</button>`);
    }

    /** Dialog "Generierte Texte ansehen/anpassen": je Quelle ein Ausklappbereich mit dem Text für die KI. */
    textsDialog(state) {
        const items = state.draft.sources.map(source => {
            const area = CoverLetterSources.area(source);
            const blocked = Boolean(area && state.profile.aiSources[area] === false) || (!area && source.kind === "user" && state.profile.aiSources.documents === false);
            const used = !blocked && source.on !== false;
            const edited = typeof source.edited === "string";
            return `
                <details class="cover-letter__accordion" data-source-id="${HtmlUtils.escape(source.id)}" ${state.openTexts.has(source.id) ? "open" : ""}>
                    <summary>
                        <span>${HtmlUtils.escape(source.title)}</span>
                        <small>${source.kind === "user" ? "Unterlage" : "Firma/Stelle"}${edited ? " · geändert" : ""}${used ? "" : " · wird nicht verwendet"}</small>
                    </summary>
                    <textarea class="cover-letter__text-body" data-src-text rows="10" spellcheck="true" lang="de">${HtmlUtils.escape(CoverLetterSources.text(source))}</textarea>
                    <div class="cover-letter__actions">
                        ${edited && source.type !== "manual" ? `<button type="button" data-src-reset>Original wiederherstellen</button>` : ""}
                        <span class="cover-letter__hint">[entfernt] = herausgefilterte persönliche Angabe</span>
                    </div>
                </details>`;
        }).join("");
        return this.dialogFrame("texts", "Generierte Texte ansehen/anpassen", `
            <p class="cover-letter__hint">So gehen die Texte an die KI - aus den Daten der Bewerbung und deinen PDFs aufbereitet, persönliche Angaben sind bereits herausgefiltert. Änderungen gelten nur für dieses Anschreiben und werden sofort gespeichert.</p>
            ${items || `<p class="muted">Noch keine Texte.</p>`}
            <details class="cover-letter__accordion" data-source-id="__prompt">
                <summary><span>Gesamter Auftrag an die KI</span><small>${state.promptLength.toLocaleString("de-DE")} Zeichen, nur lesen</small></summary>
                <textarea readonly rows="14" data-cl-prompt>${HtmlUtils.escape(state.promptText)}</textarea>
            </details>`,
            `<button type="button" data-cl-action="open-sources">KI-Dokumente anpassen</button>
             <button type="button" class="primary" data-cl-close>Fertig</button>`);
    }

    emailBlock(state) {
        const email = state.draft.email;
        if (!email) {
            return state.draft.withEmail
                ? `<p class="cover-letter__hint">E-Mail-Anschreiben: kommt beim nächsten Erstellen mit (im KI-Chat: Auftrag neu kopieren).</p>`
                : "";
        }
        const profile = state.profile;
        const signature = [profile.activeTemplate.closing, profile.name, profile.phone ? `Tel. ${profile.phone}` : "", profile.email].filter(Boolean);
        return `
            <section class="cover-letter__email" aria-label="E-Mail-Anschreiben">
                <h3 class="cover-letter__label">E-Mail-Anschreiben</h3>
                <label class="cover-letter__field">
                    <span>An ${state.emailTo ? "" : "(keine E-Mail-Adresse bei Firma oder Ansprechpartner)"}</span>
                    <input type="text" value="${HtmlUtils.escape(state.emailTo)}" readonly>
                </label>
                ${state.emailFromImprint ? `<p class="cover-letter__hint cover-letter__hint--test">Diese Adresse stammt nur aus dem Impressum der Firma - eine Bewerbung über ${state.careerUrl ? `das <a href="${HtmlUtils.escape(state.careerUrl)}" target="_blank" rel="noopener">Karriereportal</a>` : "das Karriereportal der Firma"} ist meist der bessere Weg.</p>` : ""}
                ${state.mailTest ? `<p class="cover-letter__hint cover-letter__hint--test">Testmodus ist an: "E-Mail öffnen" schreibt an deine Test-Adresse <strong>${HtmlUtils.escape(state.mailTest)}</strong> statt an die Firma (${MailTestMode.settingsLink()}).</p>` : ""}
                <label class="cover-letter__field">
                    <span>Betreff</span>
                    <input type="text" data-draft-email="subject" value="${HtmlUtils.escape(email.subject ?? "")}" spellcheck="true" lang="de">
                </label>
                <label class="cover-letter__field">
                    <span>Text</span>
                    <textarea data-draft-email="text" rows="8" spellcheck="true" lang="de">${HtmlUtils.escape(email.text ?? "")}</textarea>
                </label>
                <pre class="cover-letter__signature-text" aria-label="Wird angehängt">${HtmlUtils.escape(signature.join("\n"))}</pre>
                <div class="cover-letter__actions">
                    <button type="button" data-cl-action="email-copy">Text kopieren</button>
                    <button type="button" data-cl-action="email-open">Im E-Mail-Programm öffnen</button>
                </div>
                <p class="cover-letter__hint">Anschreiben (PDF) und Lebenslauf im E-Mail-Programm bitte selbst anhängen.</p>
            </section>`;
    }

    /**
     * Ergebnis der Rechtschreibprüfung: Fundstellen mit Ausschnitt und Vorschlägen zum Übernehmen.
     * @param {{busy?: boolean, error?: string, matches?: object[], checkedAt?: string, changed?: boolean}|null} check
     */
    /**
     * Ergebnis der Rechtschreibprüfung: Fundstellen mit Ausschnitt und Vorschlägen zum Übernehmen.
     * @param {{busy?: boolean, error?: string, matches?: object[], checkedAt?: string, changed?: boolean}|null} check
     */
    checkPanel(check) {
        if (!check) return "";
        if (check.busy) return `<p class="cover-letter__hint">Text wird geprüft ...</p>`;
        if (check.error) return `<p class="cover-letter__warning">${HtmlUtils.escape(check.error)}</p>`;
        if (!check.matches) return "";
        const head = check.changed
            ? `<p class="cover-letter__hint">Text seit der letzten Prüfung geändert - bitte erneut prüfen.</p>`
            : "";
        if (!check.matches.length) {
            return `${head}<p class="cover-letter__badge cover-letter__badge--ok cover-letter__check-ok">✓ Keine Fehler gefunden (LanguageTool)</p>`;
        }
        const items = check.matches.map(match => `
            <li class="cover-letter__finding" data-match="${HtmlUtils.escape(match.key)}">
                <div class="cover-letter__finding-head">
                    <span class="cover-letter__finding-where">${HtmlUtils.escape(match.label)}</span>
                    <span>${HtmlUtils.escape(match.message)}</span>
                </div>
                <div class="cover-letter__finding-context">…${HtmlUtils.escape(match.before)}<mark>${HtmlUtils.escape(match.found)}</mark>${HtmlUtils.escape(match.after)}…</div>
                <div class="cover-letter__actions">
                    ${match.replacements.map((value, index) => `<button type="button" class="primary" data-cl-fix="${HtmlUtils.escape(match.key)}" data-fix-index="${index}">${HtmlUtils.escape(value || "(entfernen)")}</button>`).join("")}
                    <button type="button" data-cl-ignore="${HtmlUtils.escape(match.key)}">Ignorieren</button>
                </div>
            </li>`).join("");
        return `${head}
            <p class="cover-letter__label">${check.matches.length} mögliche${check.matches.length === 1 ? "r Fehler" : " Fehler"} (LanguageTool) - Vorschlag anklicken übernimmt ihn</p>
            <ul class="cover-letter__findings">${items}</ul>`;
    }

    editArea(state) {
        const draft = state.draft;
        if (!draft.html) return "";
        const profile = state.profile;
        const template = profile.activeTemplate;
        const pageClass = `letter-page letter-page--${template.layout} letter-page--accent-${template.accent} letter-page--size-${template.fontSize}`;
        const summary = draft.confirmedAt
            ? `<span class="cover-letter__badge cover-letter__badge--ok">✓ bestätigt ${HtmlUtils.escape(state.formatDate(draft.confirmedAt))}</span>`
            : `<span class="cover-letter__badge cover-letter__badge--todo">noch nicht bestätigt</span>`;
        const contact = [profile.street, profile.cityLine, profile.phone ? `Tel. ${profile.phone}` : "", profile.email].filter(Boolean).map(HtmlUtils.escape).join(" · ");
        const returnLine = [profile.name, profile.street, profile.cityLine].filter(Boolean).map(HtmlUtils.escape).join(", ");
        return `
            <section class="cover-letter__edit" data-cl-edit aria-label="Anschreiben bearbeiten">
            <div class="cover-letter__edit-head">
                <h3 class="cover-letter__label">Anschreiben bearbeiten</h3>
                ${summary}
            </div>
            <div class="cover-letter__grid">
                <label class="cover-letter__field">
                    <span>Anschrift der Firma (eine Zeile je Zeile)</span>
                    <textarea data-draft-field="recipient" rows="5">${HtmlUtils.escape((draft.recipient ?? []).join("\n"))}</textarea>
                </label>
                <div class="cover-letter__stack">
                    <label class="cover-letter__field">
                        <span>Betreff</span>
                        <input type="text" data-draft-field="subject" value="${HtmlUtils.escape(draft.subject ?? "")}" spellcheck="true" lang="de">
                    </label>
                    <label class="cover-letter__field">
                        <span>Anlagen (optional)</span>
                        <input type="text" data-draft-field="attachments" value="${HtmlUtils.escape(draft.attachments ?? "")}" placeholder="z.B. Lebenslauf, Zeugnisse">
                    </label>
                </div>
            </div>

            <div class="cover-letter__toolbar" role="toolbar" aria-label="Text formatieren">
                <button type="button" data-cl-format="bold" title="Fett (Strg+B)"><strong>F</strong></button>
                <button type="button" data-cl-format="italic" title="Kursiv (Strg+I)"><em>K</em></button>
                <button type="button" data-cl-format="insertUnorderedList" title="Aufzählung">• Liste</button>
                <button type="button" data-cl-format="undo" title="Rückgängig (Strg+Z)">↶</button>
                <button type="button" data-cl-format="redo" title="Wiederholen (Strg+Y)">↷</button>
                <button type="button" class="cover-letter__check-button" data-cl-action="spellcheck" title="Rechtschreibung und Grammatik von Betreff, Brief und E-Mail prüfen (LanguageTool)">✓ Text prüfen</button>
                <span class="cover-letter__saved" data-cl-saved>${draft.updatedAt ? `gespeichert ${HtmlUtils.escape(state.formatTime(draft.updatedAt))}` : ""}</span>
            </div>

            <div class="cover-letter__check-panel" data-cl-check aria-live="polite">${this.checkPanel(state.check)}</div>

            <article class="${pageClass}" aria-label="Briefansicht (Vorlage ${HtmlUtils.escape(template.name)})">
                <header class="letter-page__head">
                    <strong class="letter-page__name">${HtmlUtils.escape(profile.name || "Dein Name")}</strong>
                    <span class="letter-page__contact">${contact || "Anschrift unter ⚙ Einstellungen → KI &amp; Anschreiben eintragen"}</span>
                </header>
                <div class="letter-page__address">
                    <small class="letter-page__return">${returnLine}</small>
                    <div data-cl-preview="recipient">${(draft.recipient ?? []).map(line => `<div>${HtmlUtils.escape(line)}</div>`).join("")}</div>
                </div>
                <div class="letter-page__date">${HtmlUtils.escape(state.dateLine)}</div>
                <div class="letter-page__subject" data-cl-preview="subject">${HtmlUtils.escape(draft.subject ?? "")}</div>
                <div class="letter-page__body" contenteditable="true" spellcheck="true" lang="de" data-cl-editor aria-label="Text des Anschreibens" role="textbox" aria-multiline="true">${draft.html}</div>
                <div class="letter-page__closing">${HtmlUtils.escape(template.closing)}</div>
                ${profile.signatureImage ? `<img class="letter-page__signature" src="${HtmlUtils.escape(profile.signatureImage)}" alt="">` : `<div class="letter-page__signature letter-page__signature--empty"></div>`}
                <div>${HtmlUtils.escape(profile.name)}</div>
                <div class="letter-page__attachments" data-cl-preview="attachments">${draft.attachments ? `<strong>Anlagen</strong> ${HtmlUtils.escape(draft.attachments)}` : ""}</div>
            </article>

            ${this.emailBlock(state)}

            <div class="cover-letter__actions cover-letter__actions--end">
                <button type="button" data-cl-action="pdf-download">PDF ansehen</button>
                <button type="button" class="primary" data-cl-action="confirm" ${state.busy ? "disabled" : ""}>Bestätigen und als Anschreiben speichern</button>
            </div>
            <p class="cover-letter__hint">„Bestätigen“ erzeugt das PDF mit Anschrift, Datum und Unterschrift und legt es oben unter „Dokumente → Anschreiben“ ab${state.draft.email?.text ? " - die E-Mail zusätzlich als Text unter „Dokumente → Email-Anschreiben“ (zum Öffnen und Kopieren)" : ""}. Der Entwurf bleibt hier zum Weiterbearbeiten.</p>
            </section>`;
    }
}
