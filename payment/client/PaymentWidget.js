// payment/client/PaymentWidget.js
/**
 * Bezahlblock (Blackbox, ohne Abhängigkeiten): Laufzeit wählen, Betrag sehen, mit PayPal, Kreditkarte oder
 * Überweisung bezahlen, eigene Zahlungen mit Status. Spricht nur mit den Routen des Bausteins
 * (Standard /api/payment). Stile: payment/client/payment.css.
 *
 *   const widget = new PaymentWidget(document.querySelector("#paymentBlock"), {
 *       apiBase: "/api/payment",
 *       qrSvg: text => QrCode.encode(text).toSvg(),   // optional: GiroCode für Überweisungen
 *       onPaid: () => { ... }                          // optional: z.B. Kontostand neu laden
 *   });
 *   widget.render();
 */
export class PaymentWidget {
    static STATUS = {
        pending: "Überweisung offen - wird nach Eingang freigeschaltet",
        redirected: "beim Zahlungsanbieter begonnen",
        paid: "bezahlt",
        cancelled: "abgebrochen",
        rejected: "abgelehnt"
    };
    static RESULT = {
        ok: ["ok", "Danke! Die Zahlung ist eingegangen, die Laufzeit ist freigeschaltet."],
        offen: ["info", "Die Zahlung wird noch vom Zahlungsanbieter geprüft. Die Freischaltung folgt automatisch."],
        abgebrochen: ["info", "Die Zahlung wurde abgebrochen. Es wurde nichts abgebucht."],
        fehler: ["error", "Die Zahlung konnte nicht abgeschlossen werden. Bitte erneut versuchen oder eine andere Zahlungsart wählen."]
    };

    /**
     * @param {HTMLElement} container Bereich für den Block.
     * @param {{apiBase?: string, qrSvg?: Function, onPaid?: Function, title?: string}} [options]
     */
    constructor(container, options = {}) {
        this.container = container;
        this.apiBase = options.apiBase ?? "/api/payment";
        this.qrSvg = options.qrSvg ?? null;
        this.onPaid = options.onPaid ?? (() => {});
        this.title = options.title ?? "Laufzeit kaufen";
        this.config = null;
        this.payments = [];
        this.months = null;
        this.bank = null;
        this.message = null;
        this.busy = false;
    }

