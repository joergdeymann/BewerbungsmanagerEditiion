// js/ui/support/SupportThread.js
/**
 * Darstellung einer Support-Anfrage (Verlauf, Status) - gemeinsam für App (SupportWindow) und Adminbereich
 * (admin/SupportAdmin.js). Alle Texte werden maskiert.
 */
export class SupportThread {
    static STATUS = { open: "Wartet auf Antwort", answered: "Beantwortet", closed: "Erledigt" };

    static esc(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    static date(value) {
        const time = Date.parse(value ?? "");
        if (!Number.isFinite(time)) return "";
        return new Date(time).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    }

    static status(ticket, admin = false) {
        const label = admin && ticket.status === "open" ? "Offen" : SupportThread.STATUS[ticket.status] ?? ticket.status;
        return `<span class="support-status support-status--${SupportThread.esc(ticket.status)}">${SupportThread.esc(label)}</span>`;
    }

    /**
     * @param {object} ticket Anfrage mit messages [{from, text, at}].
     * @param {{admin?: boolean}} options admin: Sicht des Supports ("Benutzer" / "Du (Support)").
     */
    static messages(ticket, { admin = false, meId = "" } = {}) {
        const esc = SupportThread.esc;
        return `<div class="support-thread">${(ticket.messages ?? []).map(message => {
            const mine = admin ? message.from === "admin" : message.from === "user";
            // Support-Sicht: wer geantwortet hat (Admin oder Moderator); der Benutzer sieht nur "Support"
            const staff = message.by?.id && message.by.id !== meId ? `Support - ${message.by.name}` : "Du (Support)";
            const who = message.from === "admin" ? (admin ? staff : "Support") : (admin ? "Benutzer" : "Du");
            return `<div class="support-message support-message--${mine ? "mine" : "other"}">
                <div class="support-message__meta">${esc(who)} · ${esc(SupportThread.date(message.at))}</div>
                <div class="support-message__text">${esc(message.text)}</div>
            </div>`;
        }).join("")}</div>`;
    }
}
