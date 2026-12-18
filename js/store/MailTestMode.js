// js/store/MailTestMode.js
import { HtmlUtils } from "../utils/HtmlUtils.js";
/**
 * Testmodus für Bewerbungs-Mails (Mein Konto → E-Mails): Ist er an, gehen Mails an Firmen und Ansprechpartner
 * ("E-Mail öffnen" beim Anschreiben, Mail-Link beim Ansprechpartner) an die bestätigte Test-Adresse des Benutzers
 * statt an den eigentlichen Empfänger. Vor jedem Versand erscheint ein Hinweis (MailTestMode.confirm).
 * Stand kommt vom Server (/api/account/me → mailTest), nur mit Konto; ohne Anmeldung ist der Testmodus aus.
 */
export class MailTestMode {
    static state = { enabled: false, email: "" };

    /** Stand vom Server übernehmen (bei jedem /api/account/me). */
    static update(mailTest) {
        MailTestMode.state = { enabled: Boolean(mailTest?.enabled && mailTest?.email), email: String(mailTest?.email ?? "") };
    }

    static get active() {
        return MailTestMode.state.enabled;
    }

    /** Empfänger, an den die Mail wirklich geht. */
    static recipient(real) {
        return MailTestMode.active ? MailTestMode.state.email : String(real ?? "");
    }

    /**
     * mailto-Link auf die Test-Adresse umschreiben (Betreff und Text bleiben).
     * @param {string} href mailto:...
     * @returns {{href: string, real: string}} Neuer Link und eigentlicher Empfänger.
     */
    static rewrite(href) {
        const match = /^mailto:([^?]*)(\?.*)?$/i.exec(String(href ?? ""));
        if (!match) return { href, real: "" };
        let real = match[1];
        try {
            real = decodeURIComponent(match[1]);
        } catch {
            // Adresse bleibt wie im Link
        }
        if (!MailTestMode.active) return { href, real };
        return { href: `mailto:${encodeURIComponent(MailTestMode.state.email).replace(/%40/g, "@")}${match[2] ?? ""}`, real };
    }

    /** Seiten mit Adressen des Betreibers (Impressum usw.) sind keine Bewerbungs-Mails. */
    static isApplicationLink(link) {
        if (link?.closest?.("footer")) return false;
        return !/^#\/(impressum|datenschutz|agb|widerruf|widerrufen|abbestellen)\b/.test(location.hash);
    }

    /**
     * Hinweis vor dem Versand im Testmodus (Popup). Ohne Testmodus: nichts, true.
     * @param {string} real Eigentlicher Empfänger.
     * @param {(text: string, title: string) => Promise<boolean>} ask Bestätigungsdialog (true = weiter).
     * @returns {Promise<boolean>} Weiter versenden?
     */
    static async confirm(real, ask) {
        if (!MailTestMode.active) return true;
        MailTestMode.bindSettingsLink();
        const esc = HtmlUtils.escape;
        const target = real ? `statt an <strong>${esc(real)}</strong>` : "(für diese Bewerbung ist noch keine E-Mail-Adresse eingetragen)";
        return ask(
            `Testmodus ist an: Diese E-Mail geht an deine Test-Adresse <strong>${esc(MailTestMode.state.email)}</strong> ${target}.<br>${MailTestMode.settingsLink("Testmodus ausschalten oder Test-Adresse ändern")}`,
            "Testmodus: E-Mail an Test-Adresse"
        );
    }

    /** Link zu Einstellungen → Konto → E-Mails (schließt ein offenes Hinweisfenster). */
    static settingsLink(label = "Einstellungen → Konto → E-Mails") {
        return `<a href="#/konto" data-mail-test-settings>${HtmlUtils.escape(label)}</a>`;
    }

    static #bound = false;

    /** Einmalig: Klick auf den Link wählt auf der Kontoseite den Bereich "E-Mails" und schließt das Fenster. */
    static bindSettingsLink() {
        if (MailTestMode.#bound || typeof document === "undefined") return;
        MailTestMode.#bound = true;
        document.addEventListener("click", event => {
            const link = event.target.closest?.("[data-mail-test-settings]");
            if (!link) return;
            try {
                sessionStorage.setItem("bm-account-area", "emails");
            } catch {
                // ohne Speicher öffnet die Kontoseite den zuletzt gewählten Bereich
            }
            link.closest(".modal-overlay")?.querySelector("#cancelDelete")?.click();
            if (location.hash === "#/konto") {
                event.preventDefault();
                document.querySelector('[data-account-tab="emails"]')?.click();
            }
        });
    }
}
