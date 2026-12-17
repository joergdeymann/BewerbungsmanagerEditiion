import { LegalTemplate } from "../../templates/legal/LegalTemplate.js";
import { AccountApi } from "../../api/AccountApi.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";

const esc = value => HtmlUtils.escape(String(value ?? ""));

/**
 * Seite #/abbestellen/<art>/<schlüssel> (Link am Ende abbestellbarer E-Mails, z.B. Wartung und Neuerungen):
 * Öffnen des Links bestellt sofort ab und zeigt das Ergebnis ("Abbestellt"), mit Knopf zum Rückgängigmachen.
 * Der Schlüssel gehört nur zu diesem Konto; gezeigt wird die Adresse gekürzt. Virenscanner, die Links vorab abrufen,
 * lösen nichts aus: der Teil nach # geht nicht an den Server, abbestellt wird erst durch das Skript der Seite im Browser.
 */
export class UnsubscribeView {
    constructor(topic, key) {
        this.topic = topic;
        this.key = key;
        this.template = new LegalTemplate();
    }

    async render(root) {
        this.root = root;
        this.route = location.hash;
        this.draw(`<p class="muted">Wird geladen ...</p>`);
        await this.load("off");
    }

    draw(html) {
        if (location.hash !== this.route) return;
        this.root.innerHTML = this.template.render(`<h2>E-Mails abbestellen</h2><div class="unsubscribe-box">${html}</div>`);
        this.root.querySelectorAll("[data-unsubscribe]").forEach(button => {
            button.onclick = () => {
                button.disabled = true;
                this.load(button.dataset.unsubscribe);
            };
        });
    }

    async load(action) {
        let result;
        try {
            result = await AccountApi.unsubscribe(this.key, this.topic, action);
        } catch (error) {
            this.draw(`<p class="data-status--error">${esc(error.message)}</p><p><a href="#/konto">Zu Mein Konto</a></p>`);
            return;
        }
        const topic = `<strong>${esc(result.topic.label)}</strong> (${esc(result.topic.text)})`;
        const done = action === "off" ? `<p class="data-status--ok">Abbestellt. Du bekommst diese E-Mails nicht mehr.</p>`
            : action === "on" ? `<p class="data-status--ok">Wieder eingeschaltet.</p>` : "";
        this.draw(`
            ${done}
            <p>E-Mail-Adresse: <strong>${esc(result.email)}</strong></p>
            <p>${topic}: ${result.enabled ? "wird dir geschickt." : "ist abbestellt."}</p>
            <div class="account-actions">
                ${result.enabled
                    ? `<button type="button" class="primary" data-unsubscribe="off">Abbestellen</button>`
                    : `<button type="button" class="secondary" data-unsubscribe="on">Doch wieder bekommen</button>`}
            </div>
            <p class="muted">Nachrichten zu Anmeldung, Zahlung, Rechnung und Vertrag kommen weiterhin - sie sind für dein Konto nötig.
               Alle E-Mail-Einstellungen findest du nach dem Anmelden unter <a href="#/konto">Mein Konto → E-Mails</a>.</p>`);
    }
}
