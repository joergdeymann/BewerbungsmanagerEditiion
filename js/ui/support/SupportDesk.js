// js/ui/support/SupportDesk.js
import { SupportThread } from "./SupportThread.js";

/**
 * Liste der Support-Anfragen für den Support - gemeinsam für den Admin (admin/SupportAdmin.js, als Fenster) und
 * Moderatoren (js/views/support/ModerationView.js, in der Seite). Direkt antworten, einstufen (Dringend,
 * Unbeantwortet, Offen, Erledigt - farbig), sortieren, filtern; nur der Admin: löschen, E-Mail-Adressen sehen.
 * Je Anfrage: ob der Benutzer online ist und wer vom Support sie gerade auch offen hat ("Auch offen bei Anna").
 * Solange die Liste sichtbar ist, fragt sie alle 4 Sekunden nach (Live); angefangene Antworten bleiben erhalten.
 */
export class SupportDesk {
    static LIVE_MS = 4 * 1000;
    static LABELS = {
        urgent: { text: "Dringend", order: 0 },
        unanswered: { text: "Unbeantwortet", order: 1 },
        open: { text: "Offen", order: 2 },
        done: { text: "Erledigt", order: 3 }
    };
    static SORTS = { label: "Einstufung", newest: "Neueste zuerst", oldest: "Älteste zuerst", subject: "Betreff" };

    /**
     * @param {HTMLElement} body Bereich für die Liste.
     * @param {{base: string, admin?: boolean, confirm?: Function, onCount?: Function, extraToolbar?: Function}} options
     *   base: "/api/admin/support" oder "/api/moderator/support"; confirm({title, message, confirm}) -> Promise<boolean>.
     */
    constructor(body, { base, admin = false, confirm = async () => false, onCount = () => {}, extraToolbar = null }) {
        this.body = body;
        this.base = base;
        this.admin = admin;
        this.confirm = confirm;
        this.onCount = onCount;
        this.extraToolbar = extraToolbar;
        this.tickets = [];
        this.staff = [];
        this.meId = "";
        this.sort = "label";
        this.filter = "active";
        this.openId = null;
        this.message = "";
        this.error = "";
    }

