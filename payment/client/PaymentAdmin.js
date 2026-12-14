// payment/client/PaymentAdmin.js
/**
 * Admin-Block des Bezahlbausteins: Überweisungen prüfen und den Eingang bestätigen (schaltet frei) oder
 * ablehnen; Widerrufe (Erstattung von Hand, dann als erledigt markieren); dazu die letzten Zahlungen aller Arten
 * mit Rechnung (PDF) und E-Rechnung (XML). Nur für den Admin (der Server prüft das).
 * Offene Erstattungen per Überweisung: Empfänger, IBAN, Betrag und Zweck zum Kopieren und ein GiroCode
 * (mit der Banking-App scannen, mit pushTAN freigeben), danach "Überwiesen" (erstellt die Rechnungskorrektur).
 *
 *   new PaymentAdmin(document.querySelector("#paymentAdmin"), {
 *       apiBase: "/api/payment",
 *       qrSvg: text => QrCode.encode(text).toSvg()   // optional: GiroCode
 *   }).render();
 */
export class PaymentAdmin {
    constructor(container, options = {}) {
        this.container = container;
        this.apiBase = options.apiBase ?? "/api/payment";
        this.qrSvg = options.qrSvg ?? null;
        this.message = "";
        this.openQr = new Set();   // Erstattungen mit aufgeklapptem GiroCode
    }

    /** GiroCode (EPC069-12) für eine Erstattung: Banking-Apps füllen damit die Überweisung aus. */
    static epcQr(payment) {
        const amount = (payment.refund.amountCents / 100).toFixed(2);
        return ["BCD", "002", "1", "SCT", "", payment.refundAdmin.holder.slice(0, 70), payment.refundAdmin.iban,
            `${payment.currency}${amount}`, "", "", `Erstattung ${payment.reference}`.slice(0, 140), ""].join("\n");
    }

    /** Deutscher Status; "beim Anbieter" mit Knopf zum Nachfragen (Käufer nicht zurückgekommen). */
    static STATUS = {
        created: "angelegt",
        redirected: "beim Anbieter - Rückkehr offen",
        pending: "Überweisung offen",
        paid: "bezahlt",
        cancelled: "abgebrochen",
        rejected: "abgelehnt"
    };

    static statusHtml(payment, esc) {
        const text = esc(PaymentAdmin.STATUS[payment.status] ?? payment.status);
        if (payment.status !== "redirected") return text;
        const back = payment.returnedAt
            ? `Käufer kam am ${new Date(payment.returnedAt).toLocaleString("de-DE")} zurück`
            : "Käufer ist noch nicht zur Seite zurückgekommen";
        return `${text}<br><small>${esc(back)}${payment.message ? ` · ${esc(payment.message)}` : ""}</small><br><button type="button" class="secondary" data-payment-check="${esc(payment.id)}" title="Bei PayPal bzw. Stripe nachfragen, ob bezahlt wurde">Beim Anbieter prüfen</button>`;
    }

    static REFUND_STATE = { done: "erledigt", open: "offen", processing: "läuft", retrying: "wird wiederholt", failed: "fehlgeschlagen", waived: "verzichtet", none: "keine" };

    static formatIban(iban) {
        return String(iban ?? "").replace(/(.{4})/g, "$1 ").trim();
    }

