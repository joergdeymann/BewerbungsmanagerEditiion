import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { ProfileModel } from "../../models/ProfileModel.js";

/**
 * Bereich "Anschreiben generieren" unter "Bewerbung & Ausgabe": eigene Angaben, Texte der Firma, eigene Unterlagen,
 * Regeln, Erstellen (KI-Chat, eigener Schlüssel, KI des Anbieters) und Bearbeiten in der Briefansicht.
 * Die Schritte sind aufklappbar; offen bleibt, was der Benutzer zuletzt offen hatte (state.open).
 */
export class CoverLetterTemplate {

    static CHATS = [
        ["ChatGPT", "https://chatgpt.com/"],
        ["Claude", "https://claude.ai/new"],
        ["Gemini", "https://gemini.google.com/app"],
        ["Le Chat (Mistral)", "https://chat.mistral.ai/chat"]
    ];

    /** Platzhalter in "Bewerbung & Ausgabe"; der Inhalt kommt nach dem Laden der eigenen Angaben. */
    static placeholder() {
        return `
            <div class="section-header">
                <div>
                    <span class="section-icon">✍️</span>
                    <div>
                        <h2>Anschreiben generieren</h2>
                        <p>Aus deinen Unterlagen und den Anforderungen der Firma schreibt eine KI einen Entwurf - du bearbeitest ihn und erzeugst das PDF.</p>
                    </div>
                </div>
            </div>
            <div id="coverLetterGenerator" class="cover-letter section-body" aria-live="polite">
                <p class="muted">Wird geladen ...</p>
            </div>`;
    }

    /**
     * @param {object} state Zustand (siehe CoverLetterSectionEvent.state()).
     * @returns {string} HTML.
     */
    render(state) {
        return [
            this.senderStep(state),
            this.companyStep(state),
            this.documentsStep(state),
            this.templateStep(state),
            this.createStep(state),
            this.editStep(state)
        ].join("");
    }

    step(id, title, summary, body, state, extraClass = "") {
        return `
            <details class="cover-letter__step ${extraClass}" data-step="${id}" ${state.open.has(id) ? "open" : ""}>
                <summary>
                    <span class="cover-letter__step-title">${title}</span>
                    <span class="cover-letter__step-state">${summary}</span>
                </summary>
                <div class="cover-letter__step-body">${body}</div>
            </details>`;
    }

    field(label, name, value, attributes = "") {
        return `
            <label class="cover-letter__field">
                <span>${label}</span>
                <input type="text" data-profile-field="${name}" value="${HtmlUtils.escape(value)}" ${attributes}>
            </label>`;
    }

    senderStep(state) {
        const profile = state.profile;
        const missing = profile.missing();
        const summary = missing.length
            ? `<span class="cover-letter__badge cover-letter__badge--todo">fehlt: ${HtmlUtils.escape(missing.join(", "))}</span>`
            : `<span class="cover-letter__badge cover-letter__badge--ok">✓ ${HtmlUtils.escape(profile.name)}</span>`;
        const signature = profile.signatureImage
            ? `<img class="cover-letter__signature" src="${HtmlUtils.escape(profile.signatureImage)}" alt="Deine Unterschrift">`
            : `<p class="muted">Noch keine Unterschrift. Am besten mit schwarzem Stift auf weißem Papier unterschreiben, fotografieren und das Bild hier wählen.</p>`;
        return this.step("sender", "1. Meine Angaben (Briefkopf)", summary, `
            <p class="cover-letter__hint">Gilt für alle Bewerbungen. Name, Anschrift und Unterschrift setzt die App erst ins PDF ein - sie gehen nicht an die KI.</p>
            <div class="cover-letter__grid">
                ${this.field("Vorname", "firstname", profile.firstname, 'autocomplete="given-name"')}
                ${this.field("Nachname", "lastname", profile.lastname, 'autocomplete="family-name"')}
                ${this.field("Straße und Hausnummer", "street", profile.street, 'autocomplete="street-address"')}
                ${this.field("PLZ", "zip", profile.zip, 'autocomplete="postal-code" inputmode="numeric"')}
                ${this.field("Ort", "city", profile.city, 'autocomplete="address-level2"')}
                ${this.field("Telefon", "phone", profile.phone, 'autocomplete="tel" inputmode="tel"')}
                ${this.field("E-Mail", "email", profile.email, 'autocomplete="email" inputmode="email"')}
            </div>
            <div class="cover-letter__signature-box">
                <span class="cover-letter__label">Unterschrift</span>
                ${signature}
                <div class="cover-letter__actions">
                    <input type="file" id="coverLetterSignatureFile" accept="image/*" hidden>
                    <button type="button" data-cl-action="signature-pick">${profile.signatureImage ? "Anderes Bild wählen" : "Bild wählen"}</button>
                    ${profile.signatureImage ? `<button type="button" class="danger" data-cl-action="signature-remove">Entfernen</button>` : ""}
                </div>
            </div>`, state);
    }

