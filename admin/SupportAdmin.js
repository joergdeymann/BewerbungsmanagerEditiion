// admin/SupportAdmin.js
import { SupportDesk } from "/js/ui/support/SupportDesk.js";
import { SupportThread } from "/js/ui/support/SupportThread.js";
import { AdminConfirm } from "./AdminConfirm.js";

/**
 * Adminbereich: Glocke oben rechts mit der Zahl der Anfragen, die auf eine Antwort warten (auch im Tab-Titel).
 * Klick öffnet die Liste aller Support-Anfragen (js/ui/support/SupportDesk.js): antworten, einstufen, sortieren,
 * filtern, löschen. Dazu "Moderatoren": Konten einladen, die ebenfalls antworten dürfen (in der App unter
 * #/moderation, server/support/SupportModerators.js), und wieder entfernen.
 */
export class SupportAdmin {
    /** Glocke: alle 15 Sekunden nachfragen (bei sichtbarem Tab), sofort beim Zurückkehren in den Tab. */
    static INTERVAL_MS = 15 * 1000;
    static BASE = "/api/admin/support";

    static start(container) {
        const admin = new SupportAdmin(container);
        admin.mountBell();
        admin.check();
        setInterval(() => {
            if (document.visibilityState === "visible") admin.check();
        }, SupportAdmin.INTERVAL_MS);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") admin.check();
        });
        window.addEventListener("focus", () => admin.check());
        return admin;
    }

    constructor(container) {
        this.container = container;
        this.showModerators = false;
        this.moderators = null;
        this.moderatorMessage = "";
    }

    mountBell() {
        const bell = Object.assign(document.createElement("button"), { type: "button", className: "secondary support-bell admin-support-bell" });
        bell.innerHTML = `<span aria-hidden="true">🔔</span><span class="support-bell__count" hidden></span>`;
        bell.title = "Support-Anfragen";
        bell.setAttribute("aria-label", "Support-Anfragen");
        bell.onclick = () => this.open();
        this.container.prepend(bell);
        this.bell = bell;
    }

    async check() {
        try {
            const { open } = await SupportDesk.request(`${SupportAdmin.BASE}/count`);
            this.setCount(open);
        } catch {
            // nicht angemeldet o.ä.: Glocke ohne Zahl
        }
    }

    setCount(open) {
        const count = this.bell.querySelector(".support-bell__count");
        count.hidden = !open;
        count.textContent = String(open);
        this.bell.classList.toggle("support-bell--new", open > 0 && open > (this.lastCount ?? 0));
        this.lastCount = open;
        const label = open ? `Support: ${open} Anfrage${open === 1 ? "" : "n"} warte${open === 1 ? "t" : "n"} auf Antwort` : "Support-Anfragen (keine offen)";
        this.bell.title = label;
        this.bell.setAttribute("aria-label", label);
        // Auch im Tab-Titel sichtbar, wenn der Adminbereich im Hintergrund offen ist
        this.baseTitle ??= document.title.replace(/^\(\d+\)\s*/, "");
        document.title = open ? `(${open}) ${this.baseTitle}` : this.baseTitle;
    }

    async open() {
        if (this.overlay?.isConnected) return;
        const overlay = document.createElement("div");
        overlay.className = "support-overlay";
        overlay.innerHTML = `<div class="support-window admin-support-window" role="dialog" aria-modal="true" aria-labelledby="adminSupportTitle">
            <div class="support-window__head">
                <h2 id="adminSupportTitle">Support-Anfragen</h2>
                <button type="button" class="secondary support-close" aria-label="Schließen" title="Schließen">✕</button>
            </div>
            <div class="support-window__body"></div>
        </div>`;
        overlay.addEventListener("click", event => {
            if (event.target === overlay) this.close();
        });
        overlay.querySelector(".support-close").onclick = () => this.close();
        this.onKey = event => {
            if (event.key === "Escape" && !document.querySelector("dialog[open]")) this.close();
        };
        document.addEventListener("keydown", this.onKey);
        document.body.append(overlay);
        this.overlay = overlay;
        this.desk = new SupportDesk(overlay.querySelector(".support-window__body"), {
            base: SupportAdmin.BASE,
            admin: true,
            confirm: options => AdminConfirm.ask(options),
            onCount: open => this.setCount(open),
            extraToolbar: () => `<button type="button" class="secondary" data-moderators aria-expanded="${this.showModerators}">Moderatoren${this.moderators ? ` (${this.moderators.length})` : ""}</button>`
        });
        this.desk.afterRender = extra => this.renderModerators(extra);
        await this.desk.start();
    }

    close() {
        this.desk?.stop();
        this.desk = null;
        document.removeEventListener("keydown", this.onKey);
        this.overlay?.remove();
        this.overlay = null;
        this.check();
    }

    // ---------- Moderatoren ----------

    async loadModerators() {
        try {
            this.moderators = (await SupportDesk.request(`${SupportAdmin.BASE}/moderators`)).moderators;
        } catch (error) {
            this.moderatorMessage = error.message;
            this.moderatorError = true;
        }
        this.desk?.render();
    }

    renderModerators(extra) {
        const toggle = this.desk.body.querySelector("[data-moderators]");
        toggle.onclick = () => {
            this.showModerators = !this.showModerators;
            if (this.showModerators && !this.moderators) this.loadModerators();
            this.desk.render();
        };
        if (!this.showModerators || !extra) return;
        const esc = SupportThread.esc;
        const rows = (this.moderators ?? []).map(entry => {
            const state = !entry.exists ? `<span class="support-label support-label--urgent">Konto gelöscht</span>`
                : !entry.acceptedAt ? `<span class="support-label support-label--unanswered">Eingeladen</span>`
                    : !entry.secured ? `<span class="support-label support-label--unanswered">Ohne zweiten Faktor - kein Zugriff</span>`
                        : `<span class="support-label support-label--done">Aktiv</span>`;
            return `<tr>
                <td>${esc(entry.name)}</td><td>${esc(entry.email)}</td><td>${state}</td>
                <td>${Number(entry.answers) || 0}${entry.lastAnswerAt ? ` · zuletzt ${esc(SupportThread.date(entry.lastAnswerAt))}` : ""}</td>
                <td><button type="button" class="secondary" data-remove="${esc(entry.accountId)}">Entfernen</button></td>
            </tr>`;
        }).join("");
        extra.innerHTML = `<div class="support-moderators">
            <h3>Moderatoren</h3>
            <p class="muted">Moderatoren antworten in der App unter <strong>Moderation</strong> (Knopf im Kopf der App, nur für sie sichtbar). Sie brauchen ein Konto mit Passkey oder Code-App, müssen die Einladung annehmen, sehen keine E-Mail-Adressen der Kunden und können nichts löschen. Kunden sehen als Absender nur "Support".</p>
            ${this.moderatorMessage ? `<p class="support-note support-note--${this.moderatorError ? "error" : "ok"}">${esc(this.moderatorMessage)}</p>` : ""}
            ${this.moderators === null ? "<p>Wird geladen ...</p>" : rows ? `<table class="admin-table"><thead><tr><th>Name</th><th>Konto</th><th>Stand</th><th>Antworten</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="muted">Noch keine Moderatoren.</p>`}
            <form class="support-moderator-add" novalidate>
                <label>E-Mail-Adresse des Kontos <input name="email" type="email" required placeholder="max.mustermann@beispiel.de"></label>
                <label>Anzeigename (für das Team) <input name="name" maxlength="60" required placeholder="Max"></label>
                <button type="submit" class="primary">Einladen</button>
            </form>
        </div>`;
        this.moderatorMessage = "";
        extra.querySelector("form").onsubmit = async event => {
            event.preventDefault();
            const form = event.target;
            try {
                this.moderators = (await SupportDesk.request(`${SupportAdmin.BASE}/moderators/add`, { email: form.email.value, name: form.name.value })).moderators;
                this.moderatorMessage = "Eingeladen - die Person bekommt eine Mail und nimmt die Einladung in der App an.";
                this.moderatorError = false;
            } catch (error) {
                this.moderatorMessage = error.message;
                this.moderatorError = true;
            }
            this.desk.render();
        };
        extra.querySelectorAll("[data-remove]").forEach(button => {
            button.onclick = async () => {
                const entry = this.moderators.find(item => item.accountId === button.dataset.remove);
                const ok = await AdminConfirm.ask({ title: "Moderator entfernen?", message: `${entry?.name ?? ""} kann danach keine Anfragen mehr sehen oder beantworten.`, confirm: "Entfernen" });
                if (!ok) return;
                try {
                    this.moderators = (await SupportDesk.request(`${SupportAdmin.BASE}/moderators/remove`, { accountId: button.dataset.remove })).moderators;
                    this.moderatorMessage = "Entfernt.";
                    this.moderatorError = false;
                } catch (error) {
                    this.moderatorMessage = error.message;
                    this.moderatorError = true;
                }
                this.desk.render();
            };
        });
    }
}
