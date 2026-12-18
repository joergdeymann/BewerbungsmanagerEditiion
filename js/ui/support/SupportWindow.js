// js/ui/support/SupportWindow.js
import { SupportApi } from "../../api/SupportApi.js";
import { AppVersion } from "../../constants/AppVersion.js";
import { SupportThread } from "./SupportThread.js";

/**
 * Fenster "Support" (Footer und Glocke im Kopf): eigene Anfragen ansehen, neue Anfrage schreiben, im Verlauf
 * antworten. Ohne Anmeldung gehört die Anfrage zu diesem Browser (Cookie); optional eine E-Mail-Adresse für die
 * Benachrichtigung bei einer Antwort. Angemeldet geht die Benachrichtigung an die Adresse des Kontos.
 */
export class SupportWindow {
    static current = null;

    /**
     * @param {{onChange?: Function}} options onChange: nach jeder Änderung (Glocke aktualisieren).
     */
    constructor({ onChange = () => {} } = {}) {
        this.onChange = onChange;
        this.data = { tickets: [], unread: 0, accountEmail: "" };
        this.view = "list";
        this.ticketId = null;
        this.message = "";
    }

    /** Öffnen (eine offene Instanz wird wiederverwendet). */
    static open(options = {}, start = null) {
        if (!SupportWindow.current) SupportWindow.current = new SupportWindow(options);
        return SupportWindow.current.show(start);
    }

    async show(start = null) {
        if (!this.overlay?.isConnected) this.mount();
        await this.load();
        if (start) this.view = start;
        else if (!this.data.tickets.length) this.view = "new";
        else if (this.data.tickets.filter(ticket => ticket.unread).length === 1) this.openTicket(this.data.tickets.find(ticket => ticket.unread).id);
        this.render();
    }

    mount() {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay support-overlay";
        overlay.innerHTML = `<div class="support-window" role="dialog" aria-modal="true" aria-labelledby="supportTitle">
            <div class="support-window__head">
                <h2 id="supportTitle">Support <span class="support-presence" hidden></span></h2>
                <button type="button" class="secondary support-close" aria-label="Schließen" title="Schließen">✕</button>
            </div>
            <div class="support-window__body"></div>
        </div>`;
        overlay.addEventListener("click", event => {
            if (event.target === overlay) this.close();
        });
        overlay.querySelector(".support-close").onclick = () => this.close();
        this.onKey = event => {
            if (event.key === "Escape") this.close();
        };
        document.addEventListener("keydown", this.onKey);
        document.body.append(overlay);
        this.overlay = overlay;
        this.body = overlay.querySelector(".support-window__body");
    }

    close() {
        document.removeEventListener("keydown", this.onKey);
        this.overlay?.remove();
        this.overlay = null;
        SupportWindow.current = null;
        this.onChange();
    }

    async load() {
        try {
            this.data = await SupportApi.list(true);
            this.error = "";
        } catch (error) {
            this.error = error.message;
        }
    }

    /** Kennung des Standes: neu zeichnen nur, wenn sich etwas geändert hat. */
    static signature(data) {
        return JSON.stringify((data.tickets ?? []).map(ticket => [ticket.id, ticket.status, ticket.messages?.length, ticket.unread]));
    }

    /** Neuer Stand vom Server (Glocke fragt alle 4 Sekunden): Antworten sofort zeigen, Eingaben bleiben erhalten. */
    refresh(data) {
        if (!this.overlay?.isConnected) return;
        const changed = SupportWindow.signature(data) !== SupportWindow.signature(this.data);
        this.data = data;
        if (this.view === "ticket") {
            const ticket = this.ticket();
            if (ticket?.unread) {
                ticket.unread = false;
                SupportApi.read(ticket.id).catch(() => {});
            }
        }
        this.showPresence();
        if (!changed || this.view === "new") return;
        const field = this.body.querySelector("textarea");
        const text = field?.value ?? "";
        const focused = field && document.activeElement === field;
        const caret = field?.selectionStart ?? text.length;
        this.render();
        const next = this.body.querySelector("textarea");
        if (next && text) next.value = text;
        if (next && focused) {
            next.focus();
            next.setSelectionRange(caret, caret);
        }
    }