    textRow(entry, kind, checked) {
        const length = String(entry.text ?? "").length;
        return `
            <li class="cover-letter__text" data-text-id="${HtmlUtils.escape(entry.id)}" data-text-kind="${kind}">
                <div class="cover-letter__text-head">
                    <input type="checkbox" data-cl-toggle aria-label="Für dieses Anschreiben verwenden" ${checked ? "checked" : ""}>
                    <input type="text" class="cover-letter__text-title" data-cl-title value="${HtmlUtils.escape(entry.title)}" aria-label="Bezeichnung">
                    <span class="cover-letter__count" data-cl-count>${length.toLocaleString("de-DE")} Zeichen</span>
                    <button type="button" data-cl-action="text-edit" aria-expanded="false" title="Text ansehen und bearbeiten">✎</button>
                    <button type="button" class="danger" data-cl-action="text-remove" title="Entfernen" aria-label="Entfernen">×</button>
                </div>
                <textarea class="cover-letter__text-body" data-cl-text rows="8" hidden>${HtmlUtils.escape(entry.text)}</textarea>
            </li>`;
    }

    companyStep(state) {
        const texts = state.draft.companyTexts;
        const on = texts.filter(entry => entry.on !== false).length;
        return this.step("company", "2. Texte der Firma", `${on} von ${texts.length} ausgewählt`, `
            <p class="cover-letter__hint">Stellenanzeige, Anforderungen und was die Firma über sich schreibt. Vorgeschlagen aus den Daten dieser Bewerbung - Häkchen entfernen, was die KI nicht lesen soll.</p>
            ${texts.length ? `<ul class="cover-letter__texts">${texts.map(entry => this.textRow(entry, "company", entry.on !== false)).join("")}</ul>` : `<p class="muted">Keine Texte. Füge die Stellenanzeige ein oder lade sie als PDF.</p>`}
            <div class="cover-letter__actions">
                <button type="button" data-cl-action="company-add">+ Text einfügen</button>
                <button type="button" data-cl-action="company-pdf">+ aus PDF</button>
                <button type="button" data-cl-action="company-reload" title="Vorschläge aus Anzeige, Anforderungen und Firmendaten neu erstellen">Vorschläge neu laden</button>
                <input type="file" id="coverLetterCompanyPdf" accept="application/pdf,.pdf" hidden>
            </div>`, state);
    }

    documentsStep(state) {
        const texts = state.profile.documentTexts;
        const selected = texts.filter(entry => state.isDocumentSelected(entry.id)).length;
        const uploads = state.uploads.map(file => `<option value="${HtmlUtils.escape(file.link)}">${HtmlUtils.escape(file.name)}</option>`).join("");
        return this.step("documents", "3. Meine Unterlagen", `${selected} von ${texts.length} ausgewählt`, `
            <p class="cover-letter__hint">Lebenslauf, Zeugnisse, frühere Anschreiben als Text. Die Texte gelten für alle Bewerbungen; die Häkchen nur für diese. PDFs werden hier im Browser in Text umgewandelt - bitte prüfen und Unnötiges (z.B. Geburtsdatum, Adresse) löschen.</p>
            ${texts.length ? `<ul class="cover-letter__texts">${texts.map(entry => this.textRow(entry, "document", state.isDocumentSelected(entry.id))).join("")}</ul>` : `<p class="muted">Noch keine Unterlagen. Am wichtigsten ist der Lebenslauf.</p>`}
            <div class="cover-letter__actions">
                <button type="button" data-cl-action="document-add">+ Text einfügen</button>
                <button type="button" data-cl-action="document-pdf">+ PDF vom Rechner</button>
                <input type="file" id="coverLetterDocumentPdf" accept="application/pdf,.pdf" multiple hidden>
                ${uploads ? `
                <label class="cover-letter__inline">
                    <span>aus dieser Bewerbung:</span>
                    <select data-cl-upload-select aria-label="Hochgeladene PDF übernehmen">
                        <option value="">PDF wählen ...</option>
                        ${uploads}
                    </select>
                </label>` : ""}
            </div>`, state);
    }

