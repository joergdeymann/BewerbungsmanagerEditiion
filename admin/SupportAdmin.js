// admin/SupportAdmin.js
import { SupportThread } from "/js/ui/support/SupportThread.js";
import { AdminConfirm } from "./AdminConfirm.js";

/**
 * Adminbereich: Glocke oben rechts mit der Zahl der Anfragen, die auf eine Antwort warten. Klick öffnet die Liste
 * aller Support-Anfragen: direkt antworten, einstufen (Dringend, Unbeantwortet, Offen, Erledigt - farbig),
 * sortieren und filtern, löschen. Die Antwort erscheint beim Benutzer in der App (Glocke) und per Mail, wenn
 * eine Adresse bekannt ist und er nicht gerade online ist. Daten: /api/admin/support (server/support/SupportHandler.js).
 * Je Anfrage: ob der Benutzer gerade online ist (und das Support-Fenster offen hat). Solange die Liste offen ist,
 * fragt sie alle 4 Sekunden nach - für ein schnelles Hin und Her ("Live"); der Benutzer sieht "Support ist online".
 */
export class SupportAdmin {
    /** Glocke: alle 15 Sekunden nachfragen (bei sichtbarem Tab), sofort beim Zurückkehren in den Tab. */
    static INTERVAL_MS = 15 * 1000;
    static LIVE_MS = 4 * 1000;
    static LABELS = {
        urgent: { text: "Dringend", order: 0 },
        unanswered: { text: "Unbeantwortet", order: 1 },
        open: { text: "Offen", order: 2 },
        done: { text: "Erledigt", order: 3 }
    };
    static SORTS = { label: "Einstufung", newest: "Neueste zuerst", oldest: "Älteste zuerst", subject: "Betreff" };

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
        this.tickets = [];
        this.sort = "label";
        this.filter = "active";
        this.openId = null;
        this.message = "";
    }

    static async request(path, body = null) {
        const response = await fetch(path, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        return data;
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
            const { open } = await SupportAdmin.request("/api/admin/support/count");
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
        // Auch im Tab-Titel sichtbar, wenn der Adminbereich im Hintergrund offen ist
        this.baseTitle ??= document.title.replace(/^\(\d+\)\s*/, "");
        document.title = open ? `(${open}) ${this.baseTitle}` : this.baseTitle;
        const label = open ? `Support: ${open} Anfrage${open === 1 ? "" : "n"} warte${open === 1 ? "t" : "n"} auf Antwort` : "Support-Anfragen (keine offen)";
        this.bell.title = label;
        this.bell.setAttribute("aria-label", label);
    }

    async open() {
        if (!this.overlay?.isConnected) {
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
            this.body = overlay.querySelector(".support-window__body");
            this.live = setInterval(() => {
                if (document.visibilityState === "visible") this.load(true);
            }, SupportAdmin.LIVE_MS);
        }
        await this.load();
    }

    close() {
        clearInterval(this.live);
        this.live = null;
        document.removeEventListener("keydown", this.onKey);
        this.overlay?.remove();
        this.overlay = null;
        this.check();
    }

    static signature(tickets) {
        return JSON.stringify(tickets.map(ticket => [ticket.id, ticket.label, ticket.status, ticket.messages?.length, ticket.presence?.online, ticket.presence?.window]));
    }

    /**
     * @param {boolean} [quiet] Abfrage im Hintergrund: nur neu zeichnen, wenn sich etwas geändert hat; Eingabe bleibt.
     */
    async load(quiet = false) {
        if (quiet && this.busy) return;
        try {
            const data = await SupportAdmin.request("/api/admin/support?panel=1");
            const changed = SupportAdmin.signature(data.tickets) !== SupportAdmin.signature(this.tickets);
            this.tickets = data.tickets;
            this.setCount(data.open);
            if (quiet && !changed) return;
            if (quiet) {
                const opened = this.tickets.find(ticket => ticket.id === this.openId);
                if (opened?.unread) {
                    opened.unread = false;
                    SupportAdmin.request("/api/admin/support/read", { id: opened.id }).catch(() => {});
                }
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

    /** "online · Support-Fenster offen" / "online" / "zuletzt online 22:10". */
    static presence(ticket, long = false) {
        const presence = ticket.presence ?? {};
        if (presence.online) {
            const text = presence.window ? (long ? "online - hat das Support-Fenster offen (Live)" : "online · Fenster offen") : "online";
            return `<span class="support-online support-online--on" title="Der Benutzer hat die App gerade offen">● ${SupportThread.esc(text)}</span>`;
        }
        if (!long || !presence.lastSeen) return "";
        return `<span class="support-online">zuletzt online ${SupportThread.esc(SupportThread.date(presence.lastSeen))}</span>`;
    }

    /** Sortiert und gefiltert. */
    visible() {
        const label = ticket => SupportAdmin.LABELS[ticket.label]?.order ?? 9;
        const list = this.tickets.filter(ticket => this.filter === "all" || (this.filter === "active" ? ticket.label !== "done" : ticket.label === this.filter));
        const sorters = {
            label: (a, b) => (label(a) - label(b)) || b.updatedAt.localeCompare(a.updatedAt),
            newest: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
            oldest: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
            subject: (a, b) => a.subject.localeCompare(b.subject, "de")
        };
        return list.sort(sorters[this.sort] ?? sorters.label);
    }

    static badge(label) {
        const info = SupportAdmin.LABELS[label] ?? { text: label };
        return `<span class="support-label support-label--${SupportThread.esc(label)}">${SupportThread.esc(info.text)}</span>`;
    }

    render() {
        if (!this.body) return;
        const esc = SupportThread.esc;
        const counts = Object.fromEntries(Object.keys(SupportAdmin.LABELS).map(key => [key, this.tickets.filter(ticket => ticket.label === key).length]));
        const filters = [["active", `Nicht erledigt (${this.tickets.length - counts.done})`], ...Object.entries(SupportAdmin.LABELS).map(([key, info]) => [key, `${info.text} (${counts[key]})`]), ["all", `Alle (${this.tickets.length})`]];
        const rows = this.visible().map(ticket => this.row(ticket)).join("");
        this.body.innerHTML = `
            ${this.error ? `<p class="support-note support-note--error" role="alert">${esc(this.error)}</p>` : ""}
            ${this.message ? `<p class="support-note support-note--ok" role="status">${esc(this.message)}</p>` : ""}
            <div class="admin-support-toolbar">
                <label>Anzeigen <select data-filter>${filters.map(([key, text]) => `<option value="${key}"${key === this.filter ? " selected" : ""}>${esc(text)}</option>`).join("")}</select></label>
                <label>Sortieren <select data-sort>${Object.entries(SupportAdmin.SORTS).map(([key, text]) => `<option value="${key}"${key === this.sort ? " selected" : ""}>${esc(text)}</option>`).join("")}</select></label>
                <button type="button" class="secondary" data-reload>Aktualisieren</button>
            </div>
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
    }

    row(ticket) {
        const esc = SupportThread.esc;
        const opened = ticket.id === this.openId;
        const who = ticket.email ? esc(ticket.email) : ticket.account ? "Konto (Mail an die Kontoadresse)" : "Ohne Anmeldung, ohne E-Mail (Antwort nur in der App)";
        return `<div class="admin-support-ticket support-label-border--${esc(ticket.label)}${opened ? " admin-support-ticket--open" : ""}" data-id="${esc(ticket.id)}">
            <button type="button" class="support-item${ticket.waiting ? " support-item--unread" : ""}" data-toggle>
                <span class="support-item__subject">${ticket.waiting ? `<span class="support-dot" aria-label="Wartet auf Antwort"></span>` : ""}${esc(ticket.subject)}</span>
                <span class="support-item__meta">${SupportAdmin.presence(ticket)} ${SupportAdmin.badge(ticket.label)} ${esc(SupportThread.date(ticket.updatedAt))}</span>
            </button>
            ${opened ? `<div class="admin-support-detail">
                <p class="muted">${SupportAdmin.presence(ticket, true)}${ticket.presence?.online || ticket.presence?.lastSeen ? " · " : ""}${who}${ticket.appVersion ? ` · App ${esc(ticket.appVersion)}` : ""} · erstellt ${esc(SupportThread.date(ticket.createdAt))}</p>
                <div class="admin-support-labels" role="group" aria-label="Einstufung">
                    ${Object.entries(SupportAdmin.LABELS).map(([key, info]) => `<button type="button" class="support-label support-label--${key}${ticket.label === key ? " support-label--active" : ""}" data-label="${key}" aria-pressed="${ticket.label === key}">${esc(info.text)}</button>`).join("")}
                </div>
                ${SupportThread.messages(ticket, { admin: true })}
                <form class="support-form" novalidate>
                    <label>Antwort an den Benutzer
                        <textarea name="text" rows="5" maxlength="4000" required placeholder="${ticket.presence?.online ? "Der Benutzer ist gerade online - Enter sendet, Umschalt+Enter für eine neue Zeile." : "Antwort schreiben ..."}"></textarea>
                    </label>
                    <div class="support-actions">
                        <button type="button" class="danger" data-delete>Löschen</button>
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
                    SupportAdmin.request("/api/admin/support/read", { id }).catch(() => {});
                }
                this.render();
                if (this.openId) {
                    const thread = this.body.querySelector(`[data-id="${CSS.escape(id)}"] .support-thread`);
                    if (thread) thread.scrollTop = thread.scrollHeight;
                    this.body.querySelector(`[data-id="${CSS.escape(id)}"] textarea`)?.focus();
                }
            };
            element.querySelectorAll("[data-label]").forEach(button => {
                button.onclick = () => this.action(() => SupportAdmin.request("/api/admin/support/label", { id, label: button.dataset.label }),
                    `Eingestuft als "${SupportAdmin.LABELS[button.dataset.label].text}".`);
            });
            element.querySelector("[data-delete]")?.addEventListener("click", async () => {
                const ok = await AdminConfirm.ask({ title: "Anfrage löschen?", message: [`"${ticket.subject}" wird mit dem ganzen Verlauf gelöscht.`, "Der Benutzer sieht sie danach auch nicht mehr."], confirm: "Löschen" });
                if (!ok) return;
                this.openId = null;
                await this.action(() => SupportAdmin.request("/api/admin/support/delete", { id }), "Anfrage gelöscht.");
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
                    const result = await SupportAdmin.request("/api/admin/support/reply", { id, text: form.text.value });
                    form.text.value = "";
                    if (done) await SupportAdmin.request("/api/admin/support/label", { id, label: "done" });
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