    showPresence() {
        const pill = this.overlay?.querySelector(".support-presence");
        if (!pill) return;
        pill.hidden = !this.data.supportOnline;
        pill.textContent = "● Support ist gerade online";
    }

    async openTicket(id) {
        this.ticketId = id;
        this.view = "ticket";
        const ticket = this.ticket();
        if (ticket?.unread) {
            ticket.unread = false;
            SupportApi.read(id).then(() => this.onChange()).catch(() => {});
        }
    }

    ticket() {
        return this.data.tickets.find(ticket => ticket.id === this.ticketId) ?? null;
    }

    note() {
        if (this.error) return `<p class="support-note support-note--error" role="alert">${SupportThread.esc(this.error)}</p>`;
        if (this.message) return `<p class="support-note support-note--ok" role="status">${SupportThread.esc(this.message)}</p>`;
        return "";
    }

    render() {
        if (!this.body) return;
        this.showPresence();
        if (this.view === "new") this.renderNew();
        else if (this.view === "ticket" && this.ticket()) this.renderTicket();
        else this.renderList();
        this.message = "";
    }

    renderList() {
        const esc = SupportThread.esc;
        const rows = this.data.tickets.map(ticket => `
            <button type="button" class="support-item${ticket.unread ? " support-item--unread" : ""}" data-id="${esc(ticket.id)}">
                <span class="support-item__subject">${ticket.unread ? `<span class="support-dot" aria-label="Neue Antwort"></span>` : ""}${esc(ticket.subject)}</span>
                <span class="support-item__meta">${SupportThread.status(ticket)} ${esc(SupportThread.date(ticket.updatedAt))}</span>
            </button>`).join("");
        this.body.innerHTML = `${this.note()}
            <div class="support-actions"><button type="button" class="primary" data-action="new">+ Neue Anfrage</button></div>
            <h3>Meine Anfragen</h3>
            <div class="support-list">${rows || `<p class="muted">Noch keine Anfragen.</p>`}</div>`;
        this.body.querySelector("[data-action='new']").onclick = () => {
            this.view = "new";
            this.render();
        };
        this.body.querySelectorAll(".support-item").forEach(button => {
            button.onclick = () => {
                this.openTicket(button.dataset.id);
                this.render();
            };
        });
    }

    renderNew() {
        const esc = SupportThread.esc;
        const loggedIn = Boolean(this.data.accountEmail);
        this.body.innerHTML = `${this.note()}
            <form class="support-form" novalidate>
                <label>Betreff
                    <input name="subject" maxlength="120" required placeholder="Worum geht es?">
                </label>
                <label>Dein Anliegen
                    <textarea name="text" rows="8" maxlength="4000" required placeholder="Beschreibe dein Anliegen möglichst genau - z.B. was du getan hast und was passiert ist."></textarea>
                </label>
                ${loggedIn
                    ? `<p class="muted">Die Antwort siehst du hier in der App (Glocke oben); zusätzlich bekommst du eine Mail an ${esc(this.data.accountEmail)}.</p>`
                    : `<label>E-Mail für die Benachrichtigung (optional)
                        <input name="email" type="email" maxlength="200" placeholder="max.mustermann@beispiel.de" autocomplete="email">
                    </label>
                    <p class="muted">Die Antwort siehst du hier in der App in diesem Browser (Glocke oben). Mit E-Mail-Adresse bekommst du die Antwort zusätzlich per Mail.</p>`}
                <p class="muted">Bitte keine Kennwörter, Schlüssel oder Zahlungsdaten mitschicken.</p>
                <div class="support-actions">
                    ${this.data.tickets.length ? `<button type="button" class="secondary" data-action="back">Zurück</button>` : ""}
                    <button type="submit" class="primary">Senden</button>
                </div>
            </form>`;
        const form = this.body.querySelector("form");
        this.body.querySelector("[data-action='back']")?.addEventListener("click", () => {
            this.view = "list";
            this.render();
        });
        form.subject.focus();
        form.onsubmit = async event => {
            event.preventDefault();
            const button = form.querySelector("[type='submit']");
            button.disabled = true;
            try {
                const { ticket } = await SupportApi.create({
                    subject: form.subject.value, text: form.text.value, email: form.email?.value ?? "", appVersion: AppVersion.VERSION
                });
                this.data.tickets.unshift(ticket);
                this.ticketId = ticket.id;
                this.view = "ticket";
                this.error = "";
                this.message = "Danke! Deine Anfrage ist angekommen - wir antworten so schnell wie möglich.";
                this.render();
                this.onChange();
            } catch (error) {
                button.disabled = false;
                this.showError(error.message);
            }
        };
    }

