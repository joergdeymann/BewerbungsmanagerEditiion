// js/views/support/ModerationView.js
import { SupportDesk } from "../../ui/support/SupportDesk.js";
import { SupportThread } from "../../ui/support/SupportThread.js";
import { VerifyPrompt } from "../windows/VerifyPrompt.js";

/**
 * Seite #/moderation: Moderatoren beantworten hier Support-Anfragen (wie der Admin, aber ohne E-Mail-Adressen der
 * Kunden, ohne Löschen). Vorher: Einladung annehmen (Vertraulichkeit) und Passkey oder Code-App am Konto.
 * Dazu: Mail bei neuen Anfragen ein/aus, Rolle abgeben. Server: /api/moderator (server/support/SupportHandler.js).
 */
export class ModerationView {
    static esc = SupportThread.esc;

    async render(root) {
        this.root = root;
        this.route = location.hash;
        this.draw(`<p class="muted">Wird geladen ...</p>`);
        let state;
        try {
            state = (await SupportDesk.request("/api/moderator/me")).moderator;
        } catch (error) {
            this.draw(`<p>${ModerationView.esc(error.status === 401 ? "Bitte zuerst unter Einstellungen → Konto anmelden." : "Du bist nicht als Moderator eingetragen.")}</p>`);
            return;
        }
        this.state = state;
        if (!state.accepted) return this.drawInvite();
        if (!state.secured) {
            return this.draw(`<p class="support-note support-note--warn">Für die Moderation brauchst du einen <strong>Passkey</strong> oder die <strong>Code-App</strong> an deinem Konto, weil du Nachrichten von Kunden liest.</p>
                <p><a class="button primary" href="#/konto">Unter Konto → Anmeldung einrichten</a></p>`);
        }
        this.drawDesk();
    }

    draw(html, title = "Moderation") {
        if (location.hash !== this.route) return;
        this.root.innerHTML = `<section class="moderation-page"><div class="moderation-head"><h2>${ModerationView.esc(title)}</h2><div class="moderation-head__actions"></div></div>${html}</section>`;
    }

    drawInvite() {
        this.draw(`<div class="moderation-invite">
            <p>Du wurdest eingeladen, als <strong>${ModerationView.esc(this.state.name)}</strong> auf Support-Anfragen der Kunden zu antworten.</p>
            <ul>
                <li>Du liest dabei Nachrichten der Kunden. Behandle sie <strong>vertraulich</strong>: nichts weitergeben, nichts kopieren oder außerhalb der App speichern, nur für die Antwort nutzen.</li>
                <li>Kunden sehen als Absender nur "Support"; im Team sieht man deinen Anzeigenamen.</li>
                <li>Du siehst keine E-Mail-Adressen der Kunden und kannst nichts löschen.</li>
                <li>Du brauchst einen Passkey oder die Code-App an deinem Konto.</li>
                <li>Du kannst die Rolle jederzeit wieder abgeben.</li>
            </ul>
            <div class="support-actions">
                <button type="button" class="secondary" data-decline>Ablehnen</button>
                <button type="button" class="primary" data-accept>Annehmen und vertraulich behandeln</button>
            </div>
        </div>`, "Einladung zur Moderation");
        this.root.querySelector("[data-accept]").onclick = async () => {
            await SupportDesk.request("/api/moderator/accept", {});
            document.dispatchEvent(new CustomEvent("bm-support-changed"));
            this.render(this.root);
        };
        this.root.querySelector("[data-decline]").onclick = () => this.leave("Einladung ablehnen?");
    }

    async leave(title = "Moderator-Rolle abgeben?") {
        const ok = await new VerifyPrompt().show("Du siehst danach keine Support-Anfragen mehr. Der Admin kann dich wieder einladen.", title, {
            cancel: { class: "secondary", value: "Abbrechen" },
            confirm: { class: "danger", value: "Ja" }
        });
        if (!ok) return;
        await SupportDesk.request("/api/moderator/leave", {});
        document.dispatchEvent(new CustomEvent("bm-support-changed"));
        location.hash = "#/";
    }

    drawDesk() {
        this.draw(`<div class="moderation-desk"></div>`, `Moderation - ${this.state.name}`);
        const actions = this.root.querySelector(".moderation-head__actions");
        actions.innerHTML = `<label class="moderation-notify"><input type="checkbox" data-notify${this.state.notify ? " checked" : ""}> Mail bei neuen Anfragen</label>
            <button type="button" class="secondary" data-leave>Rolle abgeben</button>`;
        actions.querySelector("[data-notify]").onchange = async event => {
            try {
                this.state = (await SupportDesk.request("/api/moderator/notify", { enabled: event.target.checked })).moderator;
            } catch {
                event.target.checked = !event.target.checked;
            }
        };
        actions.querySelector("[data-leave]").onclick = () => this.leave();
        this.desk = new SupportDesk(this.root.querySelector(".moderation-desk"), {
            base: "/api/moderator/support",
            admin: false,
            // Knopf "Moderation" im Kopf gleich mitziehen
            onCount: open => document.dispatchEvent(new CustomEvent("bm-support-changed", { detail: { open } }))
        });
        this.desk.start();
    }
}
