// payment/server/PaymentModule.js
import crypto from "node:crypto";
import { PaymentStore } from "./PaymentStore.js";
import { PaymentError } from "./PaymentError.js";
import { PayPalProvider } from "./providers/PayPalProvider.js";
import { StripeProvider } from "./providers/StripeProvider.js";
import { BankTransferProvider } from "./providers/BankTransferProvider.js";

/**
 * Bezahlbaustein (Blackbox): Laufzeit in Monaten kaufen, bezahlen per PayPal, Kreditkarte (Stripe; ohne Stripe
 * über die Gastzahlung von PayPal) oder Überweisung (Bestätigung durch den Admin). Kommt die Bestätigung des
 * Zahlungsanbieters (bzw. des Admins), ruft der Baustein onPaid des Programms auf - das Programm schaltet frei.
 *
 * Der Baustein kennt das Programm nicht: Wer zahlt (getCustomer), wer Admin ist (isAdmin) und was nach der
 * Zahlung passiert (onPaid, onEvent), gibt das Programm vor. Siehe payment/README.md.
 *
 * Routen (Präfix /api/payment):
 *   GET  /config                     Preise, Laufzeiten, verfügbare Zahlungsarten
 *   POST /start {months, method}     Zahlung anlegen; paypal/card -> redirectUrl, bank -> Bankverbindung
 *   GET  /mine                       eigene Zahlungen (Status)
 *   POST /cancel {id}                eigene offene Überweisung zurückziehen
 *   GET  /return/paypal|stripe ...   Rückkehr vom Anbieter (prüft, schaltet frei, leitet zurück ins Programm)
 *   POST /webhook/paypal|stripe      Benachrichtigungen der Anbieter (geprüft)
 *   GET  /admin/list, POST /admin/confirm {id}, POST /admin/reject {id}   nur Admin (Überweisungen)
 */
export class PaymentModule {
    static PREFIX = "/api/payment";
    static METHODS = ["paypal", "card", "bank"];

    /**
     * @param {object} options
     * @param {string} options.dataDir Ordner für payments.json.
     * @param {string} options.productName Name des Programms (steht im Betreff/Verwendungszweck).
     * @param {string} [options.referencePrefix] Kürzel vor der Kennung, z.B. "BM".
     * @param {number} [options.priceCentsPerMonth] Preis je Monat in Cent (Standard 200 = 2 €).
     * @param {string} [options.currency] Währung (Standard EUR).
     * @param {number} [options.minMonths] Mindestlaufzeit (Standard 1).
     * @param {number} [options.maxMonths] Höchstlaufzeit (Standard 24).
     * @param {object|null} [options.paypal] { clientId, secret, mode, webhookId }
     * @param {object|null} [options.stripe] { secretKey, webhookSecret }
     * @param {object|null} [options.bank] { holder, iban, bic, bankName }
     * @param {Function} options.getCustomer async (req) => { id, name, email } | null (nur angemeldete zahlen).
     * @param {Function} options.isAdmin (req) => boolean.
     * @param {Function} options.onPaid async ({ customerId, months, amountCents, currency, method, paymentId, reference }) - freischalten.
     * @param {Function} [options.onEvent] async (type, payment, details) - "bank-pending", "paid", "cancelled", "rejected".
     * @param {Function} [options.baseUrl] (req) => Adresse der App (z.B. https://bewerbung.example.de).
     * @param {string} [options.returnPath] Ziel nach der Rückkehr vom Anbieter (Standard "/").
     * @param {Function} [options.fetch] fetch (für Tests).
     * @param {Function} [options.now] Uhr (für Tests).
     */
    constructor(options) {
        this.options = options;
        this.productName = options.productName;
        this.referencePrefix = options.referencePrefix ?? options.productName.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase();
        this.priceCentsPerMonth = options.priceCentsPerMonth ?? 200;
        this.currency = (options.currency ?? "EUR").toUpperCase();
        this.minMonths = options.minMonths ?? 1;
        this.maxMonths = options.maxMonths ?? 24;
        this.returnPath = options.returnPath ?? "/";
        this.now = options.now ?? Date.now;
        this.store = new PaymentStore(options.dataDir);
        const fetchImpl = options.fetch ?? fetch;
        this.paypal = options.paypal?.clientId && options.paypal?.secret ? new PayPalProvider(options.paypal, fetchImpl) : null;
        this.stripe = options.stripe?.secretKey ? new StripeProvider(options.stripe, fetchImpl) : null;
        this.bank = options.bank?.iban && options.bank?.holder ? new BankTransferProvider(options.bank) : null;
    }

