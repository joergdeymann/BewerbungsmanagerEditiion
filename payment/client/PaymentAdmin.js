// payment/client/PaymentAdmin.js
/**
 * Admin-Block des Bezahlbausteins: Überweisungen prüfen und den Eingang bestätigen (schaltet frei) oder
 * ablehnen; Widerrufe (Erstattung von Hand, dann als erledigt markieren); dazu die letzten Zahlungen aller Arten
 * mit Rechnung (PDF) und E-Rechnung (XML). Nur für den Admin (der Server prüft das).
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
        let withdrawals = [];
        try {
            payments = (await this.request("/admin/list")).payments;
            withdrawals = (await this.request("/admin/withdrawals")).withdrawals;
        } catch (error) {
            this.message = error.message;
        }
        const esc = PaymentAdmin.escape;
        const money = payment => new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format(payment.amountCents / 100);
        const pending = payments.filter(payment => payment.status === "pending");
        const recent = payments.filter(payment => payment.status !== "pending").slice(0, 30);
        const refunds = payments.filter(payment => payment.refund && ["open", "failed", "processing"].includes(payment.refund.status));
        const refundMoney = payment => new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format(payment.refund.amountCents / 100);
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
                <h3>Offene Erstattungen (Kündigung/Widerruf)</h3>
                ${refunds.length ? `<table class="admin-table"><thead><tr><th>Gekündigt</th><th>Kunde</th><th>Kennung</th><th>Erstattung</th><th>Wohin / was tun</th><th></th></tr></thead><tbody>
                    ${refunds.map(payment => `
                        <tr>
                            <td>${new Date(payment.refund.at).toLocaleDateString("de-DE")}</td>
                            <td>${esc(payment.customerEmail)}</td>
                            <td>${esc(payment.reference)}</td>
                            <td><strong>${refundMoney(payment)}</strong><br><small>${payment.refund.type === "withdrawal" ? "Widerruf (voll)" : `${payment.refund.months} Restmonat(e) × ½`}</small></td>
                            <td>${payment.refund.status === "failed"
                                ? `Automatisch fehlgeschlagen: ${esc(payment.refundAdmin?.error ?? "")}<br>Im Konto bei ${esc(payment.provider)} von Hand erstatten.`
                                : payment.refundAdmin?.iban
                                    ? `Überweisen an ${esc(payment.refundAdmin.holder)}<br><code>${esc(payment.refundAdmin.iban)}</code><br>Zweck: Erstattung ${esc(payment.reference)}`
                                    : `Zurück auf das Absenderkonto der Überweisung ${esc(payment.reference)} (Kontoauszug)<br>Zweck: Erstattung ${esc(payment.reference)}`}</td>
                            <td>${payment.refund.status === "processing" ? "läuft ..." : `<button type="button" class="primary" data-refund-done="${esc(payment.id)}">Erstattet</button>`}</td>
                        </tr>`).join("")}
                </tbody></table>
                <p class="admin-hint">"Erstattet" erstellt die Rechnungskorrektur und schickt sie dem Kunden und dir.</p>` : "<p>Keine offenen Erstattungen.</p>"}
                <h3>Widerrufe</h3>
                ${withdrawals.length ? `<table class="admin-table"><thead><tr><th>Eingang</th><th>Name / E-Mail</th><th>Vertrag</th><th>Zahlung</th><th>Frist</th><th></th></tr></thead><tbody>
                    ${withdrawals.map(item => `
                        <tr>
                            <td>${new Date(item.createdAt).toLocaleString("de-DE")}</td>
                            <td>${esc(item.name)}<br><small>${esc(item.email)}</small></td>
                            <td>${esc(item.contract)}</td>
                            <td>${item.payment ? `${esc(item.payment.reference)}, ${money(item.payment)}, ${esc(item.payment.method)}, ${esc(item.payment.status)}${item.emailMatches ? "" : "<br><small>E-Mail weicht ab - prüfen</small>"}` : "nicht zugeordnet"}</td>
                            <td>${item.inTime === null ? "-" : item.inTime ? "innerhalb 14 Tage" : "<strong>nach 14 Tagen</strong>"}</td>
                            <td>${item.done ? `erledigt ${item.doneAt ? new Date(item.doneAt).toLocaleDateString("de-DE") : ""}` : `<button type="button" class="primary" data-withdrawal-done="${esc(item.id)}">Erstattet / erledigt</button>`}</td>
                        </tr>`).join("")}
                </tbody></table>
                <p class="admin-hint">Erstattung innerhalb von 14 Tagen über dieselbe Zahlungsart (z.B. PayPal &rarr; Rückzahlung); der Anteil für die schon genutzte Zeit darf einbehalten werden. Laufzeit des Kontos bei Bedarf unter "Konten" anpassen.</p>` : "<p>Keine Widerrufe.</p>"}
                <h3>Letzte Zahlungen</h3>
                ${recent.length ? `<table class="admin-table"><thead><tr><th>Datum</th><th>Kunde</th><th>Kennung</th><th>Monate</th><th>Betrag</th><th>Art</th><th>Status</th></tr></thead><tbody>
                    ${recent.map(payment => row(payment, `${esc(payment.status)}${payment.invoiceNumber ? ` - <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}" target="_blank" rel="noopener">${esc(payment.invoiceNumber)}</a>${payment.eInvoice ? ` · <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}&amp;format=xml" download="${esc(payment.invoiceNumber)}.xml">XML</a>` : ""}` : ""}${payment.withdrawn ? " - <strong>Widerruf</strong>" : ""}${payment.refund && payment.refund.status !== "none" ? ` - Erstattung ${refundMoney(payment)} (${esc(payment.refund.status)})${payment.refund.correctionNumber ? ` · <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}&amp;doc=correction" target="_blank" rel="noopener">${esc(payment.refund.correctionNumber)}</a> · <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}&amp;doc=correction&amp;format=xml" download="${esc(payment.refund.correctionNumber)}.xml">XML</a>` : ""}` : ""}`)).join("")}
                </tbody></table>` : "<p>Noch keine.</p>"}
            </div>`;

        this.container.querySelectorAll("[data-payment-confirm]").forEach(button => {
            button.onclick = () => this.action("/admin/confirm", button.dataset.paymentConfirm, "Eingang bestätigt, Laufzeit freigeschaltet, Kunde per Mail informiert.");
        });
        this.container.querySelectorAll("[data-refund-done]").forEach(button => {
            button.onclick = () => this.action("/admin/refund-done", button.dataset.refundDone, "Erstattung erledigt - Rechnungskorrektur verschickt.");
        });
        this.container.querySelectorAll("[data-withdrawal-done]").forEach(button => {
            button.onclick = () => this.action("/admin/withdrawal-done", button.dataset.withdrawalDone, "Widerruf als erledigt markiert.");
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
