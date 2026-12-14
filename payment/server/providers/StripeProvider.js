// payment/server/providers/StripeProvider.js
import crypto from "node:crypto";
import { PaymentError } from "../PaymentError.js";

/**
 * Stripe Checkout (Kreditkarte, je nach Einstellung im Stripe-Dashboard auch Apple Pay, Google Pay, SEPA ...)
 * ohne Zusatzpakete: Sitzung anlegen -> Nutzer zahlt auf der Seite von Stripe -> Rückkehr -> Server liest die
 * Sitzung und prüft "bezahlt", Betrag, Währung und Zahlungs-Id. Zusätzlich Webhook mit Signaturprüfung.
 */
export class StripeProvider {
    static TIMEOUT_MS = 20000;
    static API = "https://api.stripe.com";
    static WEBHOOK_TOLERANCE_SECONDS = 300;

    /**
     * @param {{secretKey: string, webhookSecret?: string, baseUrl?: string}} config
     * @param {Function} [fetchImpl] fetch (für Tests austauschbar).
     */
    constructor(config, fetchImpl = fetch) {
        this.secretKey = config.secretKey;
        this.webhookSecret = config.webhookSecret || "";
        this.baseUrl = config.baseUrl || StripeProvider.API;
        // Zeitgrenze je Anfrage: hängt Stripe, bleibt der Käufer sonst beim Zurückleiten stehen
        this.fetch = (url, init = {}) => fetchImpl(url, { signal: AbortSignal.timeout(StripeProvider.TIMEOUT_MS), ...init })
            .catch(error => {
                if (error?.name === "TimeoutError" || error?.name === "AbortError") throw new PaymentError(504, "Stripe antwortet nicht (Zeitüberschreitung).", { transient: true });
                throw new PaymentError(502, `Stripe ist nicht erreichbar (${error?.cause?.code ?? error?.message ?? "Netzwerkfehler"}).`, { transient: true });
            });
    }