    static escape(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    money(cents) {
        const currency = this.config?.currency ?? "EUR";
        return new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(cents / 100);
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
        this.readResult();
        try {
            this.config = await this.request("/config");
            this.months ??= Math.max(this.config.minMonths, Math.min(3, this.config.maxMonths));
            this.payments = (await this.request("/mine")).payments;
        } catch (error) {
            this.message = ["error", error.message];
        }
        this.draw();
    }

    /** Ergebnis nach der Rückkehr vom Zahlungsanbieter (?zahlung=...) anzeigen und aus der Adresse entfernen. */
    readResult() {
        const params = new URLSearchParams(location.search);
        const result = params.get("zahlung");
        if (!result) return;
        this.message = PaymentWidget.RESULT[result] ?? null;
        params.delete("zahlung");
        const query = params.toString();
        history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
        if (result === "ok") this.onPaid();
    }

    draw() {
        const esc = PaymentWidget.escape;
        const config = this.config;
        if (!config) {
            this.container.innerHTML = `<div class="payment-block">${this.messageHtml()}</div>`;
            return;
        }

        const methods = config.methods;
        const none = !methods.paypal && !methods.card && !methods.bank;
        const options = [];
        for (let months = config.minMonths; months <= config.maxMonths; months++) {
            options.push(`<option value="${months}" ${months === this.months ? "selected" : ""}>${months === 1 ? "1 Monat" : `${months} Monate`} - ${this.money(months * config.priceCentsPerMonth)}</option>`);
        }

        this.container.innerHTML = `
            <div class="payment-block">
                <h3>${esc(this.title)}</h3>
                <p class="payment-price">${this.money(config.priceCentsPerMonth)} je Monat. Die Laufzeit verlängert sich ab heute bzw. ab dem Ende der bezahlten Zeit.</p>
                ${none ? `<p class="payment-message payment-message--info">Zahlungen sind noch nicht eingerichtet.</p>` : `
                    <label class="payment-row">
                        <span>Laufzeit</span>
                        <select data-payment-months ${this.busy ? "disabled" : ""}>${options.join("")}</select>
                    </label>
                    <p class="payment-total">Betrag: <strong>${this.money(this.months * config.priceCentsPerMonth)}</strong></p>
                    <div class="payment-methods">
                        ${methods.paypal ? `<button type="button" class="payment-button payment-button--paypal" data-payment-method="paypal" ${this.busy ? "disabled" : ""}>Mit PayPal bezahlen</button>` : ""}
                        ${methods.card ? `<button type="button" class="payment-button" data-payment-method="card" ${this.busy ? "disabled" : ""}>Mit Kreditkarte bezahlen${methods.cardVia === "paypal" ? " (über PayPal, ohne Konto)" : ""}</button>` : ""}
                        ${methods.bank ? `<button type="button" class="payment-button" data-payment-method="bank" ${this.busy ? "disabled" : ""}>Per Überweisung bezahlen</button>` : ""}
                    </div>`}
                ${this.messageHtml()}
                ${this.bank ? this.bankHtml(this.bank) : ""}
                ${this.historyHtml()}
            </div>
        `;
        this.bind();
    }

    messageHtml() {
        if (!this.message) return "";
        const [type, text] = this.message;
        return `<p class="payment-message payment-message--${type}" role="status">${PaymentWidget.escape(text)}</p>`;
    }

    bankHtml(bank) {
        const esc = PaymentWidget.escape;
        const row = (label, value, copy = true) => `
            <div class="payment-bank-row"><span>${label}</span><strong>${esc(value)}</strong>
            ${copy ? `<button type="button" class="payment-copy" data-payment-copy="${esc(value)}" title="Kopieren">Kopieren</button>` : ""}</div>`;
        let qr = "";
        if (this.qrSvg && bank.epcQr) {
            try {
                qr = `<div class="payment-qr">${this.qrSvg(bank.epcQr)}<small>Mit der Banking-App scannen (GiroCode)</small></div>`;
            } catch {
                qr = "";
            }
        }
        return `
            <div class="payment-bank">
                <p><strong>Bitte überweise:</strong> Die Laufzeit wird freigeschaltet, sobald das Geld eingegangen ist; du bekommst eine E-Mail.
                   Bitte den Verwendungszweck genau so übernehmen.</p>
                <div class="payment-bank-grid">
                    <div>
                        ${row("Empfänger", bank.holder)}
                        ${row("IBAN", bank.iban)}
                        ${bank.bic ? row("BIC", bank.bic) : ""}
                        ${bank.bankName ? row("Bank", bank.bankName, false) : ""}
                        ${row("Betrag", `${bank.amount.replace(".", ",")} ${bank.currency}`)}
                        ${row("Verwendungszweck", bank.purpose)}
                    </div>
                    ${qr}
                </div>
            </div>`;
    }

    historyHtml() {
        if (!this.payments.length) return "";
        const esc = PaymentWidget.escape;
        const rows = this.payments.map(payment => `
            <li class="payment-history-item payment-history-item--${esc(payment.status)}">
                <span>${new Date(payment.createdAt).toLocaleDateString("de-DE")}: ${payment.months === 1 ? "1 Monat" : `${payment.months} Monate`},
                    ${this.money(payment.amountCents)}, ${esc({ paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[payment.method] ?? payment.method)}
                    - ${esc(PaymentWidget.STATUS[payment.status] ?? payment.status)}${payment.status === "paid" && payment.paidAt ? ` am ${new Date(payment.paidAt).toLocaleDateString("de-DE")}` : ""}
                    <small>(${esc(payment.reference)})</small></span>
                ${payment.status === "pending" ? `
                    <span class="payment-history-actions">
                        <button type="button" class="payment-link" data-payment-show="${esc(payment.id)}">Bankdaten</button>
                        <button type="button" class="payment-link" data-payment-cancel="${esc(payment.id)}">Zurückziehen</button>
                    </span>` : ""}
            </li>`).join("");
        return `<div class="payment-history"><h4>Deine Zahlungen</h4><ul>${rows}</ul></div>`;
    }

    bind() {
        const select = this.container.querySelector("[data-payment-months]");
        if (select) select.onchange = () => { this.months = Number(select.value); this.bank = null; this.draw(); };

        this.container.querySelectorAll("[data-payment-method]").forEach(button => {
            button.onclick = () => this.pay(button.dataset.paymentMethod);
        });
        this.container.querySelectorAll("[data-payment-copy]").forEach(button => {
            button.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(button.dataset.paymentCopy);
                    button.textContent = "Kopiert";
                } catch {
                    button.textContent = "Bitte markieren";
                }
            };
        });
        this.container.querySelectorAll("[data-payment-show]").forEach(button => {
            button.onclick = () => {
                const payment = this.payments.find(item => item.id === button.dataset.paymentShow);
                this.bank = payment?.bank ?? null;
                this.draw();
            };
        });
        this.container.querySelectorAll("[data-payment-cancel]").forEach(button => {
            button.onclick = () => this.run(async () => {
                await this.request("/cancel", { id: button.dataset.paymentCancel });
                this.bank = null;
                this.message = ["info", "Die Überweisung wurde zurückgezogen."];
                this.payments = (await this.request("/mine")).payments;
            });
        });
    }

    async run(action) {
        this.busy = true;
        this.draw();
        try {
            await action();
        } catch (error) {
            this.message = ["error", error.message];
        }
        this.busy = false;
        this.draw();
    }

    pay(method) {
        return this.run(async () => {
            const result = await this.request("/start", { months: this.months, method });
            if (result.redirectUrl) {
                this.message = ["info", "Weiter zum Zahlungsanbieter ..."];
                location.assign(result.redirectUrl);
                return;
            }
            this.bank = result.bank;
            this.message = ["ok", "Die Überweisung ist vorgemerkt. Wir haben dir die Bankdaten auch per E-Mail geschickt."];
            this.payments = (await this.request("/mine")).payments;
        });
    }
}
