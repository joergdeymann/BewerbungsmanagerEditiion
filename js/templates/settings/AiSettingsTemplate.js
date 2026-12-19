import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { ProfileModel } from "../../models/ProfileModel.js";
import { CoverLetterSources } from "../../ui/coverletter/CoverLetterSources.js";

/**
 * Einstellungen → "KI & Anschreiben" (auch ohne Anmeldung): Absender und Unterschrift, Vorlagen, KI-Weg mit
 * Schlüsseln und Anleitungen, und welche Bereiche die KI lesen darf. Gilt für alle Bewerbungen (ProfileModel).
 * Gleiche Bausteine und Klassen wie der Bereich "Anschreiben generieren" (css/content/cover-letter.css).
 */
export class AiSettingsTemplate {

    static CHATS = [
        ["ChatGPT", "https://chatgpt.com/"],
        ["Claude", "https://claude.ai/new"],
        ["Gemini", "https://gemini.google.com/app"],
        ["Le Chat (Mistral)", "https://chat.mistral.ai/chat"]
    ];

    render(state) {
        return `
            <section class="subsection-display content-frame ai-settings-page">
                <section class="section-header">
                    <div>
                        <span class="section-icon">✍️</span>
                        <div>
                            <h2>KI &amp; Anschreiben</h2>
                            <p>Einstellungen für \"Anschreiben generieren\" - gelten für alle Bewerbungen</p>
                        </div>
                    </div>
                </section>
                <div class="section-body cover-letter" id="aiSettings">
                    ${this.senderStep(state)}
                    ${this.templateStep(state)}
                    ${this.modeStep(state)}
                    ${this.sourcesStep(state)}
                </div>
            </section>`;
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
        const open = profile.incomplete().filter(entry => !missing.includes(entry));
        const summary = missing.length
            ? `<span class="cover-letter__badge cover-letter__badge--todo">fehlt: ${HtmlUtils.escape(profile.incomplete().join(", "))}</span>`
            : `<span class="cover-letter__badge cover-letter__badge--ok">✓ ${HtmlUtils.escape(profile.name)}</span>${open.length ? ` <span class="cover-letter__badge cover-letter__badge--todo">offen: ${HtmlUtils.escape(open.join(", "))}</span>` : ""}`;
        const signature = profile.signatureImage
            ? `<img class="cover-letter__signature" src="${HtmlUtils.escape(profile.signatureImage)}" alt="Deine Unterschrift">`
            : `<p class="muted">Noch keine Unterschrift. Am besten mit schwarzem Stift auf weißem Papier unterschreiben, fotografieren und das Bild hier wählen.</p>`;
        return this.step("sender", "Absender und Unterschrift", summary, `
            <p class="cover-letter__hint">Gilt für alle Bewerbungen. Name, Anschrift und Unterschrift setzt die App erst ins PDF ein - sie gehen nicht an die KI und werden zusätzlich aus deinen Unterlagen herausgefiltert. Leere Felder füllt die App aus deinem hochgeladenen Lebenslauf.</p>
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
        return this.step("template", "Vorlagen (Regeln und Gestaltung)", `aktiv: <strong>${HtmlUtils.escape(template.name)}</strong>`, `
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

    modeStep(state) {
        // KI des Bewerbungsmanagers nur anbieten, wenn sie eingerichtet ist
        const serviceAvailable = Boolean(state.aiStatus?.serviceAvailable);
        const mode = state.profile.aiMode === "service" && !serviceAvailable ? "chat" : state.profile.aiMode;
        const names = { chat: "KI-Chat (kostenlos)", openrouter: "OpenRouter (kostenlos)", own: "Mistral (eigener Schlüssel)", service: "KI des Bewerbungsmanagers" };
        const option = (value, title, text) => `
            <label class="cover-letter__mode ${mode === value ? "cover-letter__mode--active" : ""}">
                <input type="radio" name="coverLetterMode" value="${value}" ${mode === value ? "checked" : ""}>
                <span><strong>${title}</strong><small ${value === "service" ? "data-cl-service" : ""}>${text}</small></span>
            </label>`;
        const links = AiSettingsTemplate.CHATS.map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`).join(" · ");
        return this.step("mode", "KI-Weg und Schlüssel", `aktiv: <strong>${names[mode]}</strong>`, `
            <fieldset class="cover-letter__modes">
                <legend class="cover-letter__label">Wie soll die KI angesprochen werden?</legend>
                ${option("chat", "Kostenlos über einen KI-Chat", "Auftrag kopieren, in ChatGPT, Claude, Gemini o.ä. einfügen, Antwort zurückkopieren. Kein Schlüssel nötig.")}
                ${option("openrouter", "OpenRouter (kostenlos)", "Eigener kostenloser Schlüssel ohne Kreditkarte, bis 50 Anschreiben am Tag. Die App fragt direkt.")}
                ${option("own", "Mistral (eigener Schlüssel)", "Eigener Schlüssel bei Mistral (EU), meist mit wenigen Euro Guthaben bei Mistral.")}
                ${serviceAvailable ? option("service", "KI des Bewerbungsmanagers", this.serviceText(state.aiStatus)) : ""}
            </fieldset>
            ${mode === "chat" ? `<p class="cover-letter__hint">Beim Erstellen kopierst du den Auftrag und fügst ihn in einen Chat ein: ${links}. Im Chat gelten die Datenschutzregeln des jeweiligen Anbieters; viele nutzen Eingaben kostenloser Konten zum Training - das lässt sich meist in den Einstellungen dort abschalten.</p>` : ""}
            ${mode === "own" ? this.ownMode(state) : ""}
            ${mode === "openrouter" ? this.openRouterMode(state) : ""}
            ${mode === "service" ? this.serviceMode(state) : ""}`, state);
    }

    static money(cents) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((cents ?? 0) / 100);
    }

    serviceText(status) {
        if (!status) return "Status wird geladen ...";
        if (!status.serviceAvailable) return "Derzeit nicht eingerichtet.";
        const price = `${AiSettingsTemplate.money(status.priceCents)} je Anschreiben aus deinem KI-Guthaben`;
        if (!status.loggedIn) return `${price} - mit Konto.`;
        return `${price}. Guthaben: ${AiSettingsTemplate.money(status.balanceCents)} (${status.letters} Anschreiben).`;
    }

    keyField(label, key) {
        return `
            <div class="cover-letter__key">
                <label class="cover-letter__field cover-letter__field--wide">
                    <span>${label} ${key ? "(gespeichert)" : ""}</span>
                    <input type="password" data-cl-key autocomplete="off" spellcheck="false" placeholder="${key ? "•••• " + HtmlUtils.escape(key.slice(-4)) : "Schlüssel einfügen"}">
                </label>
                <div class="cover-letter__actions">
                    ${key ? `<button type="button" class="danger" data-cl-action="key-remove">Löschen</button>` : ""}
                </div>
            </div>
            <p class="cover-letter__hint">Einfügen genügt - gespeichert wird beim Verlassen des Feldes. Der Schlüssel bleibt nur in diesem Browser (nicht im Konto, nicht in der Datensicherung). Unser Server reicht ihn bei der Anfrage nur durch.</p>`;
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
                    <li>Hier oben einfügen - wird beim Verlassen des Feldes gespeichert. Kein Guthaben aufladen - die kostenlosen Modelle gehen ohne.</li>
                </ol>
                <p>Kostenlos sind bis zu 20 Anfragen je Minute und 50 je Tag. Meldet OpenRouter „kein Anbieter verfügbar“, unter Settings &rarr; Privacy die kostenlosen Modelle erlauben.</p>
                <p><strong>Wichtig zum Datenschutz:</strong> Anbieter kostenloser Modelle dürfen Eingaben oft speichern und zum Training nutzen, und sie sitzen meist außerhalb der EU. Schicke daher keine unnötigen persönlichen Angaben mit (z.B. Geburtsdatum oder Anschrift aus dem Lebenslauf löschen).</p>
            </details>
            `;
    }

    ownMode(state) {
        return `
            ${this.keyField("Dein Mistral-API-Schlüssel", state.ownKeys.own)}
            <details class="cover-letter__help">
                <summary>Anleitung: Schlüssel bei Mistral holen (ca. 5 Minuten)</summary>
                <ol>
                    <li><a href="https://console.mistral.ai" target="_blank" rel="noopener noreferrer">console.mistral.ai</a> öffnen und ein Konto anlegen (E-Mail, ggf. Handynummer zur Bestätigung).</li>
                    <li>Im Bereich Admin links <strong>API &rarr; API-Schlüssel</strong> &rarr; <strong>Neuer Schlüssel</strong>, einen Namen vergeben (z.B. Bewerbungsmanager), Schlüssel kopieren - er wird nur einmal angezeigt.</li>
                    <li>Hier oben einfügen (wird beim Verlassen des Feldes gespeichert), dann einmal \"Anschreiben erstellen\" ausprobieren.</li>
                    <li>Meldet die App, dass bei Mistral Guthaben fehlt: Bei Mistral im Bereich <strong>Admin</strong> unter <strong>Abrechnung &rarr; Abrechnung</strong> Credits kaufen (wenige Euro reichen für sehr viele Anschreiben) und unter <strong>Abrechnung &rarr; Abonnement</strong> <strong>API Pay-as-you-go</strong> aktivieren.</li>
                </ol>
                <p>Mistral hat seine Tarife geändert: Ob Anfragen im kostenlosen \"Free mode\" gehen, hängt vom Konto ab. Ganz ohne Kosten geht es sicher über <strong>OpenRouter</strong> oder einen <strong>KI-Chat</strong>.</p>
                <p><strong>Wichtig zum Datenschutz:</strong> Mistral darf Anfragen je nach Tarif zum Training nutzen (also auch Auszüge aus deinem Lebenslauf). Abschalten: Admin &rarr; API &rarr; Datenschutz.</p>
            </details>
            `;
    }

    serviceMode(state) {
        const status = state.aiStatus;
        let hint = "";
        if (status && !status.loggedIn) hint = `Bitte <a href="#/konto">anmelden</a>. Die KI des Bewerbungsmanagers wird aus dem KI-Guthaben deines Kontos bezahlt.`;
        else if (status && status.balanceCents < status.priceCents) hint = "Dein KI-Guthaben reicht nicht für ein Anschreiben. Bitte aufladen.";
        return `
            ${hint ? `<p class="cover-letter__warning">${hint}</p>` : ""}
            <p class="cover-letter__hint">Anbieter: Mistral AI (Frankreich, EU), ohne Nutzung zum Training. ${status?.serviceAvailable ? `Je Anschreiben werden ${AiSettingsTemplate.money(status.priceCents)} abgebucht; misslingt die Anfrage, wird der Betrag zurückgebucht.` : ""}</p>
            ${status?.loggedIn ? `<div class="cover-letter__actions"><button type="button" data-cl-action="credit-topup">KI-Guthaben ansehen und aufladen</button></div>` : ""}`;
    }

    /** Welche Bereiche die KI lesen darf (standardmäßig alle). */
    sourcesStep(state) {
        const allowed = state.profile.aiSources;
        const count = CoverLetterSources.AREAS.filter(([id]) => allowed[id] !== false).length;
        const rows = CoverLetterSources.AREAS.map(([id, name, text]) => `
            <label class="cover-letter__check cover-letter__check--area">
                <input type="checkbox" data-ai-source="${id}" ${allowed[id] !== false ? "checked" : ""}>
                <span><strong>${name}</strong> <small>${text}</small></span>
            </label>`).join("");
        return this.step("sources", "Was darf die KI lesen?", `${count} von ${CoverLetterSources.AREAS.length} Bereichen`, `
            <p class="cover-letter__hint">Nur angehakte Bereiche werden für die KI aufbereitet. Persönliche Angaben (Namen und Kontaktdaten der Ansprechpartner, deine Anschrift, Telefon, E-Mail, Geburtsdatum ...) werden in jedem Fall vorher herausgefiltert. Ansprechpartner und Anschrift setzt die App erst nach der KI selbst ein. Je Bewerbung kannst du unter \"KI-Dokumente anpassen\" einzelne Texte zusätzlich abwählen.</p>
            <div class="cover-letter__areas">${rows}</div>
            <h4>Fehlende Felder mit KI ergänzen (beim Import)</h4>
            <label class="cover-letter__check cover-letter__check--area">
                <input type="checkbox" data-ai-share ${state.profile.aiShareSamples !== false ? "checked" : ""}>
                <span><strong>Anzeigen zur Verbesserung der Erkennung teilen</strong> <small>Nutzt du beim Import "Fehlende Felder mit KI ergänzen", wird der Text der Anzeige ohne Bezug zu dir gespeichert - mit den Feldern, die nicht erkannt wurden, und dem, was die KI gefunden hat. So lernt die automatische Erkennung dazu. Deine eigenen Angaben und Unterlagen werden nie geteilt.</small></span>
            </label>`, state);
    }
}
