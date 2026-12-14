// payment/server/providers/PayPalProvider.js
import { PaymentError } from "../PaymentError.js";

/**
 * PayPal (REST, Orders v2) ohne Zusatzpakete und ohne PayPal-Skript im Browser:
 * Bestellung anlegen -> Nutzer wird zu PayPal weitergeleitet (mit PayPal-Konto oder als Gast mit Karte)
 * -> Rückkehr -> Server bucht ab (capture) und prüft Betrag, Währung und Zahlungs-Id.
 * Zusätzlich Webhook (falls der Nutzer nach der Zahlung den Tab schließt), geprüft über die PayPal-API.
 */
export class PayPalProvider {
    static TIMEOUT_MS = 20000;
    static URLS = { sandbox: "https://api-m.sandbox.paypal.com", live: "https://api-m.paypal.com" };

    /**
     * @param {{clientId: string, secret: string, mode?: "sandbox"|"live", webhookId?: string, baseUrl?: string}} config
     * @param {Function} [fetchImpl] fetch (für Tests austauschbar).
     */
    constructor(config, fetchImpl = fetch) {
        this.clientId = config.clientId;
        this.secret = config.secret;
        this.webhookId = config.webhookId || "";
        this.baseUrl = config.baseUrl || PayPalProvider.URLS[config.mode === "live" ? "live" : "sandbox"];
        // Zeitgrenze je Anfrage: hängt PayPal, bleibt der Käufer sonst auf der PayPal-Seite stehen
        this.fetch = (url, init = {}) => fetchImpl(url, { signal: AbortSignal.timeout(PayPalProvider.TIMEOUT_MS), ...init })
            .catch(error => {
                if (error?.name === "TimeoutError" || error?.name === "AbortError") throw new PaymentError(504, "PayPal antwortet nicht (Zeitüberschreitung).", { transient: true });
                throw new PaymentError(502, `PayPal ist nicht erreichbar (${error?.cause?.code ?? error?.message ?? "Netzwerkfehler"}).`, { transient: true });
            });
        this.token = null;
    }