    templateStep(state) {
        const profile = state.profile;
        const template = profile.activeTemplate;
        const options = profile.templates.map(item => `<option value="${HtmlUtils.escape(item.id)}" ${item.id === template.id ? "selected" : ""}>${HtmlUtils.escape(item.name || "Vorlage")}</option>`).join("");
        const layout = ProfileModel.LAYOUTS.map(([id, name, text]) => `
            <label class="cover-letter__mode cover-letter__mode--small ${template.layout === id ? "cover-letter__mode--active" : ""}">
                <input type="radio" name="coverLetterLayout" value="${id}" ${template.layout === id ? "checked" : ""}>
                <span><strong>${name}</strong><small>${text}</small></span>
            </label>`).join("");
        const accents = ProfileModel.ACCENTS.map(([id, name]) => `<option value="${id}" ${template.accent === id ? "selected" : ""}>${name}</option>`).join("");
        const sizes = ProfileModel.FONT_SIZES.map(size => `<option value="${size}" ${template.fontSize === size ? "selected" : ""}>${size} pt</option>`).join("");
        const count = String(template.rules ?? "").split("\n").filter(line => line.trim()).length;
        return this.step("template", "4. Vorlage (Regeln und Gestaltung)", `aktiv: <strong>${HtmlUtils.escape(template.name)}</strong>`, `
            <p class="cover-letter__hint">Die aktive Vorlage gilt für alle Anschreiben, die du ab jetzt erstellst. Mehrere Vorlagen sind praktisch, z.B. „kurz und sachlich“ und „ausführlich“. Änderungen werden sofort gespeichert.</p>
            <div class="cover-letter__actions">
                <label class="cover-letter__inline">
                    <span>Aktive Vorlage:</span>
                    <select data-cl-template-select aria-label="Aktive Vorlage">${options}</select>
                </label>
                <button type="button" data-cl-action="template-new">+ Neu</button>
                <button type="button" data-cl-action="template-copy">Kopieren</button>
                <button type="button" class="danger" data-cl-action="template-remove" ${profile.templates.length > 1 ? "" : "disabled"}>Löschen</button>
            </div>
            <div class="cover-letter__grid">
                <label class="cover-letter__field">
                    <span>Name der Vorlage</span>
                    <input type="text" data-template-field="name" value="${HtmlUtils.escape(template.name)}" maxlength="40">
                </label>
                <label class="cover-letter__field">
                    <span>Grußformel</span>
                    <input type="text" data-template-field="closing" value="${HtmlUtils.escape(template.closing)}" maxlength="60">
                </label>
            </div>
            <fieldset class="cover-letter__modes cover-letter__modes--three">
                <legend class="cover-letter__label">Gestaltung</legend>
                ${layout}
            </fieldset>
            <div class="cover-letter__actions">
                <label class="cover-letter__inline"><span>Schriftgröße:</span><select data-template-field="fontSize">${sizes}</select></label>
                <label class="cover-letter__inline"><span>Farbe (bei „Modern“):</span><select data-template-field="accent">${accents}</select></label>
            </div>
            <label class="cover-letter__field cover-letter__field--full">
                <span>Regeln für die KI (${count}, eine je Zeile)</span>
                <textarea class="cover-letter__rules" data-template-field="rules" rows="9">${HtmlUtils.escape(template.rules)}</textarea>
            </label>
            <div class="cover-letter__actions">
                <button type="button" data-cl-action="rules-reset" ${template.rules === ProfileModel.DEFAULT_RULES ? "disabled" : ""}>Regeln auf Standard</button>
            </div>`, state);
    }

