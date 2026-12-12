// payment/client/CancelWidget.js
/**
 * Vertrag kündigen (Blackbox des Bezahlbausteins): zeigt, bis wann das Konto noch nutzbar ist und wie viel
 * erstattet wird (innerhalb von 14 Tagen nach der Bestellung: voller Betrag als Widerruf; sonst je voller
 * Restmonat der halbe Monatspreis) und wohin das Geld zurückgeht. Bei Überweisungen kann eine IBAN angegeben
 * werden; ohne Angabe geht das Geld an das Konto, von dem überwiesen wurde. Die Daten bleiben nach dem Ende
 * 60 Tage erhalten (Konto kann in der Zeit wieder verlängert werden) und werden dann gelöscht. Spricht nur mit /api/payment/contract-preview und /contract-cancel.
 *
 *   new CancelWidget(element, { onDone: result => ... }).render();
 */
export class CancelWidget {
    constructor(container, options = {}) {
        this.container = container;
        this.apiBase = options.apiBase ?? "/api/payment";
        this.onDone = options.onDone ?? (() => {});
        this.links = { terms: "#/agb", withdrawal: "#/widerruf", ...(options.links ?? {}) };
        this.quote = null;
        this.open = false;
        this.confirmed = false;
        this.iban = "";
        this.holder = "";
        this.message = null;
        this.busy = false;
    }

