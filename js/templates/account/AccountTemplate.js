import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { QrCode } from "../../utils/QrCode.js";

const esc = value => HtmlUtils.escape(String(value ?? ""));

/**
 * Seite "Konto" (#/konto): Zustände abgemeldet, Link geöffnet (Einrichtung oder zweiter Schritt),
 * Wiederherstellungscodes, angemeldet.
 */
export class AccountTemplate {

    /**
     * @param {object} state Zustand der Seite (siehe AccountView).
     * @returns {string} HTML.
     */
    render(state) {
        const body = {
            loading: () => `<p class="muted">Wird geladen ...</p>`,
            loggedOut: () => this.loggedOut(state),
            setup: () => this.setup(state),
            secondFactor: () => this.secondFactor(state),
            codes: () => this.codes(state),
            loggedIn: () => this.loggedIn(state)
        }[state.name]?.() ?? "";

        return `
            <section class="subsection-display content-frame account-page">
                <section class="section-header">
                    <div>
                        <span class="section-icon">👤</span>
                        <div>
                            <h2>Mein Konto</h2>
                            <p>${state.name === "loggedIn" ? "Angemeldet - deine Daten werden mit dem Server abgeglichen" : "Ohne Konto bleiben deine Daten nur in diesem Browser"}</p>
                        </div>
                    </div>
                    ${state.name === "loggedIn" && state.me?.email ? `<span class="account-header-email" title="Angemeldet als">${esc(state.me.email)}</span>` : ""}
                </section>
                <section class="section-body">
                    ${body}
                    <div class="field"><div id="accountStatus" class="data-status" role="status" aria-live="polite">${this.status(state.message, state.messageType)}</div></div>
                </section>
            </section>
        `;
    }

    /**
     * QR-Code zum Scannen mit der Code-App, darunter Ersatz: Link (auf dem Handy) und Schlüssel zum Abtippen.
     * @param {{secret: string, uri: string}} totp Angaben vom Server.
     * @returns {string} HTML.
     */
    totpQr(totp) {
        let qr = "";
        try {
            qr = `<div class="account-qr">${QrCode.encode(totp.uri, "M").toSvg()}</div>`;
        } catch {
            qr = "";
        }
        return `
            ${qr}
            <details class="account-qr-fallback">
                <summary>Scannen geht nicht?</summary>
                <p>Auf dem Handy: <a href="${esc(totp.uri)}">direkt in der Code-App öffnen</a>.
                   Oder diesen Schlüssel in der App eingeben (zeitbasiert, 6 Ziffern):</p>
                <p class="account-secret">${esc(totp.secret)}</p>
            </details>
        `;
    }

    status(text, type = "info") {
        if (!text) return "";
        return `<p class="data-status--${type}">${esc(text).replace(/\n/g, "<br>")}</p>`;
    }

    loggedOut(state) {
        return `
            <div class="field">
                <label>Anmelden oder Konto anlegen</label>
                <p class="muted">
                    Mit Konto werden deine Bewerbungen und Dateien auf dem Server gesichert und sind auf allen
                    Geräten da. Du bekommst einen Link per E-Mail, danach richtest du einen Passkey
                    (Fingerabdruck, Gesicht oder PIN des Geräts) oder eine Code-App ein.
                </p>
                <form id="accountStartForm" class="url-input-row">
                    <input id="accountEmail" type="email" autocomplete="email" required placeholder="name@beispiel.de" value="${esc(state.email)}">
                    <button type="submit" class="primary">Link senden</button>
                </form>
                <p class="muted">Mit dem Anlegen eines Kontos gilt die <a href="#/datenschutz">Datenschutzerklärung</a>.
                   Ohne Konto werden hochgeladene Dateien nach 30 Tagen ohne Nutzung gelöscht; mit Konto bleiben deine Daten erhalten.
                   Vor Wartungen schicken wir dir eine kurze E-Mail mit den Neuerungen - du kannst ihr jederzeit kostenlos widersprechen (Link in der E-Mail oder unter Mein Konto → E-Mails).</p>
                ${state.devLink ? `<p class="account-devlink">Entwicklung (kein Mailserver eingestellt): <a href="${esc(state.devLink)}">Link öffnen</a></p>` : ""}
            </div>
            ${state.passkeySupported ? `
                <div class="field">
                    <label>Schon ein Konto mit Passkey?</label>
                    <div><button type="button" class="secondary" id="accountPasskeyLogin">Mit Passkey anmelden</button></div>
                </div>` : ""}
        `;
    }