    createStep(state) {
        // KI des Bewerbungsmanagers nur anbieten, wenn sie eingerichtet ist
        const serviceAvailable = Boolean(state.aiStatus?.serviceAvailable);
        const mode = state.profile.aiMode === "service" && !serviceAvailable ? "chat" : state.profile.aiMode;
        const option = (value, title, text) => `
            <label class="cover-letter__mode ${mode === value ? "cover-letter__mode--active" : ""}">
                <input type="radio" name="coverLetterMode" value="${value}" ${mode === value ? "checked" : ""}>
                <span><strong>${title}</strong><small ${value === "service" ? "data-cl-service" : ""}>${text}</small></span>
            </label>`;
        const hasDraft = !!state.draft.html;
        return this.step("create", "5. Anschreiben erstellen", hasDraft ? "Entwurf vorhanden" : "", `
            <fieldset class="cover-letter__modes">
                <legend class="cover-letter__label">Wie soll die KI angesprochen werden?</legend>
                ${option("chat", "Kostenlos über einen KI-Chat", "Auftrag kopieren, in ChatGPT, Claude, Gemini o.ä. einfügen, Antwort zurückkopieren. Kein Schlüssel nötig.")}
                ${option("openrouter", "OpenRouter (kostenlos)", "Eigener kostenloser Schlüssel ohne Kreditkarte, bis 50 Anschreiben am Tag. Die App fragt direkt.")}
                ${option("own", "Mistral (eigener Schlüssel)", "Eigener Schlüssel bei Mistral (EU), meist mit wenigen Euro Guthaben bei Mistral.")}
                ${serviceAvailable ? option("service", "KI des Bewerbungsmanagers", this.serviceText(state.aiStatus)) : ""}
            </fieldset>

            <label class="cover-letter__field cover-letter__field--wide">
                <span>Wunsch an die KI (optional)</span>
                <input type="text" data-draft-field="wish" value="${HtmlUtils.escape(state.draft.wish ?? "")}" placeholder="z.B. meine Erfahrung im Kundenservice betonen">
            </label>
            <label class="cover-letter__check">
                <input type="checkbox" data-cl-with-email ${state.draft.withEmail ? "checked" : ""}>
                <span>Auch ein kurzes E-Mail-Anschreiben schreiben (zum Verschicken der Unterlagen per E-Mail)</span>
            </label>
            ${hasDraft ? `
            <label class="cover-letter__check">
                <input type="checkbox" data-cl-revise ${state.revise ? "checked" : ""}>
                <span>Bisherigen Entwurf überarbeiten lassen (statt ganz neu)</span>
            </label>` : ""}
            ${state.truncated ? `<p class="cover-letter__warning">Die Texte sind sehr lang und werden für die KI gekürzt. Bitte Unnötiges abwählen.</p>` : ""}

            ${mode === "chat" ? this.chatMode(state) : ""}
            ${mode === "own" ? this.ownMode(state) : ""}
            ${mode === "openrouter" ? this.openRouterMode(state) : ""}
            ${mode === "service" ? this.serviceMode(state) : ""}

            <details class="cover-letter__prompt">
                <summary>Auftrag an die KI ansehen (${state.promptLength.toLocaleString("de-DE")} Zeichen)</summary>
                <textarea readonly rows="12" data-cl-prompt>${HtmlUtils.escape(state.promptText)}</textarea>
            </details>`, state);
    }