    /**
     * Einstellungen aus Umgebungsvariablen (PAYMENT_*, PAYPAL_*, STRIPE_*, BANK_*); siehe README.
     */
    static fromEnv(env, options) {
        const number = (value, fallback) => (Number.isFinite(Number(value)) && String(value).trim() !== "" ? Number(value) : fallback);
        return new PaymentModule({
            priceCentsPerMonth: number(env.PAYMENT_PRICE_CENTS_PER_MONTH, 200),
            currency: env.PAYMENT_CURRENCY || "EUR",
            minMonths: number(env.PAYMENT_MIN_MONTHS, 1),
            maxMonths: number(env.PAYMENT_MAX_MONTHS, 24),
            // *_API_BASE nur für Tests (nachgemachte Anbieter); im Betrieb leer lassen
            paypal: { clientId: env.PAYPAL_CLIENT_ID, secret: env.PAYPAL_CLIENT_SECRET, mode: env.PAYPAL_MODE || "sandbox", webhookId: env.PAYPAL_WEBHOOK_ID, baseUrl: env.PAYPAL_API_BASE },
            stripe: { secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET, baseUrl: env.STRIPE_API_BASE },
            bank: { holder: env.BANK_HOLDER, iban: env.BANK_IBAN, bic: env.BANK_BIC, bankName: env.BANK_NAME },
            ...options
        });
    }

    /** Verfügbare Zahlungsarten. Karte: Stripe, sonst Gastzahlung über PayPal. */
    methods() {
        return {
            paypal: Boolean(this.paypal),
            card: Boolean(this.stripe || this.paypal),
            cardVia: this.stripe ? "stripe" : this.paypal ? "paypal" : null,
            bank: Boolean(this.bank)
        };
    }

    amountFor(months) {
        return months * this.priceCentsPerMonth;
    }

    // ---------- HTTP ----------

    /**
     * @returns {Promise<boolean>} true, wenn die Route zum Baustein gehört (Antwort ist geschrieben).
     */
    async handle(req, res, pathname) {
        if (!pathname.startsWith(`${PaymentModule.PREFIX}/`)) return false;
        const route = `${req.method} ${pathname.slice(PaymentModule.PREFIX.length)}`;
        const url = new URL(req.url, "http://localhost");

        try {
            switch (route) {
                case "GET /config": return this.json(res, 200, this.config());
                case "POST /start": return this.json(res, 200, await this.start(req, await this.readJson(req)));
                case "GET /mine": return this.json(res, 200, await this.mine(req));
                case "POST /cancel": return this.json(res, 200, await this.cancel(req, await this.readJson(req)));
                case "GET /return/paypal": return this.redirect(res, await this.returnPayPal(url, req));
                case "GET /return/stripe": return this.redirect(res, await this.returnStripe(url, req));
                case "GET /return/cancel": return this.redirect(res, await this.returnCancel(url, req));
                case "POST /webhook/paypal": return this.json(res, 200, await this.webhookPayPal(req));
                case "POST /webhook/stripe": return this.json(res, 200, await this.webhookStripe(req));
                case "GET /admin/list": return this.json(res, 200, await this.adminList(req));
                case "POST /admin/confirm": return this.json(res, 200, await this.adminConfirm(req, await this.readJson(req)));
                case "POST /admin/reject": return this.json(res, 200, await this.adminReject(req, await this.readJson(req)));
                default: return this.json(res, 404, { error: "Unbekannte Anfrage." });
            }
        } catch (error) {
            const known = error instanceof PaymentError;
            if (!known) console.error("[Zahlung]", error);
            if (route.startsWith("GET /return/")) return this.redirect(res, this.returnUrl("fehler", req));
            return this.json(res, known ? error.status : 500, { error: known ? error.message : "Fehler bei der Zahlung." });
        }
    }