    static escape(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    money(cents) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: this.quote?.currency ?? "EUR" }).format(cents / 100);
    }

    async request(path, body = null) {
        const response = await fetch(`${this.apiBase}${path}`, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        return data;
    }

    async render() {
        try {
            this.quote = await this.request("/contract-preview");
        } catch (error) {
            this.quote = null;
            this.message = ["error", error.message];
        }
        this.draw();
    }

    draw() {
        const esc = CancelWidget.escape;
        const quote = this.quote;
        if (!quote?.possible) {
            this.container.innerHTML = this.message ? `<p class="payment-message payment-message--${this.message[0]}" role="status">${esc(this.message[1])}</p>` : "";
            return;
        }
        const until = new Date(quote.accessUntil);
        const endsNow = until.getTime() <= Date.now() + 60 * 1000;
        const rows = quote.items.map(item => `
            <tr>
                <td>${esc(item.reference)}</td>
                <td>${item.type === "withdrawal"
                    ? `Widerruf (innerhalb ${quote.withdrawalDays} Tagen): voller Betrag`
                    : item.months ? `${item.months} voller Restmonat${item.months === 1 ? "" : "e"} × halber Monatspreis` : "nur der angefangene Monat - keine Erstattung"}</td>
                <td class="cancel-amount">${this.money(item.amountCents)}</td>
                <td>${item.amountCents ? `zurück auf dein ${esc(item.target)}` : ""}</td>
            </tr>`).join("");

        this.container.innerHTML = `
            <div class="payment-block payment-block--cancel">
                <h3>Vertrag kündigen</h3>
                ${!this.open ? `
                    <p>Du kannst jederzeit kündigen. Innerhalb von ${quote.withdrawalDays} Tagen nach der Bestellung bekommst du den vollen Betrag zurück,
                       danach für jeden vollen Restmonat den halben Monatspreis. Der angefangene Monat bleibt nutzbar.
                       Details: <a href="${esc(this.links.terms)}" target="_blank" rel="noopener">AGB</a>,
                       <a href="${esc(this.links.withdrawal)}" target="_blank" rel="noopener">Widerrufsbelehrung</a>.</p>
                    <div><button type="button" class="payment-button" data-cancel-open>Kündigung ansehen</button></div>` : `
                    <p class="cancel-summary">${endsNow
                        ? "<strong>Die bezahlte Nutzung endet sofort.</strong>"
                        : `Du kannst dein Konto noch bis <strong>${esc(until.toLocaleDateString("de-DE"))}</strong> nutzen.`}
                       Erstattung insgesamt: <strong>${this.money(quote.totalCents)}</strong>.</p>
                    <table class="cancel-table">
                        <thead><tr><th>Zahlung</th><th>Berechnung</th><th>Erstattung</th><th>Wohin</th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                    ${quote.needsIban ? `
                        <p class="payment-hint">Du hast per Überweisung bezahlt. Ohne Angabe überweisen wir die Erstattung auf das Konto, von dem du bezahlt hast. Soll sie auf ein anderes Konto, trage es hier ein:</p>
                        <div class="payment-billing-grid">
                            <label class="payment-field"><span>Kontoinhaber</span><input data-cancel-holder value="${esc(this.holder)}" maxlength="70" autocomplete="name"></label>
                            <label class="payment-field"><span>IBAN</span><input data-cancel-iban value="${esc(this.iban)}" maxlength="42" autocomplete="off" spellcheck="false" placeholder="DE.."></label>
                        </div>` : ""}
                    <p class="payment-hint">Deine Daten bleiben nach dem Ende noch 60 Tage erhalten - in der Zeit kannst du dein Konto durch eine neue Laufzeit wieder aktivieren. Danach wird das Konto mit allen Bewerbungen und Dateien gelöscht. Eine Sicherung kannst du unter "Daten" herunterladen.</p>
                    <label class="payment-check"><input type="checkbox" data-cancel-confirm ${this.confirmed ? "checked" : ""}>
                        <span>Ich möchte meinen Vertrag kündigen.</span></label>
                    <div class="withdrawal-actions">
                        <button type="button" class="payment-button" data-cancel-close ${this.busy ? "disabled" : ""}>Abbrechen</button>
                        <button type="button" class="payment-button payment-button--withdraw" data-cancel-submit ${this.busy ? "disabled" : ""}>Vertrag kündigen</button>
                    </div>`}
                ${this.message ? `<p class="payment-message payment-message--${this.message[0]}" role="status">${esc(this.message[1])}</p>` : ""}
            </div>`;
        this.bind();
    }

    bind() {
        const on = (selector, event, handler) => { const element = this.container.querySelector(selector); if (element) element[event] = handler; };
        on("[data-cancel-open]", "onclick", () => { this.open = true; this.message = null; this.draw(); });
        on("[data-cancel-close]", "onclick", () => { this.open = false; this.message = null; this.draw(); });
        on("[data-cancel-confirm]", "onchange", event => { this.confirmed = event.target.checked; });
        on("[data-cancel-iban]", "oninput", event => { this.iban = event.target.value; });
        on("[data-cancel-holder]", "oninput", event => { this.holder = event.target.value; });
        on("[data-cancel-submit]", "onclick", () => this.submit());
    }

    async submit() {
        if (!this.confirmed) {
            this.message = ["error", "Bitte bestätigen, dass du kündigen möchtest."];
            this.draw();
            return;
        }
        if (this.iban.trim() && (!this.holder.trim() || this.iban.replace(/\s/g, "").length < 15)) {
            this.message = ["error", "Für ein anderes Konto bitte Kontoinhaber und vollständige IBAN angeben."];
            this.draw();
            return;
        }
        this.busy = true;
        this.draw();
        try {
            const result = await this.request("/contract-cancel", { confirm: true, iban: this.iban, holder: this.holder });
            const failed = result.refunds.filter(item => item.status === "failed").length;
            this.message = ["ok", `Gekündigt. ${result.totalCents ? `Erstattung ${this.money(result.totalCents)}` : "Keine Erstattung"}${failed ? " - die automatische Erstattung hat nicht geklappt, wir erledigen sie von Hand" : ""}. Eine Bestätigung kommt per E-Mail.`];
            this.open = false;
            this.busy = false;
            this.quote = { possible: false };
            this.draw();
            this.onDone(result);
        } catch (error) {
            this.busy = false;
            this.message = ["error", error.message];
            this.draw();
        }
    }
}