    setup(state) {
        const totp = state.totp;
        return `
            ${state.recovered ? `
                <div class="field"><p class="data-status--ok account-notice">Der Zugang wurde zurückgesetzt, deine Daten sind erhalten.
                    Richte jetzt einen neuen Passkey oder eine Code-App ein.</p></div>` : ""}
            <div class="field">
                <label>E-Mail bestätigt: ${esc(state.email)}</label>
                <p>Jetzt noch einen zweiten Schutz einrichten. Am einfachsten ist ein Passkey: Dein Gerät fragt
                   nach Fingerabdruck, Gesicht oder PIN.<br>Du brauchst kein Kennwort.</p>
                ${state.passkeySupported
                    ? `<div><button type="button" class="primary" id="accountCreatePasskey">Passkey einrichten (empfohlen)</button></div>`
                    : `<p class="muted">Dieser Browser oder diese Adresse kann keine Passkeys (nötig: https oder http://localhost).</p>`}
            </div>
            <div class="field">
                <label>Oder: Code-App (Google Authenticator, Microsoft Authenticator, 2FAS ...)</label>
                ${totp ? `
                    <p>1. In der Code-App "Konto hinzufügen" wählen und diesen QR-Code scannen:</p>
                    ${this.totpQr(totp)}
                    <p>2. Den 6-stelligen Code aus der App eingeben:</p>
                    <form id="accountTotpConfirmForm" class="url-input-row">
                        <input id="accountTotpCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9 ]*" placeholder="123456" required>
                        <button type="submit" class="primary">Bestätigen</button>
                    </form>`
                    : `<div><button type="button" class="secondary" id="accountTotpSetup">Code-App verwenden</button></div>`}
            </div>
        `;
    }

    secondFactor(state) {
        const methods = state.methods ?? {};
        return `
            <div class="field">
                <label>Anmelden als ${esc(state.email)}</label>
                <p>Bitte bestätige die Anmeldung mit deinem zweiten Schutz.</p>
                ${methods.passkey && state.passkeySupported
                    ? `<div><button type="button" class="primary" id="accountSecondPasskey">Mit Passkey bestätigen</button></div>` : ""}
            </div>
            ${methods.totp ? `
                <div class="field">
                    <label>Code aus der Code-App</label>
                    <form id="accountTotpLoginForm" class="url-input-row">
                        <input id="accountTotpLoginCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9 ]*" placeholder="123456" required>
                        <button type="submit" class="${methods.passkey ? "secondary" : "primary"}">Anmelden</button>
                    </form>
                </div>` : ""}
            <div class="field">
                <label>Kein Zugriff auf Passkey oder Code-App?</label>
                <form id="accountRecoveryForm" class="url-input-row">
                    <input id="accountRecoveryCode" autocomplete="off" placeholder="XXXXX-XXXXX" required>
                    <button type="submit" class="secondary">Mit Wiederherstellungscode anmelden</button>
                </form>
            </div>
            <div class="field">
                <label>Alles verloren (auch die Wiederherstellungscodes)?</label>
                ${state.accessRecovery ? `
                    <p class="data-status--info account-notice">Die Wiederherstellung ist angefordert. Am
                       <strong>${esc(this.dateTime(state.accessRecovery.readyAt))}</strong> bekommst du automatisch eine
                       E-Mail mit einem Link (24 Stunden gültig), über den du einen neuen Passkey oder eine Code-App einrichtest.</p>` : `
                    <p class="muted">Passkey verloren oder kein Zugriff mehr auf die Code-App? Du kannst den Zugang
                       zurücksetzen lassen; deine Daten bleiben erhalten. Zum Schutz vor fremdem Zugriff gilt eine
                       Wartezeit von 3 Tagen - danach kommt eine E-Mail mit einem Link (24 Stunden gültig). Meldest du dich
                       in der Zeit doch mit Passkey oder Code an, wird abgebrochen.</p>
                    <div><button type="button" class="secondary" id="accountAccessRecovery">Zugang wiederherstellen</button></div>`}
            </div>
        `;
    }

    codes(state) {
        return `
            <div class="field">
                <label>Deine Wiederherstellungscodes</label>
                <p>Damit kommst du in dein Konto, wenn Passkey und Code-App nicht verfügbar sind (z.B. neues Handy).
                   <strong>Jeder Code gilt einmal. Diese Codes werden nur jetzt angezeigt.</strong></p>
                <ol class="account-codes">${state.codes.map(code => `<li>${esc(code)}</li>`).join("")}</ol>
                <div class="account-buttons">
                    <button type="button" class="secondary" id="accountDownloadCodes">Als Datei herunterladen</button>
                    <button type="button" class="secondary" id="accountCopyCodes">Kopieren</button>
                </div>
                <label class="data-option"><input type="checkbox" id="accountCodesSaved"> Ich habe die Codes sicher aufbewahrt</label>
                <div><button type="button" class="primary" id="accountCodesDone" disabled>Weiter</button></div>
            </div>
        `;
    }

    /** Bereiche der Kontoseite (Reiter); die Ansicht merkt sich den gewählten. */
    static AREAS = [
        { id: "zahlung", label: "Zahlung" },
        { id: "guthaben", label: "KI-Guthaben" },
        { id: "login", label: "Login" },
        { id: "daten", label: "Persönliche Daten" },
        { id: "emails", label: "E-Mails" },
        { id: "loeschen", label: "Löschen" }
    ];

    loggedIn(state) {
        const me = state.me;
        const sync = state.sync ?? {};
        const area = AccountTemplate.AREAS.some(item => item.id === state.area) ? state.area : "zahlung";
        const open = id => `class="account-area" data-account-area="${id}" role="tabpanel" ${id === area ? "" : "hidden"}`;
        return `
            <nav class="account-tabs" role="tablist" aria-label="Bereiche des Kontos">
                ${AccountTemplate.AREAS.map(item => `<button type="button" role="tab" class="account-tab${item.id === area ? " account-tab--active" : ""}"
                    data-account-tab="${item.id}" aria-selected="${item.id === area}">${item.label}</button>`).join("")}
            </nav>

            <div ${open("zahlung")}>
                ${this.contract(me)}
                <div id="paymentBlock" class="account-payment"></div>
                ${this.cancellable(me) ? `
                    <details class="payment-fold account-cancel-fold">
                        <summary><span>Vertrag kündigen</span><small>Erstattung für volle Restmonate</small></summary>
                        <div id="cancelBlock"></div>
                    </details>` : ""}
                <p class="account-legal"><a href="#/agb">AGB</a> · <a href="#/widerruf">Widerrufsbelehrung</a></p>
            </div>

            <div ${open("guthaben")}>
                ${this.card({
                    title: "KI-Guthaben für Anschreiben",
                    body: `<div id="creditInfo" class="account-credit" aria-live="polite"><p class="muted">Wird geladen ...</p></div>`,
                    text: "Mit dem Guthaben schreibt die KI des Bewerbungsmanagers (Mistral, EU) deine Anschreiben direkt in der App - unter einer Bewerbung bei \"Bewerbung & Ausgabe\" → \"Anschreiben generieren\". Je Anschreiben wird ein fester Betrag abgebucht; misslingt die Anfrage, wird er zurückgebucht. Das Guthaben verfällt nicht. Kostenlos geht es weiterhin über einen KI-Chat oder einen eigenen Schlüssel."
                })}
                <div id="creditBlock" class="account-payment"></div>
            </div>

            <div ${open("daten")}>
                ${this.card({
                    title: "Dein Konto",
                    badge: sync.error ? ["error", "Abgleich gestört"] : sync.lastSync ? ["ok", "Abgeglichen"] : ["neutral", "Noch nicht abgeglichen"],
                    body: `
                        <dl class="account-stats account-stats--two">
                            <div class="account-stat"><dt>Angemeldet als</dt><dd>${esc(me.email)}</dd></div>
                            <div class="account-stat"><dt>Letzter Abgleich mit dem Server</dt><dd>${sync.lastSync ? esc(sync.lastSync) : "-"}</dd></div>
                        </dl>
                        ${sync.error ? `<p class="account-card-text account-card-text--error">Fehler: ${esc(sync.error)}</p>` : ""}`,
                    text: "Deine Bewerbungen und Kontakte werden automatisch abgeglichen, solange eine Laufzeit bezahlt ist.",
                    actions: `<button type="button" class="secondary" id="accountSyncNow">Jetzt abgleichen</button>`
                })}
                ${this.card({
                    title: "Rechnungsadresse",
                    text: "Gibst du bei der nächsten Bestellung unter \"Zahlung\" an oder änderst sie dort. Sie steht dann auf der Rechnung."
                })}
                ${this.adminAccessCard(me)}
                ${this.card({
                    title: "Sicherung",
                    text: "Alle Bewerbungen und Kontakte kannst du jederzeit als Datei herunterladen.",
                    actions: `<a class="account-button-link" href="#/data">Zu "Daten"</a>`
                })}
            </div>

            <div ${open("emails")}>
                ${this.mailCard(me)}
            </div>

            <div ${open("login")}>
                ${this.card({
                    title: "Passkeys",
                    badge: me.passkeys.length ? ["ok", `${me.passkeys.length} eingerichtet`] : ["neutral", "Keiner eingerichtet"],
                    body: me.passkeys.length ? `<ul class="account-rows">${me.passkeys.map(passkey => `
                        <li class="account-row">
                            <span><strong>${esc(passkey.name)}</strong><small>eingerichtet ${esc(this.date(passkey.createdAt))}${passkey.lastUsedAt ? `, zuletzt benutzt ${esc(this.date(passkey.lastUsedAt))}` : ""}</small></span>
                            <button type="button" class="danger" data-remove-passkey="${esc(passkey.id)}">Entfernen</button>
                        </li>`).join("")}</ul>` : "",
                    text: "Anmelden mit Fingerabdruck, Gesicht oder PIN des Geräts - ohne Kennwort.",
                    actions: state.passkeySupported ? `<button type="button" class="primary" id="accountAddPasskey">Passkey auf diesem Gerät hinzufügen</button>` : ""
                })}
                ${this.card({
                    title: "Code-App",
                    badge: me.totp ? ["ok", "Eingerichtet"] : ["neutral", "Nicht eingerichtet"],
                    body: !me.totp && state.totp ? `
                        <p class="account-card-text">In der Code-App "Konto hinzufügen" wählen, QR-Code scannen und den Code eingeben:</p>
                        ${this.totpQr(state.totp)}
                        <form id="accountTotpConfirmForm" class="url-input-row account-inline-form">
                            <input id="accountTotpCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required>
                            <button type="submit" class="primary">Bestätigen</button>
                        </form>` : "",
                    text: "Google Authenticator, Microsoft Authenticator, 2FAS und ähnliche - 6-stelliger Code als zweiter Schutz.",
                    actions: me.totp
                        ? `<button type="button" class="danger" id="accountRemoveTotp">Code-App entfernen</button>`
                        : state.totp ? "" : `<button type="button" class="secondary" id="accountTotpSetup">Code-App einrichten</button>`
                })}
                ${this.card({
                    title: "Wiederherstellungscodes",
                    badge: [me.recoveryCodesLeft > 2 ? "ok" : me.recoveryCodesLeft > 0 ? "warn" : "error", `${me.recoveryCodesLeft} von 10 übrig`],
                    text: "Damit kommst du in dein Konto, wenn Passkey und Code-App nicht verfügbar sind. Neue Codes machen die alten ungültig.",
                    actions: `<button type="button" class="secondary" id="accountNewCodes">Neue Codes erzeugen</button>`
                })}
                ${this.card({
                    title: "Abmelden",
                    body: `<label class="data-option account-check"><input type="checkbox" id="accountLogoutClear" checked> Daten aus diesem Browser entfernen (sie bleiben im Konto)</label>`,
                    actions: `<button type="button" class="secondary" id="accountLogout">Abmelden</button>`
                })}
            </div>

            <div ${open("loeschen")}>
                <section class="account-card account-card--danger">
                    <div id="deleteBlock"></div>
                </section>
            </div>
        `;
    }

    dateTime(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "" : `${date.toLocaleString("de-DE", { dateStyle: "long", timeStyle: "short" })} Uhr`;
    }

    /**
     * Einheitliche Karte der Kontoseite: Titel mit Abzeichen, Inhalt, Fußzeile mit Text und Knöpfen.
     * @param {{title: string, badge?: [string, string], body?: string, text?: string, actions?: string}} card
     * @returns {string} HTML.
     */
    card({ title, badge = null, body = "", text = "", actions = "" }) {
        return `
            <section class="account-card">
                <div class="account-contract-head">
                    <h3>${esc(title)}</h3>
                    ${badge ? `<span class="account-badge account-badge--${badge[0]}">${esc(badge[1])}</span>` : ""}
                </div>
                ${body}
                ${text || actions ? `
                    <div class="account-contract-foot${body ? "" : " account-contract-foot--plain"}">
                        ${text ? `<p>${esc(text)}</p>` : "<span></span>"}
                        ${actions ? `<div class="account-actions">${actions}</div>` : ""}
                    </div>` : ""}
            </section>`;
    }

    /** Was der Admin mit Freigabe ändern darf (Schlüssel wie auf dem Server). */
    static ADMIN_ACCESS = [
        ["paidUntil", "Bezahlt bis (Laufzeit setzen oder leeren)"],
        ["email", "E-Mail-Adresse (Anmeldung)"],
        ["login", "Anmeldung zurücksetzen (Passkeys, Code-App, Codes)"],
        ["cancellation", "Kündigung aufheben"],
        ["credit", "KI-Guthaben korrigieren (z.B. Erstattung)"]
    ];

    /** Freigabe für den Support: der Benutzer erlaubt dem Admin befristet, bestimmte Daten zu ändern. */
    adminAccessCard(me) {
        const access = me.adminAccess;
        const label = key => AccountTemplate.ADMIN_ACCESS.find(([field]) => field === key)?.[1] ?? key;
        const until = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
        const max = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
        const min = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
        const history = (me.adminChanges ?? []).length ? `
            <details class="account-history">
                <summary>Änderungen durch den Support (${me.adminChanges.length})</summary>
                <ul>${me.adminChanges.map(entry => `<li><strong>${esc(this.dateTime(entry.at))}</strong> ${esc(entry.changes.join("; "))}</li>`).join("")}</ul>
            </details>` : "";
        if (access) {
            return this.card({
                title: "Freigabe für den Support",
                badge: ["warn", `Freigegeben bis ${this.date(access.until)}`],
                body: `<ul class="account-list">${access.fields.map(field => `<li>${esc(label(field))}</li>`).join("")}</ul>${history}`,
                text: "Der Support darf diese Daten bis zum angegebenen Tag ändern. Jede Änderung bekommst du per Mail.",
                actions: `<button type="button" class="danger" id="accountAdminAccessRevoke">Freigabe zurückziehen</button>`
            });
        }
        return this.card({
            title: "Freigabe für den Support",
            badge: ["neutral", "Keine Freigabe"],
            body: `
                <form id="accountAdminAccessForm" class="account-access-form">
                    <p class="account-card-text">Brauchst du Hilfe, zum Beispiel bei der Laufzeit oder einer neuen E-Mail-Adresse? Dann erlaube dem Support hier, bestimmte Daten zu ändern - nur bis zu dem Tag, den du wählst.</p>
                    <fieldset class="account-access-fields">
                        <legend>Der Support darf ändern:</legend>
                        ${AccountTemplate.ADMIN_ACCESS.map(([field, text]) => `<label class="data-option account-check"><input type="checkbox" name="adminAccess" value="${field}"> ${esc(text)}</label>`).join("")}
                    </fieldset>
                    <label class="account-access-until">Gültig bis <input type="date" id="accountAdminAccessUntil" value="${until}" min="${min}" max="${max}" required></label>
                    <div class="account-actions"><button type="submit" class="primary">Freigabe erteilen</button></div>
                </form>
                ${history}`
        });
    }

    /** E-Mails, die immer kommen (für den Vertrag oder die Anmeldung nötig) - nur zur Information. */
    static REQUIRED_MAILS = [
        "Anmelde-Links und Hinweise zur Sicherheit deines Kontos",
        "Bestellbestätigung, Rechnung und Zahlungserinnerungen",
        "Kündigung, Widerruf und Löschung des Kontos",
        "Änderungen, die der Support mit deiner Freigabe macht"
    ];

    /** Reiter "E-Mails": abbestellbare Arten zum An- und Abwählen (sofort gespeichert), nötige Mails zur Info. */
    mailCard(me) {
        const topics = me.mailTopics ?? [];
        const on = topics.filter(topic => topic.enabled).length;
        return `
            ${this.card({
                title: "E-Mails, die du abbestellen kannst",
                badge: topics.length ? [on ? "ok" : "neutral", on === topics.length ? "Alle an" : on ? `${on} von ${topics.length} an` : "Alle aus"] : null,
                body: `
                    <fieldset class="account-access-fields account-mail-topics">
                        <legend>Diese E-Mails möchte ich bekommen:</legend>
                        ${topics.map(topic => `
                            <label class="data-option account-check">
                                <input type="checkbox" name="mailTopic" value="${esc(topic.id)}" ${topic.enabled ? "checked" : ""}>
                                <span><strong>${esc(topic.label)}</strong><small>${esc(topic.text)}</small></span>
                            </label>`).join("")}
                    </fieldset>`,
                text: "Änderungen gelten sofort. Abbestellen geht auch über den Link am Ende jeder dieser E-Mails."
            })}
            ${this.mailTestCard(me)}
            ${this.card({
                title: "E-Mails, die immer kommen",
                body: `<ul class="account-list">${AccountTemplate.REQUIRED_MAILS.map(item => `<li>${esc(item)}</li>`).join("")}</ul>`,
                text: "Diese Nachrichten brauchst du für dein Konto und deinen Vertrag - sie lassen sich deshalb nicht abbestellen."
            })}`;
    }

    /**
     * Testmodus für Bewerbungs-Mails: Mails an Firmen und Ansprechpartner gehen an eine bestätigte Test-Adresse.
     * Eigene Konto-Adresse gilt sofort, jede andere bekommt einen Code.
     */
    mailTestCard(me) {
        const test = me.mailTest ?? {};
        const badge = test.enabled ? ["warn", "Testmodus an"] : test.email ? ["neutral", "Aus"] : ["neutral", "Nicht eingerichtet"];
        const addressForm = `
            <p class="account-card-text">${test.email ? "Andere Test-Adresse eintragen:" : "Test-Adresse eintragen:"}</p>
            <form id="accountMailTestForm" class="url-input-row account-mail-test-form">
                <input type="email" id="accountMailTestEmail" required placeholder="max.mustermann@beispiel.de" value="${esc(test.pendingEmail || "")}" aria-label="Test-Adresse">
                ${me.email ? `<button type="button" class="secondary" id="accountMailTestOwn" data-email="${esc(me.email)}">Eigene E-Mail-Adresse verwenden</button>` : ""}
                <button type="submit" class="primary">Eintragen</button>
            </form>`;
        const codeForm = test.pendingEmail ? `
            <p class="account-card-text">Code aus der E-Mail an <strong>${esc(test.pendingEmail)}</strong>:</p>
            <form id="accountMailTestVerifyForm" class="url-input-row account-inline-form">
                <input id="accountMailTestCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" required aria-label="Code">
                <button type="submit" class="primary">Bestätigen</button>
            </form>` : "";
        const current = test.email ? `
            <label class="data-option account-check">
                <input type="checkbox" id="accountMailTestEnabled" ${test.enabled ? "checked" : ""}>
                <span><strong>Testmodus an</strong><small>Bewerbungs-Mails gehen an ${esc(test.email)} statt an die Firma</small></span>
            </label>` : "";
        return this.card({
            title: "Testmodus für Bewerbungs-Mails",
            badge,
            body: `${current}${addressForm}${codeForm}`,
            text: "Im Testmodus öffnen \"E-Mail öffnen\" beim Anschreiben und die Mail-Links bei Ansprechpartnern eine E-Mail an deine Test-Adresse statt an die Firma - so kannst du Text und Anhänge gefahrlos ausprobieren. Vor jedem Versand erscheint ein Hinweis. Deine Konto-Adresse gilt sofort als bestätigt, jede andere Adresse bekommt einen Code per E-Mail.",
            actions: test.email ? `<button type="button" class="secondary" id="accountMailTestRemove">Test-Adresse entfernen</button>` : ""
        });
    }

    /** Läuft gerade eine bezahlte, nicht gekündigte Zeit (dann kann gekündigt werden)? */
    cancellable(me) {
        return Boolean(me.paidUntil && Date.parse(me.paidUntil) > Date.now() && !me.cancelled);
    }

    /**
     * Vertragskarte: Art (Kostenlos / Konto mit Laufzeit), Zustand, Kennzahlen und - nach dem ersten Kauf -
     * der einzige Knopf "Laufzeit verlängern".
     * @param {{paidUntil: string|null, deleteAt: string|null, cancelled: object|null}} me Kontostand.
     * @returns {string} HTML.
     */
    contract(me) {
        const paidUntil = Date.parse(me.paidUntil ?? "");
        const bought = Number.isFinite(paidUntil);
        const running = bought && paidUntil > Date.now();
        const days = running ? Math.ceil((paidUntil - Date.now()) / 86400000) : 0;

        let badge = ["neutral", "Aktiv"];
        let text = "Ohne Laufzeit und ohne Kosten. Deine Daten bleiben in diesem Browser; mit dem Server abgeglichen wird nur, solange eine Laufzeit bezahlt ist.";
        let tone = "";
        if (running && me.cancelled) {
            badge = ["warn", "Gekündigt"];
            text = `Gekündigt am ${this.date(me.cancelled.at)}. Du kannst dein Konto noch bis ${this.date(me.paidUntil)} nutzen. Danach heben wir die Daten 60 Tage auf; mit einer neuen Laufzeit ist das Konto wieder aktiv.`;
        } else if (running) {
            badge = ["ok", "Aktiv"];
            text = "Kein Abo - die Laufzeit endet automatisch. Du entscheidest selbst, ob es weitergeht.";
        } else if (bought) {
            badge = ["error", me.cancelled ? "Gekündigt" : "Abgelaufen"];
            tone = "error";
            text = me.deleteAt
                ? `Die bezahlte Zeit ist seit dem ${this.date(me.paidUntil)} abgelaufen. Ohne neue Laufzeit wird das Konto am ${this.date(me.deleteAt)} mit allen Daten gelöscht. Lade vorher bei Bedarf unter "Daten" eine Sicherung herunter.`
                : `Die bezahlte Zeit ist seit dem ${this.date(me.paidUntil)} abgelaufen. Mit einer neuen Laufzeit ist das Konto wieder aktiv.`;
        }

        const stat = (label, value) => `<div class="account-stat"><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
        return `
            <section class="account-contract-card">
                <div class="account-contract-head">
                    <div>
                        <div class="account-eyebrow">Dein Vertrag</div>
                        <h3>${bought ? "Konto mit Laufzeit" : "Kostenlos"}</h3>
                    </div>
                    <span class="account-badge account-badge--${badge[0]}">${badge[1]}</span>
                </div>
                ${bought ? `
                    <dl class="account-stats">
                        ${stat(running ? "Bezahlt bis" : "Bezahlt bis (abgelaufen)", this.date(me.paidUntil))}
                        ${stat("Restlaufzeit", running ? `${days} ${days === 1 ? "Tag" : "Tage"}` : "-")}
                        ${me.deleteAt && !running ? stat("Löschung am", this.date(me.deleteAt)) : `<div class="account-stat"><dt>Letzte Zahlung</dt><dd data-account-last>-</dd></div>`}
                    </dl>` : ""}
                <div class="account-contract-foot">
                    <p class="${tone ? `account-contract-text--${tone}` : ""}">${esc(text)}</p>
                    ${bought ? `<button type="button" class="primary" data-account-extend>Laufzeit verlängern</button>` : ""}
                </div>
            </section>`;
    }

    date(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
    }
}