    json(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(body));
        return true;
    }

    redirect(res, location) {
        res.writeHead(303, { Location: location, "Cache-Control": "no-store" });
        res.end();
        return true;
    }

    async readRaw(req, maxBytes = 256 * 1024) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > maxBytes) throw new PaymentError(413, "Anfrage zu groß.");
            chunks.push(chunk);
        }
        return Buffer.concat(chunks).toString("utf-8");
    }

    async readJson(req) {
        const site = req.headers["sec-fetch-site"];
        if (site && site !== "same-origin" && site !== "none") throw new PaymentError(403, "Anfrage nicht erlaubt.");
        if (!String(req.headers["content-type"] ?? "").includes("application/json")) throw new PaymentError(415, "JSON erwartet.");
        try {
            const value = JSON.parse((await this.readRaw(req, 16 * 1024)) || "{}");
            return value && typeof value === "object" ? value : {};
        } catch (error) {
            if (error instanceof PaymentError) throw error;
            throw new PaymentError(400, "Ungültige Anfrage.");
        }
    }

    baseUrl(req) {
        return (this.options.baseUrl?.(req) ?? "").replace(/\/$/, "");
    }

    /**
     * Zurück ins Programm: Ergebnis als ?zahlung=ok|offen|abgebrochen|fehler vor dem # (Hash-Routen bleiben).
     */
    returnUrl(result, req) {
        const [path, hash] = this.returnPath.split("#");
        const separator = path.includes("?") ? "&" : "?";
        return `${this.baseUrl(req)}${path || "/"}${separator}zahlung=${result}${hash !== undefined ? `#${hash}` : ""}`;
    }

    // ---------- Nutzer ----------

    config() {
        return {
            productName: this.productName,
            currency: this.currency,
            priceCentsPerMonth: this.priceCentsPerMonth,
            minMonths: this.minMonths,
            maxMonths: this.maxMonths,
            methods: this.methods()
        };
    }

    async customer(req) {
        const customer = await this.options.getCustomer(req);
        if (!customer?.id) throw new PaymentError(401, "Bitte zuerst anmelden.");
        return customer;
    }

    createReference() {
        const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        const code = [...crypto.randomBytes(6)].map(byte => alphabet[byte % alphabet.length]).join("");
        return `${this.referencePrefix}-${code}`;
    }

    /**
     * Zahlung anlegen.
     * @returns {Promise<{id: string, redirectUrl?: string, bank?: object, payment: object}>}
     */
    async start(req, body) {
        const customer = await this.customer(req);
        const months = Number(body.months);
        const method = String(body.method ?? "");
        if (!Number.isInteger(months) || months < this.minMonths || months > this.maxMonths) {
            throw new PaymentError(400, `Bitte zwischen ${this.minMonths} und ${this.maxMonths} Monaten wählen.`);
        }
        if (!PaymentModule.METHODS.includes(method) || !this.methods()[method]) throw new PaymentError(400, "Diese Zahlungsart ist nicht verfügbar.");

        const base = this.baseUrl(req);
        const reference = this.createReference();
        const name = String(customer.name || customer.email || customer.id).slice(0, 60);
        const label = months === 1 ? "1 Monat" : `${months} Monate`;
        const payment = {
            id: crypto.randomBytes(16).toString("hex"),
            reference,
            customerId: customer.id,
            customerName: name,
            customerEmail: customer.email ?? null,
            months,
            amountCents: this.amountFor(months),
            currency: this.currency,
            method,
            provider: method === "bank" ? "bank" : method === "card" && this.stripe ? "stripe" : "paypal",
            // Betreff / Verwendungszweck: Programm, Benutzer, Kennung
            purpose: `${this.productName} ${name} ${reference}`.slice(0, 140),
            description: `${this.productName} - ${label} - ${name} - ${reference}`,
            status: "created",
            createdAt: new Date(this.now()).toISOString(),
            paidAt: null,
            providerRef: null
        };

        if (payment.provider === "bank") {
            payment.status = "pending";
            await this.save(payment);
            const bank = this.bank.instructions(payment);
            await this.event("bank-pending", payment, { bank });
            return { id: payment.id, bank, payment: this.publicPayment(payment) };
        }

        await this.save(payment);
        if (payment.provider === "stripe") {
            const session = await this.stripe.createSession(payment, {
                successUrl: `${base}${PaymentModule.PREFIX}/return/stripe?pid=${payment.id}&session_id={CHECKOUT_SESSION_ID}`,
                cancelUrl: `${base}${PaymentModule.PREFIX}/return/cancel?pid=${payment.id}`,
                email: customer.email,
                productName: this.productName
            });
            await this.patch(payment.id, { providerRef: session.sessionId, status: "redirected" });
            return { id: payment.id, redirectUrl: session.redirectUrl };
        }

        const order = await this.paypal.createOrder(payment, {
            returnUrl: `${base}${PaymentModule.PREFIX}/return/paypal?pid=${payment.id}`,
            cancelUrl: `${base}${PaymentModule.PREFIX}/return/cancel?pid=${payment.id}`,
            brandName: this.productName,
            guestCard: method === "card"
        });
        await this.patch(payment.id, { providerRef: order.orderId, status: "redirected" });
        return { id: payment.id, redirectUrl: order.redirectUrl };
    }

    publicPayment(payment) {
        const result = {
            id: payment.id,
            reference: payment.reference,
            months: payment.months,
            amountCents: payment.amountCents,
            currency: payment.currency,
            method: payment.method,
            status: payment.status,
            createdAt: payment.createdAt,
            paidAt: payment.paidAt,
            purpose: payment.purpose,
            message: payment.message ?? null
        };
        if (payment.provider === "bank" && payment.status === "pending" && this.bank) result.bank = this.bank.instructions(payment);
        return result;
    }

    async mine(req) {
        const customer = await this.customer(req);
        const payments = await this.store.list(payment => payment.customerId === customer.id && payment.status !== "created");
        return { payments: payments.slice(0, 20).map(payment => this.publicPayment(payment)) };
    }

    async cancel(req, body) {
        const customer = await this.customer(req);
        const payment = await this.store.get(String(body.id ?? ""));
        if (!payment || payment.customerId !== customer.id) throw new PaymentError(404, "Zahlung nicht gefunden.");
        if (payment.status !== "pending") throw new PaymentError(400, "Nur offene Überweisungen können zurückgezogen werden.");
        await this.patch(payment.id, { status: "cancelled" });
        await this.event("cancelled", { ...payment, status: "cancelled" });
        return { ok: true };
    }

    // ---------- Rückkehr vom Anbieter ----------

    async returnPayPal(url, req) {
        const payment = await this.store.get(String(url.searchParams.get("pid") ?? ""));
        if (!payment || payment.provider !== "paypal") return this.returnUrl("fehler", req);
        if (payment.status === "paid") return this.returnUrl("ok", req);

        const orderId = url.searchParams.get("token") || payment.providerRef;
        if (orderId !== payment.providerRef) return this.returnUrl("fehler", req);
        try {
            const result = await this.paypal.capture(orderId, payment);
            await this.activate(payment.id, { captureId: result.captureId });
            return this.returnUrl("ok", req);
        } catch (error) {
            await this.patch(payment.id, { message: error.message });
            return this.returnUrl(error.status === 402 && /prüft/.test(error.message) ? "offen" : "fehler", req);
        }
    }

    async returnStripe(url, req) {
        const payment = await this.store.get(String(url.searchParams.get("pid") ?? ""));
        if (!payment || payment.provider !== "stripe") return this.returnUrl("fehler", req);
        if (payment.status === "paid") return this.returnUrl("ok", req);

        const sessionId = url.searchParams.get("session_id") || payment.providerRef;
        if (sessionId !== payment.providerRef) return this.returnUrl("fehler", req);
        try {
            await this.stripe.verifySession(sessionId, payment);
            await this.activate(payment.id, { sessionId });
            return this.returnUrl("ok", req);
        } catch (error) {
            await this.patch(payment.id, { message: error.message });
            return this.returnUrl("fehler", req);
        }
    }

    async returnCancel(url, req) {
        const payment = await this.store.get(String(url.searchParams.get("pid") ?? ""));
        if (payment && payment.status !== "paid") {
            await this.patch(payment.id, { status: "cancelled", message: "Beim Zahlungsanbieter abgebrochen." });
        }
        return this.returnUrl("abgebrochen", req);
    }

    // ---------- Webhooks ----------

    async webhookPayPal(req) {
        if (!this.paypal) throw new PaymentError(404, "PayPal nicht eingerichtet.");
        const event = await this.paypal.parseWebhook(req.headers, await this.readRaw(req));
        const payment = event.paymentId ? await this.store.get(event.paymentId) : null;
        if (!payment || payment.provider !== "paypal" || payment.status === "paid") return { ok: true };

        if (event.type === "approved") {
            const result = await this.paypal.capture(event.orderId, payment);
            await this.activate(payment.id, { captureId: result.captureId });
        } else if (event.type === "completed") {
            PayPalProvider.checkAmount(event.amount, payment);
            await this.activate(payment.id, { captureId: event.captureId });
        }
        return { ok: true };
    }

    async webhookStripe(req) {
        if (!this.stripe) throw new PaymentError(404, "Stripe nicht eingerichtet.");
        const event = this.stripe.parseWebhook(req.headers, await this.readRaw(req), this.now());
        if (event.type !== "completed") return { ok: true };
        const payment = event.paymentId ? await this.store.get(event.paymentId) : null;
        if (!payment || payment.provider !== "stripe" || payment.status === "paid") return { ok: true };
        StripeProvider.checkSession(event.session, payment);
        await this.activate(payment.id, { sessionId: event.session.id });
        return { ok: true };
    }

    // ---------- Admin (Überweisungen) ----------

    requireAdmin(req) {
        if (!this.options.isAdmin(req)) throw new PaymentError(404, "Unbekannte Anfrage.");
    }

    async adminList(req) {
        this.requireAdmin(req);
        const payments = await this.store.list(payment => payment.status !== "created");
        return {
            payments: payments.slice(0, 200).map(payment => ({
                ...this.publicPayment(payment),
                customerName: payment.customerName,
                customerEmail: payment.customerEmail,
                provider: payment.provider
            }))
        };
    }

    async adminConfirm(req, body) {
        this.requireAdmin(req);
        const payment = await this.store.get(String(body.id ?? ""));
        if (!payment || payment.provider !== "bank") throw new PaymentError(404, "Überweisung nicht gefunden.");
        if (payment.status === "paid") return { ok: true, already: true };
        if (payment.status !== "pending" && payment.status !== "cancelled") throw new PaymentError(400, "Diese Zahlung kann nicht bestätigt werden.");
        await this.activate(payment.id, { confirmedBy: "admin" });
        return { ok: true };
    }

    async adminReject(req, body) {
        this.requireAdmin(req);
        const payment = await this.store.get(String(body.id ?? ""));
        if (!payment || payment.provider !== "bank" || payment.status !== "pending") throw new PaymentError(404, "Offene Überweisung nicht gefunden.");
        await this.patch(payment.id, { status: "rejected" });
        await this.event("rejected", { ...payment, status: "rejected" });
        return { ok: true };
    }

    // ---------- Speichern, Freischalten ----------

    async save(payment) {
        await this.store.update(data => { data[payment.id] = payment; });
    }

    async patch(id, values) {
        await this.store.update(data => { if (data[id]) Object.assign(data[id], values); });
    }

    /**
     * Zahlung als bezahlt markieren und freischalten - genau einmal, auch wenn Rückkehr und Webhook
     * gleichzeitig kommen.
     */
    async activate(id, details = {}) {
        const payment = await this.store.update(data => {
            const item = data[id];
            if (!item || item.status === "paid") return null;
            item.status = "paid";
            item.paidAt = new Date(this.now()).toISOString();
            item.message = null;
            item.details = details;
            return { ...item };
        });
        if (!payment) return false;

        await this.options.onPaid({
            customerId: payment.customerId,
            months: payment.months,
            amountCents: payment.amountCents,
            currency: payment.currency,
            method: payment.method,
            paymentId: payment.id,
            reference: payment.reference
        });
        await this.event("paid", payment);
        return true;
    }

    async event(type, payment, details = {}) {
        try {
            await this.options.onEvent?.(type, payment, details);
        } catch (error) {
            console.error("[Zahlung] onEvent:", error);
        }
    }
}