    renderTicket() {
        const ticket = this.ticket();
        const esc = SupportThread.esc;
        const closed = ticket.status === "closed";
        this.body.innerHTML = `${this.note()}
            <div class="support-ticket-head">
                <h3>${esc(ticket.subject)}</h3>
                ${SupportThread.status(ticket)}
            </div>
            ${SupportThread.messages(ticket)}
            <form class="support-form" novalidate>
                <label>${closed ? "Neue Nachricht (öffnet die Anfrage wieder)" : "Antworten"}
                    <textarea name="text" rows="4" maxlength="4000" required placeholder="${this.data.supportOnline ? "Der Support ist gerade da - Enter sendet, Umschalt+Enter für eine neue Zeile." : ""}"></textarea>
                </label>
                <div class="support-actions">
                    <button type="button" class="secondary" data-action="back" title="Zurück zu meinen Anfragen">Zurück</button>
                    <button type="button" class="secondary" data-action="${closed ? "reopen" : "close"}">${closed ? "Wieder öffnen" : "Als erledigt markieren"}</button>
                    <button type="submit" class="primary">Senden</button>
                </div>
            </form>`;
        const thread = this.body.querySelector(".support-thread");
        thread.scrollTop = thread.scrollHeight;
        const form = this.body.querySelector("form");
        SupportWindow.enterSends(form);
        this.body.querySelector("[data-action='back']").onclick = async () => {
            this.view = "list";
            await this.load();
            this.render();
        };
        this.body.querySelector("[data-action='close'], [data-action='reopen']").onclick = async () => {
            try {
                if (closed) await SupportApi.reopen(ticket.id);
                else await SupportApi.close(ticket.id);
                await this.load();
                this.render();
                this.onChange();
            } catch (error) {
                this.showError(error.message);
            }
        };
        form.onsubmit = async event => {
            event.preventDefault();
            const button = form.querySelector("[type='submit']");
            button.disabled = true;
            try {
                const { ticket: updated } = await SupportApi.reply(ticket.id, form.text.value);
                this.data.tickets = this.data.tickets.map(item => item.id === updated.id ? updated : item);
                this.error = "";
                this.message = this.data.supportOnline ? "" : "Nachricht gesendet.";
                this.render();
                this.body.querySelector("textarea")?.focus();
                this.onChange();
            } catch (error) {
                button.disabled = false;
                this.showError(error.message);
            }
        };
    }

    /** Enter sendet (Umschalt+Enter = neue Zeile) - für ein schnelles Hin und Her. */
    static enterSends(form) {
        form.text.addEventListener("keydown", event => {
            if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                if (form.text.value.trim()) form.requestSubmit();
            }
        });
    }

    showError(message) {
        let note = this.body.querySelector(".support-note--error");
        if (!note) {
            note = Object.assign(document.createElement("p"), { className: "support-note support-note--error" });
            note.setAttribute("role", "alert");
            this.body.prepend(note);
        }
        note.textContent = message;
    }
}