    static form(values, prefix = "") {
        const parts = [];
        Object.entries(values).forEach(([key, value]) => {
            const name = prefix ? `${prefix}[${key}]` : key;
            if (value === undefined || value === null) return;
            if (typeof value === "object") parts.push(StripeProvider.form(value, name));
            else parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(value)}`);
        });
        return parts.filter(Boolean).join("&");
    }

    async api(path, { method = "GET", body = null, idempotencyKey = null } = {}) {
        const headers = { Authorization: `Bearer ${this.secretKey}` };
        if (body) headers["Content-Type"] = "application/x-www-form-urlencoded";
        if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
        const response = await this.fetch(`${this.baseUrl}${path}`, { method, headers, body: body ? StripeProvider.form(body) : undefined });
        const data = await response.json().catch(() => ({}));
        return { ok: response.ok, status: response.status, data };
    }

    /**
     * @param {object} payment Zahlung.
     * @param {{successUrl: string, cancelUrl: string, email?: string, productName: string}} options
     * @returns {Promise<{sessionId: string, redirectUrl: string}>}
     */
    async createSession(payment, options) {
        const result = await this.api("/v1/checkout/sessions", {
            method: "POST",
            idempotencyKey: `create-${payment.id}`,
            body: {
                mode: "payment",
                client_reference_id: payment.id,
                customer_email: options.email || undefined,
                success_url: options.successUrl,
                cancel_url: options.cancelUrl,
                locale: "de",
                line_items: { 0: { quantity: 1, price_data: { currency: payment.currency.toLowerCase(), unit_amount: payment.amountCents, product_data: { name: payment.description.slice(0, 250) } } } },
                metadata: { paymentId: payment.id, reference: payment.reference },
                payment_intent_data: { description: payment.description.slice(0, 250), metadata: { paymentId: payment.id, reference: payment.reference } }
            }
        });
        if (!result.ok || !result.data.id || !result.data.url) throw new PaymentError(502, "Kartenzahlung konnte nicht angelegt werden.");
        return { sessionId: result.data.id, redirectUrl: result.data.url };
    }

    /**
     * Stand einer Checkout-Sitzung (für Zahlungen, bei denen der Käufer nicht zurückkam).
     * @returns {Promise<{status: string, paymentStatus: string}>} status: open, complete, expired.
     */
    async sessionStatus(sessionId) {
        const result = await this.api(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
        if (result.status === 404) return { status: "expired", paymentStatus: "unpaid" };
        if (!result.ok) throw new PaymentError(502, "Kartenzahlung konnte nicht gelesen werden.");
        return { status: String(result.data.status ?? ""), paymentStatus: String(result.data.payment_status ?? "") };
    }

    /** Sitzung nach der Rückkehr lesen und prüfen. */
    async verifySession(sessionId, payment) {
        const result = await this.api(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
        if (!result.ok) throw new PaymentError(502, "Kartenzahlung konnte nicht geprüft werden.");
        StripeProvider.checkSession(result.data, payment);
        return { sessionId };
    }

    /**
     * Betrag zurückzahlen (auf die Karte). Die Zahlung wird über die Checkout-Sitzung gefunden.
     * @returns {Promise<{refundId: string, status: string}>} status: succeeded oder pending.
     */
    async refund(sessionId, amountCents, requestId) {
        const session = await this.api(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
        const intent = typeof session.data?.payment_intent === "string" ? session.data.payment_intent : session.data?.payment_intent?.id;
        if (!session.ok || !intent) throw new PaymentError(502, "Stripe-Zahlung für die Erstattung nicht gefunden.", { transient: session.status >= 500 || session.status === 429 });
        const result = await this.api("/v1/refunds", { method: "POST", body: { payment_intent: intent, amount: amountCents, reason: "requested_by_customer" }, idempotencyKey: requestId });
        if (!result.ok || !result.data?.id) throw new PaymentError(502, `Stripe hat die Erstattung abgelehnt (${result.data?.error?.code ?? result.status}).`, { transient: result.status >= 500 || result.status === 429 });
        return { refundId: result.data.id, status: result.data.status };
    }

    static checkSession(session, payment) {
        if (session.payment_status !== "paid") throw new PaymentError(402, "Die Kartenzahlung wurde nicht abgeschlossen.");
        if (session.client_reference_id !== payment.id && session.metadata?.paymentId !== payment.id) {
            throw new PaymentError(400, "Die Kartenzahlung gehört nicht zu dieser Bestellung.");
        }
        if (session.amount_total !== payment.amountCents || String(session.currency).toUpperCase() !== payment.currency) {
            throw new PaymentError(400, "Betrag der Kartenzahlung stimmt nicht.");
        }
    }

    /**
     * Webhook prüfen (Signatur Stripe-Signature) und auswerten.
     * @returns {{type: "completed"|null, paymentId?: string, session?: object}}
     */
    parseWebhook(headers, rawBody, now = Date.now()) {
        if (!this.webhookSecret) throw new PaymentError(400, "Stripe-Webhook nicht eingerichtet (Webhook-Signatur im Adminbereich).");
        const header = String(headers["stripe-signature"] ?? "");
        const parts = Object.fromEntries(header.split(",").map(part => part.split("=")).filter(pair => pair.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
        const signatures = header.split(",").filter(part => part.trim().startsWith("v1=")).map(part => part.trim().slice(3));
        const timestamp = Number(parts.t);
        if (!timestamp || !signatures.length) throw new PaymentError(400, "Unterschrift der Stripe-Nachricht fehlt.");
        if (Math.abs(now / 1000 - timestamp) > StripeProvider.WEBHOOK_TOLERANCE_SECONDS) throw new PaymentError(400, "Stripe-Nachricht zu alt.");

        const expected = crypto.createHmac("sha256", this.webhookSecret).update(`${timestamp}.${rawBody}`).digest("hex");
        const valid = signatures.some(signature => signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)));
        if (!valid) throw new PaymentError(400, "Unterschrift der Stripe-Nachricht ungültig.");

        const event = JSON.parse(rawBody);
        if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
            const session = event.data?.object ?? {};
            return { type: "completed", paymentId: session.client_reference_id ?? session.metadata?.paymentId, session };
        }
        return { type: null };
    }
}
