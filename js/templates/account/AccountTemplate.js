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
                            <h2>Konto</h2>
                            <p>${state.name === "loggedIn" ? "Angemeldet - deine Daten werden mit dem Server abgeglichen" : "Ohne Konto bleiben deine Daten nur in diesem Browser"}</p>
                        </div>
                    </div>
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
                   Ohne Konto werden hochgeladene Dateien nach 30 Tagen ohne Nutzung gelöscht; mit Konto bleiben deine Daten erhalten.</p>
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
                    <p class="data-status--info account-notice">Die Wiederherstellung ist angefordert. Ab
                       <strong>${esc(this.dateTime(state.accessRecovery.readyAt))}</strong> einfach einen neuen Link
                       anfordern - dann richtest du einen neuen Passkey oder eine Code-App ein.</p>` : `
                    <p class="muted">Du kannst den Zugang zurücksetzen lassen; deine Daten bleiben erhalten. Zum Schutz
                       vor fremdem Zugriff dauert das 3 Tage. Meldest du dich in der Zeit doch mit Passkey oder Code an,
                       wird abgebrochen. Du bekommst zu jedem Schritt eine E-Mail.</p>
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
        { id: "login", label: "Login" },
        { id: "daten", label: "Persönliche Daten" },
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

            <div ${open("daten")}>
                <div class="field">
                    <label>Angemeldet als</label>
                    <p>${esc(me.email)}</p>
                </div>
                <div class="field">
                    <label>Abgleich mit dem Server</label>
                    <p>${sync.error ? `Fehler: ${esc(sync.error)}` : sync.lastSync ? `Zuletzt: ${esc(sync.lastSync)}` : "Noch nicht abgeglichen"}</p>
                    <div><button type="button" class="secondary" id="accountSyncNow">Jetzt abgleichen</button></div>
                </div>
                <div class="field">
                    <label>Rechnungsadresse</label>
                    <p class="muted">Wird bei der nächsten Bestellung unter "Zahlung" angegeben bzw. geändert.</p>
                </div>
                <div class="field">
                    <label>Sicherung</label>
                    <p class="muted">Alle Bewerbungen und Kontakte kannst du unter <a href="#/data">Daten</a> als Datei herunterladen.</p>
                </div>
            </div>

            <div ${open("login")}>
            <div class="field">
                <label>Passkeys</label>
                ${me.passkeys.length ? `<div class="account-list">${me.passkeys.map(passkey => `
                    <div class="contact-row">
                        <span>${esc(passkey.name)}<br><small class="muted">eingerichtet ${esc(this.date(passkey.createdAt))}${passkey.lastUsedAt ? `, zuletzt benutzt ${esc(this.date(passkey.lastUsedAt))}` : ""}</small></span>
                        <span><button type="button" class="danger" data-remove-passkey="${esc(passkey.id)}">Entfernen</button></span>
                    </div>`).join("")}</div>` : `<p class="muted">Kein Passkey eingerichtet.</p>`}
                ${state.passkeySupported ? `<div><button type="button" class="secondary" id="accountAddPasskey">Passkey auf diesem Gerät hinzufügen</button></div>` : ""}
            </div>
            <div class="field">
                <label>Code-App</label>
                ${me.totp
                    ? `<p>Eingerichtet.</p><div><button type="button" class="danger" id="accountRemoveTotp">Code-App entfernen</button></div>`
                    : state.totp ? `
                        <p>In der Code-App "Konto hinzufügen" wählen, QR-Code scannen und den Code eingeben:</p>
                        ${this.totpQr(state.totp)}
                        <form id="accountTotpConfirmForm" class="url-input-row">
                            <input id="accountTotpCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required>
                            <button type="submit" class="primary">Bestätigen</button>
                        </form>`
                    : `<p class="muted">Nicht eingerichtet.</p><div><button type="button" class="secondary" id="accountTotpSetup">Code-App einrichten</button></div>`}
            </div>
            <div class="field">
                <label>Wiederherstellungscodes</label>
                <p>${me.recoveryCodesLeft} von 10 noch nicht benutzt.</p>
                <div><button type="button" class="secondary" id="accountNewCodes">Neue Codes erzeugen (alte werden ungültig)</button></div>
            </div>
            <div class="field">
                <label>Abmelden</label>
                <label class="data-option"><input type="checkbox" id="accountLogoutClear" checked> Daten aus diesem Browser entfernen (sie bleiben im Konto)</label>
                <div><button type="button" class="secondary" id="accountLogout">Abmelden</button></div>
            </div>
            </div>

            <div ${open("loeschen")}>
                <div class="field">
                    <label>Konto löschen</label>
                    <div id="deleteBlock"></div>
                </div>
            </div>
        `;
    }

    dateTime(value) {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "" : `${date.toLocaleString("de-DE", { dateStyle: "long", timeStyle: "short" })} Uhr`;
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