    refundTodo(payment, money) {
        const esc = PaymentAdmin.escape;
        const next = payment.refundAdmin?.nextAttemptAt ? new Date(payment.refundAdmin.nextAttemptAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : null;
        if (payment.refund.status === "retrying") return `Störung beim Anbieter: ${esc(payment.refundAdmin?.error ?? "")}<br>Automatischer Versuch ${esc(payment.refundAdmin?.attempts ?? 1)} von 5 - nächster um ${esc(next ?? "-")} (alle 30 Sekunden).`;
        if (payment.refund.status === "failed") return `Automatisch fehlgeschlagen${payment.refundAdmin?.attempts > 1 ? ` (${esc(payment.refundAdmin.attempts)} Versuche)` : ""}: ${esc(payment.refundAdmin?.error ?? "")}<br>${payment.refundAdmin?.transient && next ? `Wird stündlich weiter versucht, nächster um ${esc(next)}. ` : ""}Erneut versuchen oder im Konto bei ${esc(payment.provider)} von Hand erstatten.`;
        if (!payment.refundAdmin?.iban) return `Zurück auf das Absenderkonto der Überweisung ${esc(payment.reference)} (Kontoauszug)<br>Zweck: Erstattung ${esc(payment.reference)}`;
        const copy = (label, value, shown = value) => `
            <div class="refund-copy"><span>${label}</span><strong>${esc(shown)}</strong>
                <button type="button" class="secondary refund-copy-button" data-copy="${esc(value)}" title="Kopieren">Kopieren</button></div>`;
        const open = this.openQr.has(payment.id);
        return `
            ${copy("Empfänger", payment.refundAdmin.holder)}
            ${copy("IBAN", payment.refundAdmin.iban, PaymentAdmin.formatIban(payment.refundAdmin.iban))}
            ${copy("Betrag", (payment.refund.amountCents / 100).toFixed(2).replace(".", ","), money)}
            ${copy("Zweck", `Erstattung ${payment.reference}`)}
            ${this.qrSvg ? `<button type="button" class="secondary" data-refund-qr="${esc(payment.id)}">${open ? "GiroCode ausblenden" : "Überweisen mit GiroCode"}</button>
                ${open ? `<div class="refund-qr">${this.qrSvg(PaymentAdmin.epcQr(payment))}
                    <small>Mit der Banking-App (z.B. App Sparkasse &rarr; Scannen) einlesen, prüfen, mit pushTAN freigeben - dann "Überwiesen" klicken.</small></div>` : ""}` : ""}`;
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
        const refunds = payments.filter(payment => payment.refund && ["open", "failed", "processing", "retrying"].includes(payment.refund.status));
        const refundMoney = payment => new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format(payment.refund.amountCents / 100);
        const row = (payment, actions) => `
            <tr>
                <td>${new Date(payment.createdAt).toLocaleDateString("de-DE")}</td>
                <td>${esc(payment.customerEmail ?? payment.customerName)}</td>
                <td>${payment.test ? '<strong title="Testzahlung (Sandbox/Stripe-Test) - kein echtes Geld">TEST</strong> ' : ""}${esc(payment.reference)}</td>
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
                            <td>${payment.test ? '<strong title="Testzahlung (Sandbox/Stripe-Test) - kein echtes Geld">TEST</strong> ' : ""}${esc(payment.reference)}</td>
                            <td><strong>${refundMoney(payment)}</strong><br><small>${payment.refund.type === "withdrawal" ? "Widerruf (voll)" : `${payment.refund.months} Restmonat(e) × ½`}</small></td>
                            <td>${this.refundTodo(payment, refundMoney(payment))}</td>
                            <td>${payment.refund.status === "processing" ? "läuft ..." : `${["failed", "retrying"].includes(payment.refund.status) && payment.provider !== "bank" ? `<button type="button" class="primary" data-refund-retry="${esc(payment.id)}">Erneut versuchen</button> ` : ""}<button type="button" class="${["failed", "retrying"].includes(payment.refund.status) ? "secondary" : "primary"}" data-refund-done="${esc(payment.id)}">${payment.refundAdmin?.iban ? "Überwiesen" : payment.refund.status === "failed" ? "Von Hand erstattet" : "Erstattet"}</button>`}</td>
                        </tr>`).join("")}
                </tbody></table>
                <p class="admin-hint">Je Erstattung: GiroCode scannen (oder Daten kopieren), in der Banking-App mit pushTAN freigeben, dann "Überwiesen" - das erstellt die Rechnungskorrektur und schickt sie dem Kunden und dir.</p>` : "<p>Keine offenen Erstattungen.</p>"}
                <h3>Widerrufe</h3>
                ${withdrawals.length ? `<table class="admin-table"><thead><tr><th>Eingang</th><th>Name / E-Mail</th><th>Vertrag</th><th>Zahlung</th><th>Frist</th><th></th></tr></thead><tbody>
                    ${withdrawals.map(item => `
                        <tr>
                            <td>${new Date(item.createdAt).toLocaleString("de-DE")}</td>
                            <td>${esc(item.name)}<br><small>${esc(item.email)}</small></td>
                            <td>${esc(item.contract)}</td>
                            <td>${(item.payments?.length ? item.payments : item.payment ? [item.payment] : []).map(payment => `${esc(payment.reference)}, ${money(payment)}, ${esc(payment.method)}, ${esc(payment.status)}${payment.refund ? `, Erstattung ${esc(payment.refund.status)}` : ""}`).join("<br>") || "nicht zugeordnet"}${item.payment && !item.emailMatches ? "<br><small>E-Mail weicht ab - prüfen</small>" : ""}</td>
                            <td>${item.inTime === null ? "-" : item.inTime ? "innerhalb 14 Tage" : "<strong>nach 14 Tagen</strong>"}</td>
                            <td>${item.done ? `erledigt ${item.doneAt ? new Date(item.doneAt).toLocaleDateString("de-DE") : ""}` : `<button type="button" class="primary" data-withdrawal-done="${esc(item.id)}">Erstattet / erledigt</button>`}</td>
                        </tr>`).join("")}
                </tbody></table>
                <p class="admin-hint">Erstattung innerhalb von 14 Tagen über dieselbe Zahlungsart (z.B. PayPal &rarr; Rückzahlung); der Anteil für die schon genutzte Zeit darf einbehalten werden. Laufzeit des Kontos bei Bedarf unter "Konten" anpassen.</p>` : "<p>Keine Widerrufe.</p>"}
                <h3>Letzte Zahlungen</h3>
                ${recent.length ? `<table class="admin-table"><thead><tr><th>Datum</th><th>Kunde</th><th>Kennung</th><th>Monate</th><th>Betrag</th><th>Art</th><th>Status</th></tr></thead><tbody>
                    ${recent.map(payment => row(payment, `${PaymentAdmin.statusHtml(payment, esc)}${payment.invoiceNumber ? ` - <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}" target="_blank" rel="noopener">${esc(payment.invoiceNumber)}</a>${payment.eInvoice ? ` · <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}&amp;format=xml" download="${esc(payment.invoiceNumber)}.xml">XML</a>` : ""}` : ""}${payment.withdrawn ? " - <strong>Widerruf</strong>" : ""}${payment.refund?.status === "waived" ? ` - gekündigt, Erstattung ${new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format((payment.refund.waivedCents ?? 0) / 100)} nicht möglich (Kunde ohne Kontoangaben)` : payment.refund && payment.refund.status !== "none" ? ` - Erstattung ${refundMoney(payment)} (${esc(PaymentAdmin.REFUND_STATE[payment.refund.status] ?? payment.refund.status)})${payment.refund.correctionNumber ? ` · <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}&amp;doc=correction" target="_blank" rel="noopener">${esc(payment.refund.correctionNumber)}</a> · <a href="${this.apiBase}/admin/invoice?id=${encodeURIComponent(payment.id)}&amp;doc=correction&amp;format=xml" download="${esc(payment.refund.correctionNumber)}.xml">XML</a>` : ""}` : ""}`)).join("")}
                </tbody></table>` : "<p>Noch keine.</p>"}
            </div>`;

        this.container.querySelectorAll("[data-payment-check]").forEach(button => {
            button.onclick = async () => {
                button.disabled = true;
                try {
                    const result = await this.request("/admin/check", { id: button.dataset.paymentCheck });
                    this.message = result.status === "paid" ? "Bezahlt - freigeschaltet, Rechnung verschickt."
                        : result.status === "cancelled" ? "Beim Anbieter nicht abgeschlossen - als abgebrochen markiert."
                        : `Noch nicht abgeschlossen${result.message ? `: ${result.message}` : ""}.`;
                } catch (error) {
                    this.message = error.message;
                }
                this.render();
            };
        });

        this.container.querySelectorAll("[data-payment-confirm]").forEach(button => {
            button.onclick = () => this.action("/admin/confirm", button.dataset.paymentConfirm, "Eingang bestätigt, Laufzeit freigeschaltet, Kunde per Mail informiert.");
        });
        this.container.querySelectorAll("[data-refund-qr]").forEach(button => {
            button.onclick = () => {
                const id = button.dataset.refundQr;
                if (this.openQr.has(id)) this.openQr.delete(id); else this.openQr.add(id);
                this.render();
            };
        });
        this.container.querySelectorAll("[data-copy]").forEach(button => {
            button.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(button.dataset.copy);
                    button.textContent = "Kopiert";
                } catch {
                    button.textContent = "Bitte markieren";
                }
                setTimeout(() => { button.textContent = "Kopieren"; }, 1500);
            };
        });
        this.container.querySelectorAll("[data-refund-done]").forEach(button => {
            button.onclick = () => this.action("/admin/refund-done", button.dataset.refundDone, "Erstattung erledigt - Rechnungskorrektur verschickt.");
        });
        this.container.querySelectorAll("[data-refund-retry]").forEach(button => {
            button.onclick = () => this.action("/admin/refund-retry", button.dataset.refundRetry, "Erstattung erneut ausgelöst - Ergebnis siehe Liste.");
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