    async accessToken() {
        if (this.token && this.token.expires > Date.now() + 60000) return this.token.value;
        const response = await this.fetch(`${this.baseUrl}/v1/oauth2/token`, {
            method: "POST",
            headers: {
                Authorization: `Basic ${Buffer.from(`${this.clientId}:${this.secret}`).toString("base64")}`,
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: "grant_type=client_credentials"
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.access_token) throw new PaymentError(502, "PayPal ist gerade nicht erreichbar (Anmeldung).", { transient: response.status >= 500 || response.status === 429 });
        this.token = { value: data.access_token, expires: Date.now() + (Number(data.expires_in) || 300) * 1000 };
        return this.token.value;
    }

    async api(path, { method = "GET", body = null, requestId = null } = {}) {
        const headers = { Authorization: `Bearer ${await this.accessToken()}`, "Content-Type": "application/json" };
        if (requestId) headers["PayPal-Request-Id"] = requestId;
        const response = await this.fetch(`${this.baseUrl}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
        const data = await response.json().catch(() => ({}));
        return { ok: response.ok, status: response.status, data };
    }

    /**
     * Bestellung anlegen.
     * @param {object} payment Zahlung (id, amountCents, currency, description, reference).
     * @param {{returnUrl: string, cancelUrl: string, brandName: string, guestCard?: boolean}} options
     * @returns {Promise<{orderId: string, redirectUrl: string}>}
     */
    async createOrder(payment, options) {
        const result = await this.api("/v2/checkout/orders", {
            method: "POST",
            requestId: `create-${payment.id}`,
            body: {
                intent: "CAPTURE",
                purchase_units: [{
                    reference_id: payment.id,
                    custom_id: payment.id,
                    invoice_id: payment.reference,
                    description: payment.description.slice(0, 127),
                    soft_descriptor: payment.reference.slice(0, 22),
                    amount: { currency_code: payment.currency, value: PayPalProvider.money(payment.amountCents) }
                }],
                payment_source: {
                    paypal: {
                        experience_context: {
                            brand_name: options.brandName.slice(0, 127),
                            locale: "de-DE",
                            landing_page: options.guestCard ? "GUEST_CHECKOUT" : "LOGIN",
                            shipping_preference: "NO_SHIPPING",
                            user_action: "PAY_NOW",
                            return_url: options.returnUrl,
                            cancel_url: options.cancelUrl
                        }
                    }
                }
            }
        });

        const link = (result.data.links ?? []).find(item => item.rel === "payer-action" || item.rel === "approve");
        if (!result.ok || !result.data.id || !link) throw new PaymentError(502, "PayPal-Zahlung konnte nicht angelegt werden.");
        return { orderId: result.data.id, redirectUrl: link.href };
    }

    /**
     * Abbuchen nach der Rückkehr; prüft Betrag, Währung und Zahlungs-Id.
     * @returns {Promise<{captureId: string}>}
     */
    async capture(orderId, payment) {
        let result = await this.api(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: "POST", requestId: `capture-${payment.id}`, body: {} });

        // Schon abgebucht (z.B. Webhook war schneller): Bestellung lesen
        if (!result.ok && result.data?.details?.some(detail => detail.issue === "ORDER_ALREADY_CAPTURED")) {
            result = await this.api(`/v2/checkout/orders/${encodeURIComponent(orderId)}`);
        }
        if (!result.ok) throw new PaymentError(402, "Die PayPal-Zahlung wurde nicht abgeschlossen.");

        const unit = result.data.purchase_units?.[0];
        const capture = unit?.payments?.captures?.[0];
        if (result.data.status !== "COMPLETED" || capture?.status !== "COMPLETED") {
            throw new PaymentError(402, capture?.status === "PENDING"
                ? "PayPal prüft die Zahlung noch. Die Freischaltung folgt automatisch, sobald PayPal sie bestätigt."
                : "Die PayPal-Zahlung wurde nicht abgeschlossen.");
        }
        PayPalProvider.checkAmount(capture.amount, payment);
        const customId = capture.custom_id ?? unit.custom_id ?? unit.reference_id;
        if (customId !== payment.id) throw new PaymentError(400, "Die PayPal-Zahlung gehört nicht zu dieser Bestellung.");
        return { captureId: capture.id };
    }

    /**
     * Stand einer Bestellung lesen (für Zahlungen, bei denen der Käufer nicht zurückkam).
     * @returns {Promise<string>} CREATED, PAYER_ACTION_REQUIRED, APPROVED, COMPLETED, VOIDED ...
     */
    async orderStatus(orderId) {
        const result = await this.api(`/v2/checkout/orders/${encodeURIComponent(orderId)}`);
        if (result.status === 404) return "NOT_FOUND";
        if (!result.ok) throw new PaymentError(502, "PayPal-Bestellung konnte nicht gelesen werden.");
        return String(result.data.status ?? "");
    }

    static checkAmount(amount, payment) {
        if (amount?.currency_code !== payment.currency || amount?.value !== PayPalProvider.money(payment.amountCents)) {
            throw new PaymentError(400, "Betrag der PayPal-Zahlung stimmt nicht.");
        }
    }

    static money(cents) {
        return (cents / 100).toFixed(2);
    }

    /**
     * Webhook prüfen (über die PayPal-API) und auswerten.
     * @returns {Promise<{type: "approved"|"completed"|null, paymentId?: string, orderId?: string, amount?: object}>}
     */
    /**
     * Betrag zurückzahlen (Erstattung auf das PayPal-Konto bzw. die Karte des Käufers).
     * @param {string} captureId Abbuchung.
     * @param {number} amountCents Betrag in Cent.
     * @param {string} currency z.B. EUR.
     * @param {string} requestId Eindeutig je Erstattung (doppelte Anfragen werden von PayPal erkannt).
     * @returns {Promise<{refundId: string, status: string}>} status: COMPLETED oder PENDING.
     */
    async refund(captureId, amountCents, currency, requestId, note = "") {
        const result = await this.api(`/v2/payments/captures/${encodeURIComponent(captureId)}/refund`, {
            method: "POST",
            requestId,
            body: {
                amount: { value: (amountCents / 100).toFixed(2), currency_code: currency },
                ...(note ? { note_to_payer: note.slice(0, 255) } : {})
            }
        });
        if (!result.ok || !result.data?.id) {
            throw new PaymentError(502, `PayPal hat die Erstattung abgelehnt (${result.data?.name ?? result.status}).`, { transient: result.status >= 500 || result.status === 429 });
        }
        return { refundId: result.data.id, status: result.data.status };
    }

    async parseWebhook(headers, rawBody) {
        if (!this.webhookId) throw new PaymentError(400, "PayPal-Webhook nicht eingerichtet (Webhook-ID im Adminbereich).");
        let event;
        try {
            event = JSON.parse(rawBody);
        } catch {
            throw new PaymentError(400, "Ungültige Nachricht.");
        }

        const check = await this.api("/v1/notifications/verify-webhook-signature", {
            method: "POST",
            body: {
                auth_algo: headers["paypal-auth-algo"],
                cert_url: headers["paypal-cert-url"],
                transmission_id: headers["paypal-transmission-id"],
                transmission_sig: headers["paypal-transmission-sig"],
                transmission_time: headers["paypal-transmission-time"],
                webhook_id: this.webhookId,
                webhook_event: event
            }
        });
        if (!check.ok || check.data.verification_status !== "SUCCESS") throw new PaymentError(400, "Unterschrift der PayPal-Nachricht ungültig.");

        const resource = event.resource ?? {};
        if (event.event_type === "CHECKOUT.ORDER.APPROVED") {
            const unit = resource.purchase_units?.[0] ?? {};
            return { type: "approved", orderId: resource.id, paymentId: unit.custom_id ?? unit.reference_id };
        }
        if (event.event_type === "PAYMENT.CAPTURE.COMPLETED") {
            return {
                type: "completed",
                paymentId: resource.custom_id,
                orderId: resource.supplementary_data?.related_ids?.order_id,
                amount: resource.amount,
                captureId: resource.id
            };
        }
        return { type: null };
    }
}