    static money(cents) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((cents ?? 0) / 100);
    }

    serviceText(status) {
        if (!status) return "Status wird geladen ...";
        if (!status.serviceAvailable) return "Derzeit nicht eingerichtet.";
        const price = `${CoverLetterTemplate.money(status.priceCents)} je Anschreiben aus deinem KI-Guthaben`;
        if (!status.loggedIn) return `${price} - mit Konto.`;
        return `${price}. Guthaben: ${CoverLetterTemplate.money(status.balanceCents)} (${status.letters} Anschreiben).`;
    }

    chatMode(state) {
        const links = CoverLetterTemplate.CHATS
            .map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`)
            .join(" · ");
        return `
            <ol class="cover-letter__howto">
                <li><button type="button" class="primary" data-cl-action="copy-prompt">Auftrag kopieren</button></li>
                <li>Einen KI-Chat öffnen, einfügen (Strg+V) und abschicken: ${links}</li>
                <li>Die Antwort kopieren und hier einfügen:</li>
            </ol>
            <textarea class="cover-letter__answer" data-cl-answer rows="7" placeholder="Antwort der KI hier einfügen ...">${HtmlUtils.escape(state.answer ?? "")}</textarea>
            <div class="cover-letter__actions">
                <button type="button" class="primary" data-cl-action="apply-answer">Antwort übernehmen</button>
            </div>
            <p class="cover-letter__hint">Hinweis: Im Chat gelten die Datenschutzregeln des jeweiligen Anbieters. Viele nutzen Eingaben kostenloser Konten zum Training - das lässt sich meist in den Einstellungen abschalten.</p>`;
    }

    keyField(label, key) {
        return `
            <div class="cover-letter__key">
                <label class="cover-letter__field cover-letter__field--wide">
                    <span>${label} ${key ? "(gespeichert)" : ""}</span>
                    <input type="password" data-cl-key autocomplete="off" spellcheck="false" placeholder="${key ? "•••• " + HtmlUtils.escape(key.slice(-4)) : "Schlüssel einfügen"}">
                </label>
                <div class="cover-letter__actions">
                    <button type="button" data-cl-action="key-save">Speichern</button>
                    ${key ? `<button type="button" class="danger" data-cl-action="key-remove">Löschen</button>` : ""}
                </div>
            </div>
            <p class="cover-letter__hint">Der Schlüssel bleibt nur in diesem Browser (nicht im Konto, nicht in der Datensicherung). Unser Server reicht ihn bei der Anfrage nur durch.</p>`;
    }

    generateButton(state, ready) {
        return `
            <div class="cover-letter__actions">
                <button type="button" class="primary" data-cl-action="generate" ${ready && !state.busy ? "" : "disabled"}>${state.busy ? "KI schreibt ..." : state.draft.html ? "Neu erstellen" : "Anschreiben erstellen"}</button>
            </div>`;
    }

    openRouterMode(state) {
        const key = state.ownKeys.openrouter;
        return `
            ${this.keyField("Dein OpenRouter-Schlüssel", key)}
            <label class="cover-letter__field cover-letter__field--wide">
                <span>Modell (kostenlos)</span>
                <input type="text" data-cl-model value="${HtmlUtils.escape(state.openRouterModel)}" spellcheck="false" placeholder="openrouter/free">
            </label>
            <p class="cover-letter__hint"><code>openrouter/free</code> nimmt jeweils ein gerade verfügbares kostenloses Modell - die Qualität kann daher schwanken. Gefällt ein bestimmtes Modell, kannst du seinen Namen (endet auf <code>:free</code>) von <a href="https://openrouter.ai/models?max_price=0" target="_blank" rel="noopener noreferrer">openrouter.ai/models</a> eintragen.</p>
            <details class="cover-letter__help">
                <summary>Anleitung: kostenlosen Schlüssel bei OpenRouter holen (ca. 3 Minuten, ohne Kreditkarte)</summary>
                <ol>
                    <li><a href="https://openrouter.ai" target="_blank" rel="noopener noreferrer">openrouter.ai</a> öffnen und oben rechts auf <strong>Sign up</strong> - mit E-Mail, Google oder GitHub.</li>
                    <li>Oben rechts auf dein Profil &rarr; <strong>Keys</strong> &rarr; <strong>Create Key</strong>, einen Namen vergeben (z.B. Bewerbungsmanager). Ein Limit ist nicht nötig. Den Schlüssel (beginnt mit <code>sk-or-</code>) kopieren - er wird nur einmal angezeigt.</li>
                    <li>Hier oben einfügen und <strong>Speichern</strong>. Kein Guthaben aufladen - die kostenlosen Modelle gehen ohne.</li>
                </ol>
                <p>Kostenlos sind bis zu 20 Anfragen je Minute und 50 je Tag. Meldet OpenRouter „kein Anbieter verfügbar“, unter Settings &rarr; Privacy die kostenlosen Modelle erlauben.</p>
                <p><strong>Wichtig zum Datenschutz:</strong> Anbieter kostenloser Modelle dürfen Eingaben oft speichern und zum Training nutzen, und sie sitzen meist außerhalb der EU. Schicke daher keine unnötigen persönlichen Angaben mit (z.B. Geburtsdatum oder Anschrift aus dem Lebenslauf löschen).</p>
            </details>
            ${this.generateButton(state, !!key)}`;
    }

    ownMode(state) {
        return `
            ${this.keyField("Dein Mistral-API-Schlüssel", state.ownKeys.own)}
            <details class="cover-letter__help">
                <summary>Anleitung: Schlüssel bei Mistral holen (ca. 5 Minuten)</summary>
                <ol>
                    <li><a href="https://console.mistral.ai" target="_blank" rel="noopener noreferrer">console.mistral.ai</a> öffnen und ein Konto anlegen (E-Mail, ggf. Handynummer zur Bestätigung).</li>
                    <li>Im Bereich Admin links <strong>API &rarr; API-Schlüssel</strong> &rarr; <strong>Neuer Schlüssel</strong>, einen Namen vergeben (z.B. Bewerbungsmanager), Schlüssel kopieren - er wird nur einmal angezeigt.</li>
                    <li>Hier oben einfügen und <strong>Speichern</strong>, dann einmal \"Anschreiben erstellen\" ausprobieren.</li>
                    <li>Meldet die App, dass bei Mistral Guthaben fehlt: Bei Mistral im Bereich <strong>Admin</strong> unter <strong>Abrechnung &rarr; Abrechnung</strong> Credits kaufen (wenige Euro reichen für sehr viele Anschreiben) und unter <strong>Abrechnung &rarr; Abonnement</strong> <strong>API Pay-as-you-go</strong> aktivieren.</li>
                </ol>
                <p>Mistral hat seine Tarife geändert: Ob Anfragen im kostenlosen \"Free mode\" gehen, hängt vom Konto ab. Ganz ohne Kosten geht es sicher über <strong>OpenRouter</strong> oder einen <strong>KI-Chat</strong>.</p>
                <p><strong>Wichtig zum Datenschutz:</strong> Mistral darf Anfragen je nach Tarif zum Training nutzen (also auch Auszüge aus deinem Lebenslauf). Abschalten: Admin &rarr; API &rarr; Datenschutz.</p>
            </details>
            ${this.generateButton(state, !!state.ownKeys.own)}`;
    }

    serviceMode(state) {
        const status = state.aiStatus;
        const ready = status?.serviceAvailable && status.loggedIn && status.balanceCents >= status.priceCents;
        let hint = "";
        if (status && !status.serviceAvailable) hint = "Die KI des Bewerbungsmanagers ist derzeit nicht eingerichtet. Der Weg über einen KI-Chat funktioniert immer.";
        else if (status && !status.loggedIn) hint = `Bitte <a href="#/konto">anmelden</a>. Die KI des Bewerbungsmanagers wird aus dem KI-Guthaben deines Kontos bezahlt.`;
        else if (status && status.balanceCents < status.priceCents) hint = "Dein KI-Guthaben reicht nicht für ein Anschreiben. Bitte aufladen (5, 10 oder 20 €).";
        return `
            ${hint ? `<p class="cover-letter__warning">${hint}</p>` : ""}
            <p class="cover-letter__hint">Anbieter: Mistral AI (Frankreich, EU), ohne Nutzung zum Training. ${status?.serviceAvailable ? `Je Anschreiben werden ${CoverLetterTemplate.money(status.priceCents)} abgebucht; misslingt die Anfrage, wird der Betrag zurückgebucht.` : ""}</p>
            <div class="cover-letter__actions">
                <button type="button" class="primary" data-cl-action="generate" ${ready && !state.busy ? "" : "disabled"}>${state.busy ? "KI schreibt ..." : state.draft.html ? "Neu erstellen" : "Anschreiben erstellen"}</button>
                ${status?.serviceAvailable && status.loggedIn ? `<button type="button" data-cl-action="credit-topup">Guthaben aufladen</button>` : ""}
            </div>`;
    }

    /** E-Mail-Anschreiben: Betreff und Text bearbeiten, Unterschrift wird angehängt, kopieren oder im Mailprogramm öffnen. */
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

    editStep(state) {
        const draft = state.draft;
        if (!draft.html) {
            return this.step("edit", "6. Bearbeiten und PDF", "noch kein Entwurf", `<p class="muted">Sobald die KI geantwortet hat, erscheint hier das Anschreiben in der Briefansicht zum Bearbeiten.</p>`, state);
        }
        const profile = state.profile;
        const template = profile.activeTemplate;
        const pageClass = `letter-page letter-page--${template.layout} letter-page--accent-${template.accent} letter-page--size-${template.fontSize}`;
        const summary = draft.confirmedAt
            ? `<span class="cover-letter__badge cover-letter__badge--ok">✓ bestätigt ${HtmlUtils.escape(state.formatDate(draft.confirmedAt))}</span>`
            : `<span class="cover-letter__badge cover-letter__badge--todo">noch nicht bestätigt</span>`;
        const contact = [profile.street, profile.cityLine, profile.phone ? `Tel. ${profile.phone}` : "", profile.email].filter(Boolean).map(HtmlUtils.escape).join(" · ");
        const returnLine = [profile.name, profile.street, profile.cityLine].filter(Boolean).map(HtmlUtils.escape).join(", ");
        return this.step("edit", "6. Bearbeiten und PDF", summary, `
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
                    <span class="letter-page__contact">${contact || "Anschrift unter 1. eintragen"}</span>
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
            <p class="cover-letter__hint">„Bestätigen“ erzeugt das PDF mit Anschrift, Datum und Unterschrift und legt es oben unter „Dokumente → Anschreiben“ ab. Der Entwurf bleibt hier zum Weiterbearbeiten.</p>`, state, "cover-letter__step--edit");
    }
}
