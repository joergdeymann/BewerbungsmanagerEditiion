// js/ui/support/SupportBell.js
import { SupportApi } from "../../api/SupportApi.js";
import { SupportWindow } from "./SupportWindow.js";

/**
 * Glocke im Kopf der App: erscheint, sobald der Benutzer Support-Anfragen hat, mit Zahl der ungelesenen Antworten.
 * Klick öffnet das Support-Fenster. Dazu der Knopf "Support" im Footer.
 * Abfrage beim Start und beim Zurückkehren in den Tab, dann je nach Lage (nur bei sichtbarem Tab):
 * - Support-Fenster offen: alle 4 Sekunden (schnelles Hin und Her, der Support sieht "Fenster offen"),
 * - nicht erledigte Anfragen: alle 20 Sekunden (der Support sieht "online"),
 * - sonst alle 2 Minuten, wenn es überhaupt Anfragen gibt.
 */
export class SupportBell {
    static INTERVAL_MS = 2 * 60 * 1000;
    static ACTIVE_MS = 20 * 1000;
    static WINDOW_MS = 4 * 1000;
    static STORAGE = "bm-support-known";

    static start() {
        const bell = new SupportBell();
        bell.mountFooter();
        bell.check();
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && bell.known()) bell.check();
        });
        // Moderation angenommen/abgegeben oder neue Zahl aus der Moderation
        document.addEventListener("bm-support-changed", event => {
            if (Number.isFinite(event.detail?.open) && bell.moderator) {
                bell.moderator.open = event.detail.open;
                bell.renderModeration();
            } else {
                bell.check();
            }
        });
        return bell;
    }

    /** Nächste Abfrage je nach Lage (siehe oben). */
    schedule() {
        clearTimeout(this.timer);
        const window = Boolean(SupportWindow.current);
        const active = this.tickets?.some(ticket => ticket.status !== "closed") || (this.moderator?.accepted && this.moderator.secured);
        const delay = window ? SupportBell.WINDOW_MS : active ? SupportBell.ACTIVE_MS : SupportBell.INTERVAL_MS;
        this.timer = setTimeout(() => {
            if (document.visibilityState === "hidden" || (!window && !this.known())) return this.schedule();
            this.check();
        }, delay);
    }

    known() {
        try {
            return localStorage.getItem(SupportBell.STORAGE) === "1" || this.count > 0 || this.hasTickets || Boolean(this.moderator);
        } catch {
            return Boolean(this.hasTickets);
        }
    }

    remember(has) {
        try {
            if (has) localStorage.setItem(SupportBell.STORAGE, "1");
            else localStorage.removeItem(SupportBell.STORAGE);
        } catch {
            // ohne Speicher: nur Abfrage beim Start
        }
    }

    open(start = null) {
        const shown = SupportWindow.open({ onChange: () => this.check() }, start);
        this.schedule();
        return shown;
    }

    /** Knopf "Support" im Footer (vor Impressum). */
    mountFooter() {
        const links = document.querySelector(".legal-footer-links");
        if (!links || links.querySelector(".legal-footer-support")) return;
        const button = Object.assign(document.createElement("button"), { type: "button", className: "legal-footer-support", textContent: "Support" });
        button.title = "Frage oder Problem? Schreib uns.";
        button.onclick = () => this.open();
        links.prepend(button);
    }

    async check() {
        let data;
        const window = SupportWindow.current;
        try {
            data = await SupportApi.list(Boolean(window));
        } catch {
            this.schedule();
            return;
        }
        this.tickets = data.tickets;
        // Offenes Fenster: neue Nachrichten sofort zeigen
        window?.refresh(data);
        if (window) data.unread = data.tickets.filter(ticket => ticket.unread).length;
        this.hasTickets = data.tickets.length > 0;
        this.count = data.unread;
        this.moderator = data.moderator ?? null;
        this.remember(this.hasTickets || Boolean(this.moderator));
        this.renderModeration();
        this.render();
        this.schedule();
    }

    /** Knopf "Moderation" im Kopf für Moderatoren: Zahl der Anfragen, die auf eine Antwort warten; Einladung offen: "!". */
    renderModeration() {
        const nav = document.querySelector(".app-header.main-header nav");
        if (!nav) return;
        const state = this.moderator;
        if (!state) {
            this.modButton?.remove();
            this.modButton = null;
            return;
        }
        if (!this.modButton?.isConnected) {
            this.modButton = Object.assign(document.createElement("button"), { type: "button", className: "support-bell support-moderation" });
            this.modButton.innerHTML = `<span aria-hidden="true">🛟</span> Moderation<span class="support-bell__count" hidden></span>`;
            this.modButton.onclick = () => { location.hash = "#/moderation"; };
            const settings = nav.querySelector(".nav-settings");
            if (settings) settings.before(this.modButton);
            else nav.append(this.modButton);
        }
        const count = this.modButton.querySelector(".support-bell__count");
        const pending = !state.accepted || !state.secured;
        count.hidden = !pending && !state.open;
        count.textContent = pending ? "!" : String(state.open);
        const label = !state.accepted ? "Moderation: Einladung annehmen" : !state.secured ? "Moderation: Passkey oder Code-App einrichten" : state.open ? `Moderation: ${state.open} Anfrage${state.open === 1 ? "" : "n"} warte${state.open === 1 ? "t" : "n"} auf Antwort` : "Moderation: keine offenen Anfragen";
        this.modButton.title = label;
        this.modButton.setAttribute("aria-label", label);
    }

    render() {
        const nav = document.querySelector(".app-header.main-header nav");
        if (!nav) return;
        if (!this.hasTickets) {
            this.button?.remove();
            this.button = null;
            return;
        }
        if (!this.button?.isConnected) {
            this.button = Object.assign(document.createElement("button"), { type: "button", className: "support-bell" });
            this.button.innerHTML = `<span aria-hidden="true">🔔</span><span class="support-bell__count" hidden></span>`;
            this.button.onclick = () => this.open();
            const settings = nav.querySelector(".nav-settings");
            if (settings) settings.before(this.button);
            else nav.append(this.button);
        }
        const count = this.button.querySelector(".support-bell__count");
        count.hidden = !this.count;
        count.textContent = String(this.count);
        this.button.classList.toggle("support-bell--new", this.count > 0);
        const label = this.count ? `Support: ${this.count} neue Antwort${this.count === 1 ? "" : "en"}` : "Support: meine Anfragen";
        this.button.title = label;
        this.button.setAttribute("aria-label", label);
    }
}
