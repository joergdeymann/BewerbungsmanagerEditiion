// payment/client/PaymentAdmin.js
/**
 * Admin-Block des Bezahlbausteins: Überweisungen prüfen und den Eingang bestätigen (schaltet frei) oder
 * ablehnen; dazu die letzten Zahlungen aller Arten. Nur für den Admin (der Server prüft das).
 *
 *   new PaymentAdmin(document.querySelector("#paymentAdmin"), { apiBase: "/api/payment" }).render();
 */
export class PaymentAdmin {
    constructor(container, options = {}) {
        this.container = container;
        this.apiBase = options.apiBase ?? "/api/payment";
        this.message = "";
    }

    static escape(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    async request(path, body = null) {
        const response = await fetch(`${this.apiBase}${path}`, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status} (nur direkt über localhost als Admin)`);
        return data;
    }

    async render() {
        let payments = [];
        try {
            payments = (await this.request("/admin/list")).payments;
        } catch (error) {
            this.message = error.message;
        }
        const esc = PaymentAdmin.escape;
        const money = payment => new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format(payment.amountCents / 100);
        const pending = payments.filter(payment => payment.status === "pending");
        const recent = payments.filter(payment => payment.status !== "pending").slice(0, 30);
        const row = (payment, actions) => `
            <tr>
                <td>${new Date(payment.createdAt).toLocaleDateString("de-DE")}</td>
                <td>${esc(payment.customerEmail ?? payment.customerName)}</td>
                <td>${esc(payment.reference)}</td>
                <td>${payment.months}</td>
                <td>${money(payment)}</td>
                <td>${esc(payment.method)}</td>
                <td>${actions}</td>
            </tr>`;

        this.container.innerHTML = `
            <div class="payment-admin">
                ${this.message ? `<p class="payment-message payment-message--info">${esc(this.message)}</p>` : ""}
                <h3>Offene Überweisungen</h3>
                ${pending.length ? `<table class="admin-table"><thead><tr><th>Datum</th><th>Kunde</th><th>Verwendungszweck enthält</th><th>Monate</th><th>Betrag</th><th>Art</th><th></th></tr></thead><tbody>
                    ${pending.map(payment => row(payment, `
                        <button type="button" class="primary" data-payment-confirm="${esc(payment.id)}">Eingang bestätigen</button>
                        <button type="button" class="danger" data-payment-reject="${esc(payment.id)}">Ablehnen</button>`)).join("")}
                </tbody></table>` : "<p>Keine offenen Überweisungen.</p>"}
                <h3>Letzte Zahlungen</h3>
                ${recent.length ? `<table class="admin-table"><thead><tr><th>Datum</th><th>Kunde</th><th>Kennung</th><th>Monate</th><th>Betrag</th><th>Art</th><th>Status</th></tr></thead><tbody>
                    ${recent.map(payment => row(payment, esc(payment.status))).join("")}
                </tbody></table>` : "<p>Noch keine.</p>"}
            </div>`;

        this.container.querySelectorAll("[data-payment-confirm]").forEach(button => {
            button.onclick = () => this.action("/admin/confirm", button.dataset.paymentConfirm, "Eingang bestätigt, Laufzeit freigeschaltet, Kunde per Mail informiert.");
        });
        this.container.querySelectorAll("[data-payment-reject]").forEach(button => {
            button.onclick = () => {
                if (confirm("Diese Überweisung wirklich ablehnen?")) this.action("/admin/reject", button.dataset.paymentReject, "Überweisung abgelehnt.");
            };
        });
    }

    async action(path, id, message) {
        try {
            await this.request(path, { id });
            this.message = message;
        } catch (error) {
            this.message = error.message;
        }
        await this.render();
    }
}