    static async request(path, body = null) {
        const response = await fetch(path, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" }
            : { cache: "no-store", credentials: "same-origin" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(data.error || `Fehler ${response.status}`), { status: response.status });
        return data;
    }

    post(route, body) {
        return SupportDesk.request(`${this.base}${route}`, body);
    }

    start() {
        this.stop();
        this.timer = setInterval(() => {
            if (document.visibilityState === "visible" && this.body?.isConnected) this.load(true);
            else if (!this.body?.isConnected) this.stop();
        }, SupportDesk.LIVE_MS);
        return this.load();
    }

    stop() {
        clearInterval(this.timer);
        this.timer = null;
    }

    static signature(data) {
        return JSON.stringify([data.staff, (data.tickets ?? []).map(ticket => [ticket.id, ticket.label, ticket.status, ticket.messages?.length, ticket.presence?.online, ticket.presence?.window, ticket.viewers])]);
    }

    /**
     * @param {boolean} [quiet] Abfrage im Hintergrund: nur neu zeichnen, wenn sich etwas geändert hat; Eingabe bleibt.
     */
    async load(quiet = false) {
        if (quiet && this.busy) return;
        try {
            const data = await SupportDesk.request(`${this.base}?panel=1${this.openId ? `&open=${encodeURIComponent(this.openId)}` : ""}`);
            const changed = SupportDesk.signature(data) !== SupportDesk.signature({ tickets: this.tickets, staff: this.staff });
            this.tickets = data.tickets;
            this.staff = data.staff ?? [];
            this.meId = data.meId ?? "";
            this.onCount(data.open);
            if (quiet && !changed) return;
            const opened = this.tickets.find(ticket => ticket.id === this.openId);
            if (opened?.unread) {
                opened.unread = false;
                this.post("/read", { id: opened.id }).catch(() => {});
            }
            this.error = "";
        } catch (error) {
            if (quiet) return;
            this.error = error.message;
        }
        this.renderKeeping();
    }

    /** Neu zeichnen und dabei angefangene Antwort, Fokus und Scrollstand behalten. */
    renderKeeping() {
        const field = this.body?.querySelector(".admin-support-ticket textarea");
        const text = field?.value ?? "";
        const focused = field && document.activeElement === field;
        const caret = field?.selectionStart ?? text.length;
        const scroll = this.body?.scrollTop ?? 0;
        this.render();
        if (!this.body) return;
        this.body.scrollTop = scroll;
        const next = this.body.querySelector(".admin-support-ticket textarea");
        const thread = this.body.querySelector(".admin-support-ticket--open .support-thread");
        if (thread) thread.scrollTop = thread.scrollHeight;
        if (next && text) next.value = text;
        if (next && focused) {
            next.focus();
            next.setSelectionRange(caret, caret);
        }
    }

    /** "online · Fenster offen" / "online" / "zuletzt online 22:10". */
    static presence(ticket, long = false) {
        const presence = ticket.presence ?? {};
        if (presence.online) {
            const text = presence.window ? (long ? "online - hat das Support-Fenster offen (Live)" : "online · Fenster offen") : "online";
            return `<span class="support-online support-online--on" title="Der Benutzer hat die App gerade offen">● ${SupportThread.esc(text)}</span>`;
        }
        if (!long || !presence.lastSeen) return "";
        return `<span class="support-online">zuletzt online ${SupportThread.esc(SupportThread.date(presence.lastSeen))}</span>`;
    }

    static badge(label) {
        const info = SupportDesk.LABELS[label] ?? { text: label };
        return `<span class="support-label support-label--${SupportThread.esc(label)}">${SupportThread.esc(info.text)}</span>`;
    }

    visible() {
        const label = ticket => SupportDesk.LABELS[ticket.label]?.order ?? 9;
        const list = this.tickets.filter(ticket => this.filter === "all" || (this.filter === "active" ? ticket.label !== "done" : ticket.label === this.filter));
        const sorters = {
            label: (a, b) => (label(a) - label(b)) || b.updatedAt.localeCompare(a.updatedAt),
            newest: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
            oldest: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
            subject: (a, b) => a.subject.localeCompare(b.subject, "de")
        };
        return list.sort(sorters[this.sort] ?? sorters.label);
    }

    render() {
        if (!this.body) return;
        const esc = SupportThread.esc;
        const counts = Object.fromEntries(Object.keys(SupportDesk.LABELS).map(key => [key, this.tickets.filter(ticket => ticket.label === key).length]));
        const filters = [["active", `Nicht erledigt (${this.tickets.length - counts.done})`], ...Object.entries(SupportDesk.LABELS).map(([key, info]) => [key, `${info.text} (${counts[key]})`]), ["all", `Alle (${this.tickets.length})`]];
        const rows = this.visible().map(ticket => this.row(ticket)).join("");
        this.body.innerHTML = `
            ${this.error ? `<p class="support-note support-note--error" role="alert">${esc(this.error)}</p>` : ""}
            ${this.message ? `<p class="support-note support-note--ok" role="status">${esc(this.message)}</p>` : ""}
            <div class="admin-support-toolbar">
                <label>Anzeigen <select data-filter>${filters.map(([key, text]) => `<option value="${key}"${key === this.filter ? " selected" : ""}>${esc(text)}</option>`).join("")}</select></label>
                <label>Sortieren <select data-sort>${Object.entries(SupportDesk.SORTS).map(([key, text]) => `<option value="${key}"${key === this.sort ? " selected" : ""}>${esc(text)}</option>`).join("")}</select></label>
                <button type="button" class="secondary" data-reload>Aktualisieren</button>
                ${this.extraToolbar ? this.extraToolbar() : ""}
                <span class="support-staff-online">${this.staff.length ? `Support online: ${esc(this.staff.join(", "))}` : ""}</span>
            </div>
            <div class="support-desk-extra"></div>
            <div class="support-list">${rows || `<p class="muted">Keine Anfragen in dieser Auswahl.</p>`}</div>`;
        this.message = "";
        this.body.querySelector("[data-filter]").onchange = event => {
            this.filter = event.target.value;
            this.render();
        };
        this.body.querySelector("[data-sort]").onchange = event => {
            this.sort = event.target.value;
            this.render();
        };
        this.body.querySelector("[data-reload]").onclick = () => this.load();
        this.bind();
        this.afterRender?.(this.body.querySelector(".support-desk-extra"));
    }

    contact(ticket) {
        if (this.admin) return ticket.email ? SupportThread.esc(ticket.email) : ticket.account ? "Konto (Mail an die Kontoadresse)" : "Ohne Anmeldung, ohne E-Mail (Antwort nur in der App)";
        if (ticket.account) return "Mit Konto (bekommt die Antwort auch per Mail, falls nicht abbestellt)";
        return ticket.hasEmail ? "Ohne Konto, mit E-Mail (bekommt die Antwort auch per Mail)" : "Ohne Anmeldung, ohne E-Mail (Antwort nur in der App)";
    }

    row(ticket) {
        const esc = SupportThread.esc;
        const opened = ticket.id === this.openId;
        const viewers = ticket.viewers?.length ? `<span class="support-viewers" title="Hat diese Anfrage gerade auch offen">👁 ${esc(ticket.viewers.join(", "))}</span>` : "";
        return `<div class="admin-support-ticket support-label-border--${esc(ticket.label)}${opened ? " admin-support-ticket--open" : ""}" data-id="${esc(ticket.id)}">
            <button type="button" class="support-item${ticket.waiting ? " support-item--unread" : ""}" data-toggle>
                <span class="support-item__subject">${ticket.waiting ? `<span class="support-dot" aria-label="Wartet auf Antwort"></span>` : ""}${esc(ticket.subject)}</span>
                <span class="support-item__meta">${viewers} ${SupportDesk.presence(ticket)} ${SupportDesk.badge(ticket.label)} ${esc(SupportThread.date(ticket.updatedAt))}</span>
            </button>
            ${opened ? `<div class="admin-support-detail">
                ${ticket.viewers?.length ? `<p class="support-note support-note--warn">Auch offen bei ${esc(ticket.viewers.join(", "))} - bitte abstimmen, damit nicht doppelt geantwortet wird.</p>` : ""}
                <p class="muted">${SupportDesk.presence(ticket, true)}${ticket.presence?.online || ticket.presence?.lastSeen ? " · " : ""}${this.contact(ticket)}${ticket.appVersion ? ` · App ${esc(ticket.appVersion)}` : ""} · erstellt ${esc(SupportThread.date(ticket.createdAt))}</p>
                <div class="admin-support-labels" role="group" aria-label="Einstufung">
                    ${Object.entries(SupportDesk.LABELS).map(([key, info]) => `<button type="button" class="support-label support-label--${key}${ticket.label === key ? " support-label--active" : ""}" data-label="${key}" aria-pressed="${ticket.label === key}">${esc(info.text)}</button>`).join("")}
                </div>
                ${SupportThread.messages(ticket, { admin: true, meId: this.meId })}
                <form class="support-form" novalidate>
                    <label>Antwort an den Benutzer
                        <textarea name="text" rows="5" maxlength="4000" required placeholder="${ticket.presence?.online ? "Der Benutzer ist gerade online - Enter sendet, Umschalt+Enter für eine neue Zeile." : "Antwort schreiben ..."}"></textarea>
                    </label>
                    <div class="support-actions">
                        ${this.admin ? `<button type="button" class="danger" data-delete>Löschen</button>` : ""}
                        <button type="submit" class="primary" data-send>Antworten</button>
                        <button type="submit" class="secondary" data-send-done>Antworten und erledigt</button>
                    </div>
                </form>
            </div>` : ""}
        </div>`;
    }

    bind() {
        this.body.querySelectorAll(".admin-support-ticket").forEach(element => {
            const id = element.dataset.id;
            const ticket = this.tickets.find(item => item.id === id);
            element.querySelector("[data-toggle]").onclick = async () => {
                this.openId = this.openId === id ? null : id;
                if (this.openId && ticket.unread) {
                    ticket.unread = false;
                    this.post("/read", { id }).catch(() => {});
                }
                this.render();
                if (this.openId) {
                    const thread = this.body.querySelector(`[data-id="${CSS.escape(id)}"] .support-thread`);
                    if (thread) thread.scrollTop = thread.scrollHeight;
                    this.body.querySelector(`[data-id="${CSS.escape(id)}"] textarea`)?.focus();
                }
                // Den anderen gleich zeigen, dass ich die Anfrage offen habe
                this.load(true);
            };
            element.querySelectorAll("[data-label]").forEach(button => {
                button.onclick = () => this.action(() => this.post("/label", { id, label: button.dataset.label }),
                    `Eingestuft als "${SupportDesk.LABELS[button.dataset.label].text}".`);
            });
            element.querySelector("[data-delete]")?.addEventListener("click", async () => {
                const ok = await this.confirm({ title: "Anfrage löschen?", message: [`"${ticket.subject}" wird mit dem ganzen Verlauf gelöscht.`, "Der Benutzer sieht sie danach auch nicht mehr."], confirm: "Löschen" });
                if (!ok) return;
                this.openId = null;
                await this.action(() => this.post("/delete", { id }), "Anfrage gelöscht.");
            });
            const form = element.querySelector("form");
            if (!form) return;
            form.text.addEventListener("keydown", event => {
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing && ticket.presence?.online) {
                    event.preventDefault();
                    if (form.text.value.trim()) form.requestSubmit(form.querySelector("[data-send]"));
                }
            });
            form.onsubmit = async event => {
                event.preventDefault();
                const done = event.submitter?.hasAttribute("data-send-done");
                form.querySelectorAll("button").forEach(button => { button.disabled = true; });
                await this.action(async () => {
                    const result = await this.post("/reply", { id, text: form.text.value });
                    form.text.value = "";
                    if (done) await this.post("/label", { id, label: "done" });
                    return result;
                }, result => result?.live && !done ? "" : `Antwort gesendet${result?.mailed ? " - der Benutzer bekommt sie auch per Mail" : result?.live ? " - der Benutzer ist online und sieht sie sofort" : " - der Benutzer sieht sie in der App"}${done ? ", Anfrage erledigt" : ""}.`);
                this.body?.querySelector(".admin-support-ticket--open textarea")?.focus();
            };
        });
    }

    async action(run, message) {
        this.busy = true;
        try {
            const result = await run();
            this.message = typeof message === "function" ? message(result) : message;
        } catch (error) {
            this.busy = false;
            this.error = error.message;
            this.renderKeeping();
            return;
        }
        this.busy = false;
        this.tickets = [];
        await this.load();
    }
}
