// payment/server/PaymentModule.js
import crypto from "node:crypto";
import { PaymentStore } from "./PaymentStore.js";
import { PaymentError } from "./PaymentError.js";
import { PayPalProvider } from "./providers/PayPalProvider.js";
import { StripeProvider } from "./providers/StripeProvider.js";
import { BankTransferProvider } from "./providers/BankTransferProvider.js";
import { InvoiceService } from "./InvoiceService.js";
import { Cancellation } from "./Cancellation.js";

/**
 * Bezahlbaustein (Blackbox): Laufzeit in Monaten kaufen, bezahlen per PayPal, Kreditkarte (Stripe; ohne Stripe
 * über die Gastzahlung von PayPal) oder Überweisung (Bestätigung durch den Admin). Kommt die Bestätigung des
 * Zahlungsanbieters (bzw. des Admins), ruft der Baustein onPaid des Programms auf - das Programm schaltet frei.
 *
 * Der Baustein kennt das Programm nicht: Wer zahlt (getCustomer), wer Admin ist (isAdmin) und was nach der
 * Zahlung passiert (onPaid, onEvent), gibt das Programm vor. Siehe payment/README.md.
 *
 * Bestellen (§ 312j BGB): Der Kunde bestätigt AGB/Widerrufsbelehrung und - gesondert - den Beginn vor Ablauf der
 * Widerrufsfrist; erst dann wird die Zahlung angelegt ("Zahlungspflichtig bestellen" im Widget).
 * Widerruf (§ 356a BGB): Widerrufsfunktion ohne Anmeldung (POST /withdraw), Eingangsbestätigung über onEvent.
 *
 * Routen (Präfix /api/payment):
 *   GET  /config                     Preise, Laufzeiten, Zahlungsarten, Steuersatz, Links zu AGB/Widerruf
 *   POST /start {months, method, acceptTerms, earlyStart, billing?}   Zahlung anlegen; paypal/card -> redirectUrl, bank -> Bankverbindung
 *   GET  /mine                       eigene Zahlungen (Status), zuletzt verwendete Rechnungsadresse, letzte Bestellung (Verlängern)
 *   POST /cancel {id}                eigene offene Überweisung zurückziehen
 *   GET  /contract-preview           Kündigung: Ende der Nutzung und Erstattung (siehe Cancellation.js)
 *   POST /contract-cancel {confirm, deleteData, iban?, holder?}   kündigen, erstatten (PayPal/Stripe automatisch,
 *                                    Überweisung durch den Admin), Rechnungskorrektur; onCancel informiert das Programm
 *   POST /withdraw {name, contract, email}   Widerruf erklären (ohne Anmeldung, begrenzt je IP)
 *   GET  /return/paypal|stripe ...   Rückkehr vom Anbieter (prüft, schaltet frei, leitet zurück ins Programm)
 *   POST /admin/check {id}           Admin: Stand einer Zahlung beim Anbieter abfragen (Käufer nicht zurückgekommen)
 *
 * Kommt der Käufer nach PayPal/Karte nicht zurück (Fenster geschlossen, Zertifikatsfehler, Netz weg), bleibt
 * die Zahlung "redirected". reconcile() fragt dann beim Anbieter nach und schaltet frei bzw. bricht ab:
 * beim Öffnen des Kontos (mine), beim stündlichen Aufräumen (reconcileOpen) und per Admin-Knopf.
 *   POST /webhook/paypal|stripe      Benachrichtigungen der Anbieter (geprüft)
 *   GET  /invoice?id=...&format=pdf|xml   Rechnung (PDF) bzw. E-Rechnung (XML) einer eigenen bezahlten Zahlung
 *   GET  /admin/list, POST /admin/confirm {id}, POST /admin/reject {id}   nur Admin (Überweisungen)
 *   GET  /admin/invoice?id=...&format=pdf|xml   Rechnung, nur Admin
 *   GET  /admin/withdrawals, POST /admin/withdrawal-done {id}   Widerrufe, nur Admin
 *   POST /admin/refund-done {id}     Erstattung (Überweisung oder fehlgeschlagene) von Hand erledigt, nur Admin
 *   POST /admin/refund-retry {id}    fehlgeschlagene Erstattung bei PayPal/Stripe erneut auslösen, nur Admin
 */
export class PaymentModule {
    static PREFIX = "/api/payment";
    static METHODS = ["paypal", "card", "bank"];
    // Über diesem Betrag (brutto, Cent) ist keine Kleinbetragsrechnung mehr möglich - Anschrift Pflicht (§ 33 UStDV)
    static ADDRESS_REQUIRED_ABOVE_CENTS = 25000;
    static WITHDRAWAL_DAYS = 14;
    static BILLING_FIELDS = { name: 80, company: 80, street: 80, zip: 10, city: 60, country: 2, vatId: 20 };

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
     * @param {Function} [options.onEvent] async (type, payment, details) - "bank-pending", "paid" (details.invoice), "cancelled", "rejected",
     *   "withdrawal" (payment = zugehörige Zahlung oder null, details.withdrawal: Widerruf - Eingangsbestätigung schicken!).
     * @param {object} [options.invoice] Rechnungen: { invoiceDir, seller: () => ({ name, street, city, email, phone, taxId, vatId }), vatRate: () => Prozent, bank: () => ({ holder, iban }) }.
     * @param {{terms?: string, withdrawal?: string, withdraw?: string}} [options.links] Links für AGB, Widerrufsbelehrung, Widerrufsfunktion.
     * @param {Function} [options.onCancel] async ({customerId, accessUntil, deleteData, withdrawal, refunds, withdrawalRecord}) - Kündigung:
     *   bezahlte Zeit auf accessUntil kürzen, ggf. Daten löschen. Mit onCancel gibt es beim Kündigen KEINE einzelnen
     *   Ereignisse "refund"/"withdrawal": refunds ([{payment, refund, correction}]) und withdrawalRecord kommen hier
     *   zusammen, damit das Programm dem Kunden eine einzige Mail schicken kann. Spätere Erstattungen (Admin
     *   "Überwiesen"/"Erneut versuchen") melden sich weiter einzeln als "refund".
     * @param {Function} [options.clientIp] (req) => IP (Begrenzung der Widerrufe; Standard: Socket-Adresse).
     *   onPaid darf { periodStart, periodEnd } zurückgeben (Leistungszeitraum auf der Rechnung).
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
        // Guthaben aufladen (optional): erlaubte Beträge in Cent und Bezeichnung (z.B. "KI-Guthaben für Anschreiben")
        this.creditPackages = (options.creditPackages ?? []).map(Number).filter(cents => Number.isInteger(cents) && cents > 0);
        this.creditLabel = options.creditLabel ?? "Guthaben";
        // Optional: Preis einer Einheit (z.B. ein Anschreiben) - der Bezahlblock zeigt die Anzahl je Betrag
        this.creditUnit = options.creditUnit?.cents > 0 ? { cents: Math.round(options.creditUnit.cents), label: String(options.creditUnit.label ?? "") } : null;
        this.returnPath = options.returnPath ?? "/";
        this.now = options.now ?? Date.now;
        this.store = PaymentStore.forDir(options.dataDir);
        const fetchImpl = options.fetch ?? fetch;
        const paypal = config => (config?.clientId && config?.secret ? new PayPalProvider(config, fetchImpl) : null);
        const stripe = config => (config?.secretKey ? new StripeProvider(config, fetchImpl) : null);
        this.paypal = paypal(options.paypal);
        this.paypalMode = options.paypal?.mode === "live" ? "live" : "sandbox";
        this.stripe = stripe(options.stripe);
        this.stripeMode = options.stripe?.mode === "live" ? "live" : "test";
        // Zugänge des jeweils anderen Modus: für Zahlungen, die vor dem Umschalten begonnen wurden
        this.paypalModes = Object.fromEntries(Object.entries(options.paypalModes ?? {}).map(([mode, config]) => [mode, mode === this.paypalMode ? this.paypal : paypal(config)]));
        this.stripeModes = Object.fromEntries(Object.entries(options.stripeModes ?? {}).map(([mode, config]) => [mode, mode === this.stripeMode ? this.stripe : stripe(config)]));
        this.bank = options.bank?.iban && options.bank?.holder ? new BankTransferProvider(options.bank) : null;
        this.invoices = options.invoice?.invoiceDir ? new InvoiceService({ ...options.invoice, now: this.now }) : null;
        this.withdrawals = PaymentStore.forDir(options.dataDir, "withdrawals.json");
        // Kündigungen, deren Sammelmail noch aussteht (wartet, bis alle Erstattungen erledigt bzw. ausgereizt sind)
        this.cancellations = PaymentStore.forDir(options.dataDir, "cancellations.json");
        this.refundRetryMs = options.refundRetryMs ?? PaymentModule.REFUND_RETRY_MS;
        this.retryTimers = new Map();
        this.links = { terms: "#/agb", withdrawal: "#/widerruf", withdraw: "#/widerrufen", ...(options.links ?? {}) };
        this.withdrawHits = new Map();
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
            // Je Anbieter zwei Sätze Zugangsdaten (Test/Live), der Modus wählt den gültigen. Ältere einzelne Einträge
            // (PAYPAL_CLIENT_ID ..., STRIPE_SECRET_KEY ...) gelten für den eingestellten Modus weiter.
            ...PaymentModule.providerConfig(env),
            bank: { holder: env.BANK_HOLDER, iban: env.BANK_IBAN, bic: env.BANK_BIC, bankName: env.BANK_NAME },
            ...options,
            // Angaben für die Rechnung werden bei jeder Rechnung frisch gelesen (Einstellungen änderbar)
            invoice: options.invoiceDir ? {
                invoiceDir: options.invoiceDir,
                seller: () => ({ name: env.LEGAL_NAME, street: env.LEGAL_STREET, city: env.LEGAL_CITY, email: env.LEGAL_EMAIL, phone: env.LEGAL_PHONE, taxId: env.LEGAL_TAX_ID, vatId: env.LEGAL_VAT_ID }),
                vatRate: () => (String(env.INVOICE_VAT_RATE ?? "").trim() === "" ? 19 : Number(env.INVOICE_VAT_RATE)),
                bank: () => ({ holder: env.BANK_HOLDER, iban: env.BANK_IBAN })
            } : options.invoice
        });
    }

    /**
     * PayPal-/Stripe-Zugangsdaten je Modus aus den Einstellungen.
     * @returns {{paypal: object, paypalModes: object, stripe: object, stripeModes: object}}
     */
    static providerConfig(env) {
        const paypalMode = env.PAYPAL_MODE === "live" ? "live" : "sandbox";
        const paypal = mode => {
            const prefix = `PAYPAL_${mode.toUpperCase()}_`;
            const legacy = mode === paypalMode;
            return {
                mode,
                clientId: env[`${prefix}CLIENT_ID`] || (legacy ? env.PAYPAL_CLIENT_ID : ""),
                secret: env[`${prefix}CLIENT_SECRET`] || (legacy ? env.PAYPAL_CLIENT_SECRET : ""),
                webhookId: env[`${prefix}WEBHOOK_ID`] || (legacy ? env.PAYPAL_WEBHOOK_ID : ""),
                baseUrl: env.PAYPAL_API_BASE
            };
        };
        const legacyStripeMode = /^(sk|rk)_live_/.test(String(env.STRIPE_SECRET_KEY ?? "")) ? "live" : "test";
        const stripeMode = env.STRIPE_MODE === "live" || env.STRIPE_MODE === "test" ? env.STRIPE_MODE : legacyStripeMode;
        const stripe = mode => {
            const prefix = `STRIPE_${mode.toUpperCase()}_`;
            const legacy = mode === legacyStripeMode;
            return {
                mode,
                secretKey: env[`${prefix}SECRET_KEY`] || (legacy ? env.STRIPE_SECRET_KEY : ""),
                webhookSecret: env[`${prefix}WEBHOOK_SECRET`] || (legacy ? env.STRIPE_WEBHOOK_SECRET : ""),
                baseUrl: env.STRIPE_API_BASE
            };
        };
        return {
            paypal: paypal(paypalMode),
            paypalModes: { sandbox: paypal("sandbox"), live: paypal("live") },
            stripe: stripe(stripeMode),
            stripeModes: { test: stripe("test"), live: stripe("live") }
        };
    }

    /** Ist der Modus ein Test (Spielgeld)? */
    static isTestMode(mode) {
        return mode === "sandbox" || mode === "test";
    }

    /** PayPal-Zugang, mit dem die Zahlung angelegt wurde (auch nach dem Umschalten des Modus). */
    paypalFor(payment) {
        const mode = payment?.providerMode;
        const provider = !mode || mode === this.paypalMode ? this.paypal : this.paypalModes[mode];
        if (!provider) throw new PaymentError(502, `PayPal (${mode === "live" ? "Live" : "Sandbox"}) ist nicht eingerichtet.`);
        return provider;
    }

    /** Stripe-Zugang, mit dem die Zahlung angelegt wurde. */
    stripeFor(payment) {
        const mode = payment?.providerMode;
        const provider = !mode || mode === this.stripeMode ? this.stripe : this.stripeModes[mode];
        if (!provider) throw new PaymentError(502, `Stripe (${mode === "live" ? "Live" : "Test"}) ist nicht eingerichtet.`);
        return provider;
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
                case "GET /mine": return this.json(res, 200, await this.mine(req, url.searchParams.get("product")));
                case "POST /cancel": return this.json(res, 200, await this.cancel(req, await this.readJson(req)));
                case "GET /contract-preview": return this.json(res, 200, await this.contractPreview(req));
                case "POST /contract-cancel": return this.json(res, 200, await this.contractCancel(req, await this.readJson(req)));
                case "POST /admin/refund-done": return this.json(res, 200, await this.adminRefundDone(req, await this.readJson(req)));
                case "POST /admin/refund-retry": return this.json(res, 200, await this.adminRefundRetry(req, await this.readJson(req)));
                case "GET /invoice": return this.sendInvoice(res, await this.customerInvoice(req, url.searchParams.get("id")), url.searchParams.get("format"), url.searchParams.get("doc"));
                case "GET /admin/invoice": return this.sendInvoice(res, await this.adminInvoice(req, url.searchParams.get("id")), url.searchParams.get("format"), url.searchParams.get("doc"));
                case "POST /withdraw": return this.json(res, 200, await this.withdraw(req, await this.readJson(req)));
                case "GET /admin/withdrawals": return this.json(res, 200, await this.adminWithdrawals(req));
                case "POST /admin/withdrawal-done": return this.json(res, 200, await this.adminWithdrawalDone(req, await this.readJson(req)));
                case "GET /return/paypal": return this.redirect(res, await this.returnPayPal(url, req));
                case "GET /return/stripe": return this.redirect(res, await this.returnStripe(url, req));
                case "GET /return/cancel": return this.redirect(res, await this.returnCancel(url, req));
                case "POST /webhook/paypal": return this.json(res, 200, await this.webhookPayPal(req));
                case "POST /webhook/stripe": return this.json(res, 200, await this.webhookStripe(req));
                case "GET /admin/list": return this.json(res, 200, await this.adminList(req));
                case "POST /admin/confirm": return this.json(res, 200, await this.adminConfirm(req, await this.readJson(req)));
                case "POST /admin/reject": return this.json(res, 200, await this.adminReject(req, await this.readJson(req)));
                case "POST /admin/check": return this.json(res, 200, await this.adminCheck(req, await this.readJson(req)));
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
    returnUrl(result, req, payment = null) {
        const [path, hash] = this.returnPath.split("#");
        const separator = path.includes("?") ? "&" : "?";
        // Guthaben: eigener Zusatz, damit der richtige Bezahlblock die Rückmeldung zeigt
        const product = payment?.product === "credit" ? "&produkt=guthaben" : "";
        return `${this.baseUrl(req)}${path || "/"}${separator}zahlung=${result}${product}${hash !== undefined ? `#${hash}` : ""}`;
    }

    // ---------- Nutzer ----------

    vatRate() {
        if (!this.invoices) return null;
        const rate = Number(this.invoices.vatRate());
        return Number.isFinite(rate) ? rate : null;
    }

    config() {
        return {
            productName: this.productName,
            currency: this.currency,
            priceCentsPerMonth: this.priceCentsPerMonth,
            minMonths: this.minMonths,
            maxMonths: this.maxMonths,
            methods: this.methods(),
            vatRate: this.vatRate(),
            addressRequiredAboveCents: PaymentModule.ADDRESS_REQUIRED_ABOVE_CENTS,
            withdrawalDays: PaymentModule.WITHDRAWAL_DAYS,
            links: this.links,
            credit: this.creditPackages.length ? { packages: this.creditPackages, label: this.creditLabel, unit: this.creditUnit } : null,
            // Testbetrieb: Hinweis für Kunden (Zahlungen mit Spielgeld)
            testMode: {
                paypal: Boolean(this.paypal) && PaymentModule.isTestMode(this.paypalMode),
                card: this.stripe ? PaymentModule.isTestMode(this.stripeMode) : Boolean(this.paypal) && PaymentModule.isTestMode(this.paypalMode)
            }
        };
    }

    /**
     * Rechnungsadresse prüfen und kürzen. Leere Angaben -> null.
     * @returns {object|null}
     */
    static normalizeBilling(input) {
        if (!input || typeof input !== "object") return null;
        const billing = {};
        for (const [key, max] of Object.entries(PaymentModule.BILLING_FIELDS)) {
            const value = String(input[key] ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
            if (value.length > max) throw new PaymentError(400, "Eine Angabe der Rechnungsadresse ist zu lang.");
            if (value) billing[key] = value;
        }
        if (billing.country) {
            billing.country = billing.country.toUpperCase();
            if (!/^[A-Z]{2}$/.test(billing.country)) throw new PaymentError(400, "Land bitte als Kürzel angeben, z.B. DE.");
        }
        if (!billing.name && !billing.company && !billing.street && !billing.zip && !billing.city && !billing.vatId) return null;
        billing.country ??= "DE";
        if (billing.zip && billing.country === "DE" && !/^\d{5}$/.test(billing.zip)) throw new PaymentError(400, "Bitte eine gültige Postleitzahl (5 Ziffern) angeben.");
        return billing;
    }

    static completeAddress(billing) {
        return Boolean(billing && (billing.name || billing.company) && billing.street && billing.zip && billing.city);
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
        const credit = body.product === "credit";
        const months = credit ? 0 : Number(body.months);
        const method = String(body.method ?? "");
        if (credit) {
            if (!this.creditPackages.length) throw new PaymentError(400, "Aufladen ist derzeit nicht möglich.");
            if (!this.creditPackages.includes(Number(body.amountCents))) throw new PaymentError(400, "Bitte einen der angebotenen Beträge wählen.");
        } else if (!Number.isInteger(months) || months < this.minMonths || months > this.maxMonths) {
            throw new PaymentError(400, `Bitte zwischen ${this.minMonths} und ${this.maxMonths} Monaten wählen.`);
        }
        const amountCents = credit ? Number(body.amountCents) : this.amountFor(months);
        if (!PaymentModule.METHODS.includes(method) || !this.methods()[method]) throw new PaymentError(400, "Diese Zahlungsart ist nicht verfügbar.");
        // § 312j BGB / § 356 Abs. 4 BGB: AGB und - gesondert - Beginn vor Ablauf der Widerrufsfrist
        if (body.acceptTerms !== true) throw new PaymentError(400, "Bitte die AGB bestätigen.");
        if (body.earlyStart !== true) throw new PaymentError(400, "Bitte bestätigen, dass die Leistung sofort beginnen soll.");
        const billing = PaymentModule.normalizeBilling(body.billing);
        if (amountCents > PaymentModule.ADDRESS_REQUIRED_ABOVE_CENTS && !PaymentModule.completeAddress(billing)) {
            throw new PaymentError(400, "Bei Beträgen über 250 € braucht die Rechnung deine Anschrift - bitte die Rechnungsadresse ausfüllen.");
        }

        const base = this.baseUrl(req);
        const reference = this.createReference();
        const name = String(customer.name || customer.email || customer.id).slice(0, 60);
        const label = credit ? `${this.creditLabel} ${PaymentModule.money(amountCents)}` : months === 1 ? "1 Monat" : `${months} Monate`;
        const payment = {
            id: crypto.randomBytes(16).toString("hex"),
            reference,
            customerId: customer.id,
            customerName: name,
            customerEmail: customer.email ?? null,
            months,
            ...(credit ? { product: "credit", label } : {}),
            amountCents,
            currency: this.currency,
            method,
            provider: method === "bank" ? "bank" : method === "card" && this.stripe ? "stripe" : "paypal",
            // Test (Sandbox/Stripe-Test) oder Live - bestimmt Zugangsdaten und Rechnungsnummern (TEST-...)
            providerMode: method === "bank" ? null : method === "card" && this.stripe ? this.stripeMode : this.paypalMode,
            // Betreff / Verwendungszweck: Programm, Benutzer, Kennung
            purpose: `${this.productName} ${name} ${reference}`.slice(0, 140),
            description: `${this.productName} - ${label} - ${name} - ${reference}`,
            status: "created",
            createdAt: new Date(this.now()).toISOString(),
            paidAt: null,
            providerRef: null,
            billing,
            // Nachweis der Zustimmungen (Zeitpunkt der Bestellung)
            consent: { terms: true, earlyStart: true, at: new Date(this.now()).toISOString() }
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
            product: payment.product ?? "time",
            label: payment.label ?? null,
            amountCents: payment.amountCents,
            currency: payment.currency,
            method: payment.method,
            status: payment.status,
            createdAt: payment.createdAt,
            paidAt: payment.paidAt,
            purpose: payment.purpose,
            message: payment.message ?? null,
            returnedAt: payment.returnedAt ?? null,
            test: PaymentModule.isTestMode(payment.providerMode),
            invoiceNumber: payment.invoice?.number ?? null,
            eInvoice: Boolean(payment.invoice?.xmlPath),
            withdrawn: Boolean(payment.withdrawal),
            refund: payment.refund ? {
                type: payment.refund.type,
                months: payment.refund.months,
                amountCents: payment.refund.amountCents,
                waivedCents: payment.refund.waivedCents ?? 0,
                status: payment.refund.status,
                at: payment.refund.at,
                target: PaymentModule.refundTarget(payment),
                correctionNumber: payment.refund.correction?.number ?? null
            } : null
        };
        if (payment.provider === "bank" && payment.status === "pending" && this.bank) result.bank = this.bank.instructions(payment);
        return result;
    }

    /**
     * Zahlungen des Kunden: ohne product nur Laufzeit, mit product "credit" nur Guthaben.
     */
    async mine(req, product = null) {
        const customer = await this.customer(req);
        const wanted = product === "credit" ? "credit" : "time";
        const ofKind = payment => (payment.product ?? "time") === wanted;
        // Begonnene PayPal-/Kartenzahlungen, bei denen der Käufer nicht zurückkam: beim Anbieter nachfragen
        const open = await this.store.list(payment => payment.customerId === customer.id && payment.status === "redirected");
        for (const payment of open) await this.reconcile(payment.id);
        const all = await this.store.list(payment => payment.customerId === customer.id);
        const payments = all.filter(payment => payment.status !== "created" && ofKind(payment));
        const billing = all.find(payment => payment.billing)?.billing ?? null;
        // Letzte bezahlte Bestellung: Vorschlag für das Verlängern
        const lastPaid = all.find(payment => payment.status === "paid" && ofKind(payment));
        const last = lastPaid ? { months: lastPaid.months, method: lastPaid.method } : null;
        return { payments: payments.slice(0, 20).map(payment => this.publicPayment(payment)), billing, last };
    }

    // ---------- Widerruf (§ 356a BGB) ----------

    clientIp(req) {
        return this.options.clientIp?.(req) ?? req.socket?.remoteAddress ?? "unbekannt";
    }

    /** Höchstens 5 Widerrufe je IP und Stunde, 100 insgesamt je Stunde (Schutz vor Mail-Flut). */
    allowWithdrawal(ip) {
        const now = this.now();
        const hour = 60 * 60 * 1000;
        for (const [key, times] of this.withdrawHits) {
            const recent = times.filter(time => now - time < hour);
            if (recent.length) this.withdrawHits.set(key, recent); else this.withdrawHits.delete(key);
        }
        const own = this.withdrawHits.get(ip) ?? [];
        const total = [...this.withdrawHits.values()].reduce((sum, times) => sum + times.length, 0);
        if (own.length >= 5 || total >= 100) return false;
        this.withdrawHits.set(ip, [...own, now]);
        return true;
    }

    /**
     * Widerrufserklärung über die Widerrufsfunktion. Erlaubt nur Name, Vertrag und E-Mail (kein Grund).
     * Ordnet den Widerruf einer Zahlung zu, wenn die Kennung passt; die Erstattung macht der Admin.
     */
    async withdraw(req, body) {
        const clean = (value, max) => String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
        const name = clean(body.name, 100);
        const contract = clean(body.contract, 200);
        const email = clean(body.email, 200).toLowerCase();
        if (!name) throw new PaymentError(400, "Bitte deinen Namen angeben.");
        if (!contract) throw new PaymentError(400, "Bitte angeben, welchen Vertrag du widerrufen möchtest (z.B. die Kennung BM-... aus der E-Mail).");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new PaymentError(400, "Bitte eine gültige E-Mail-Adresse für die Eingangsbestätigung angeben.");
        if (!this.allowWithdrawal(this.clientIp(req))) throw new PaymentError(429, "Zu viele Anfragen. Bitte später erneut versuchen oder per E-Mail widerrufen.");

        const referenceMatch = new RegExp(`\\b${this.referencePrefix}-[A-Z0-9]{6}\\b`, "i").exec(contract);
        const reference = referenceMatch ? referenceMatch[0].toUpperCase() : null;
        const payment = reference ? (await this.store.list(item => item.reference === reference))[0] ?? null : null;

        const withdrawal = {
            id: crypto.randomBytes(12).toString("hex"),
            name,
            contract,
            email,
            reference,
            paymentId: payment?.id ?? null,
            createdAt: new Date(this.now()).toISOString(),
            done: false
        };
        // Am Konto nur vermerken, wenn die E-Mail passt (sonst prüft der Admin die Zuordnung)
        withdrawal.emailMatches = Boolean(payment && String(payment.customerEmail ?? "").toLowerCase() === email);
        await this.withdrawals.update(data => { data[withdrawal.id] = withdrawal; });
        if (withdrawal.emailMatches) await this.patch(payment.id, { withdrawal: { id: withdrawal.id, at: withdrawal.createdAt } });
        await this.event("withdrawal", payment, { withdrawal });
        return { ok: true, receivedAt: withdrawal.createdAt, withdrawal: { name, contract, email } };
    }

    async adminWithdrawals(req) {
        this.requireAdmin(req);
        const list = await this.withdrawals.list();
        const result = [];
        for (const item of list.slice(0, 200)) {
            const payment = item.paymentId ? await this.store.get(item.paymentId) : null;
            // Kündigung im Konto kann mehrere Zahlungen betreffen (z.B. Kauf + Verlängerung): alle zeigen
            const others = [];
            for (const id of (item.paymentIds ?? []).filter(id => id !== item.paymentId)) {
                const other = await this.store.get(id);
                if (other) others.push({ ...this.publicPayment(other), customerEmail: other.customerEmail, paidAt: other.paidAt });
            }
            result.push({
                ...item,
                payment: payment ? { ...this.publicPayment(payment), customerEmail: payment.customerEmail, paidAt: payment.paidAt } : null,
                payments: [...(payment ? [{ ...this.publicPayment(payment), customerEmail: payment.customerEmail, paidAt: payment.paidAt }] : []), ...others],
                // Frist: 14 Tage ab Vertragsschluss (Bestellung)
                inTime: payment ? Date.parse(item.createdAt) - Date.parse(payment.createdAt) <= (PaymentModule.WITHDRAWAL_DAYS + 1) * 24 * 60 * 60 * 1000 : null
            });
        }
        return { withdrawals: result };
    }

    async adminWithdrawalDone(req, body) {
        this.requireAdmin(req);
        const id = String(body.id ?? "");
        const found = await this.withdrawals.update(data => {
            if (!data[id]) return false;
            data[id].done = true;
            data[id].doneAt = new Date(this.now()).toISOString();
            return true;
        });
        if (!found) throw new PaymentError(404, "Widerruf nicht gefunden.");
        return { ok: true };
    }

    // ---------- Kündigung mit Erstattung ----------

    static refundTarget(payment) {
        if (payment.provider === "bank") return "Bankkonto";
        if (payment.method === "card") return "Kreditkarte";
        return "PayPal-Konto";
    }

    static money(cents) {
        return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
    }

    static normalizeIban(value) {
        return String(value ?? "").replace(/\s+/g, "").toUpperCase();
    }

    static validIban(iban) {
        if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
        const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
        let rest = 0;
        for (const digit of rearranged) rest = (rest * 10 + Number(digit)) % 97;
        return rest === 1;
    }

    publicQuote(quote) {
        return {
            possible: quote.possible,
            accessUntil: quote.accessUntil,
            withdrawal: quote.withdrawal,
            totalCents: quote.totalCents,
            currency: this.currency,
            withdrawalDays: Cancellation.WITHDRAWAL_DAYS,
            // Überweisung: Erstattung nur auf ein angegebenes Konto (Kontoinhaber + gültige IBAN)
            needsIban: quote.items.some(item => item.payment.provider === "bank" && item.amountCents > 0),
            items: quote.items.map(item => ({
                reference: item.payment.reference,
                type: item.type,
                months: item.months,
                amountCents: item.amountCents,
                target: PaymentModule.refundTarget(item.payment)
            }))
        };
    }

    async contractPreview(req) {
        const customer = await this.customer(req);
        const payments = await this.store.list(payment => payment.customerId === customer.id);
        return this.publicQuote(Cancellation.quote(payments, this.now()));
    }

    /**
     * Kündigen: Erstattungen eintragen (unter Sperre, genau einmal), dann bei PayPal/Stripe auslösen,
     * Rechnungskorrekturen erstellen, Programm informieren. Innerhalb von 14 Tagen nach der Bestellung zugleich
     * Widerruf mit Eingangsbestätigung.
     * Überweisung: erstattet wird nur auf das angegebene Konto (Kontoinhaber + gültige IBAN). Ohne Kontodaten
     * nur mit waiveRefund: true ("Trotzdem weiter") - dann verzichtet der Kunde auf die Erstattung (Status "waived").
     */
    async contractCancel(req, body) {
        const customer = await this.customer(req);
        if (body.confirm !== true) throw new PaymentError(400, "Bitte die Kündigung bestätigen.");
        const deleteData = body.deleteData === true;
        const deleteNow = deleteData && body.deleteNow === true;   // Konto löschen: das Programm löscht gleich danach
        const iban = PaymentModule.normalizeIban(body.iban);
        const holder = String(body.holder ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, 70);
        const waive = body.waiveRefund === true;
        const now = this.now();
        const at = new Date(now).toISOString();

        const cancellationId = crypto.randomBytes(8).toString("hex");
        const quote = await this.store.update(data => {
            const list = Object.values(data).filter(payment => payment.customerId === customer.id);
            const result = Cancellation.quote(list, now);
            if (!result.possible) throw new PaymentError(400, "Es gibt keine laufende bezahlte Zeit zum Kündigen.");
            const bankRefund = result.items.some(item => item.payment.provider === "bank" && item.amountCents > 0);
            if (iban && !PaymentModule.validIban(iban)) throw new PaymentError(400, "Die IBAN ist ungültig - bitte prüfen.");
            if (iban && !holder) throw new PaymentError(400, "Bitte den Kontoinhaber angeben.");
            if (bankRefund && !iban && !waive) {
                throw new PaymentError(400, "Ohne gültige Kontodaten können wir die Überweisung nicht erstatten. Bitte Kontoinhaber und IBAN angeben.");
            }
            result.waivedCents = 0;
            for (const item of result.items) {
                const bank = item.payment.provider === "bank" && item.amountCents > 0;
                const waived = bank && !iban;
                if (waived) result.waivedCents += item.amountCents;
                data[item.payment.id].refund = {
                    id: crypto.randomBytes(8).toString("hex"),
                    type: item.type,
                    months: item.months,
                    amountCents: waived ? 0 : item.amountCents,
                    ...(waived ? { waivedCents: item.amountCents } : {}),
                    status: waived ? "waived" : item.amountCents > 0 ? "processing" : "none",
                    at,
                    cancellationId,
                    ...(bank && !waived ? { iban, holder } : {})
                };
            }
            result.totalCents -= result.waivedCents;
            return result;
        });

        // Widerruf (14 Tage): wie über die Widerrufsfunktion festhalten (die Bestätigung steht in der Sammelmail)
        let withdrawalRecord = null;
        if (quote.withdrawal) {
            const references = quote.items.filter(item => item.type === "withdrawal").map(item => item.payment.reference);
            const first = quote.items.find(item => item.type === "withdrawal").payment;
            withdrawalRecord = {
                id: crypto.randomBytes(12).toString("hex"),
                name: customer.name || customer.email,
                contract: `Kündigung im Konto: ${references.join(", ")}`,
                email: String(customer.email ?? "").toLowerCase(),
                reference: references[0],
                paymentId: first.id,
                paymentIds: quote.items.filter(item => item.type === "withdrawal").map(item => item.payment.id),
                emailMatches: true,
                createdAt: at,
                done: true,
                doneAt: at,
                viaAccount: true
            };
            const record = withdrawalRecord;
            await this.withdrawals.update(data => { data[record.id] = record; });
            for (const item of quote.items.filter(entry => entry.type === "withdrawal")) {
                await this.patch(item.payment.id, { withdrawal: { id: record.id, at } });
            }
            if (!this.options.onCancel) await this.event("withdrawal", first, { withdrawal: record });
        }

        // Sammelmail vormerken: geht raus, sobald jede Erstattung erledigt oder ausgereizt ist (bei Störungen des
        // Anbieters nach bis zu 5 Versuchen im Abstand von 30 Sekunden)
        await this.cancellations.update(data => {
            data[cancellationId] = {
                id: cancellationId, customerId: customer.id, email: customer.email ?? null, createdAt: at,
                accessUntil: quote.accessUntil, deleteData, deleteNow, withdrawal: quote.withdrawal,
                refundCents: quote.totalCents, waivedCents: quote.waivedCents, withdrawalRecord,
                paymentIds: quote.items.map(item => item.payment.id), notified: false
            };
        });

        const results = [];
        for (const item of quote.items) {
            if (item.amountCents > 0 && !(item.payment.provider === "bank" && !iban)) results.push(await this.processRefund(item.payment.id));
        }

        // Programm: bezahlte Zeit sofort kürzen (die Mail kommt über notifyCancellations)
        await this.options.onCancel?.({
            customerId: customer.id, email: customer.email ?? null, accessUntil: quote.accessUntil, deleteData, deleteNow, withdrawal: quote.withdrawal,
            refundCents: quote.totalCents, waivedCents: quote.waivedCents, withdrawalRecord, notify: false
        });
        await this.notifyCancellations();

        return {
            ok: true,
            accessUntil: quote.accessUntil,
            withdrawal: quote.withdrawal,
            totalCents: quote.totalCents,
            waivedCents: quote.waivedCents,
            refunds: results.map(({ correction, ...rest }) => ({ ...rest, correctionNumber: correction?.number ?? null }))
        };
    }

    static REFUND_RETRY_MS = 30 * 1000;           // Abstand der schnellen Wiederholungen
    static REFUND_FAST_ATTEMPTS = 5;              // Versuche insgesamt, bevor gemeldet wird
    static REFUND_HOURLY_MS = 60 * 60 * 1000;     // danach stündlich (über das Aufräumen)

    /** Erstattung gilt als abgeschlossen für die Mail: erledigt, bei dir offen, verzichtet/keine, oder ausgereizt. */
    static refundSettled(refund) {
        if (!refund) return true;
        if (["done", "open", "waived", "none"].includes(refund.status)) return true;
        return refund.status === "failed";
    }

    /** Gehört die Erstattung zu einer Kündigung, deren Sammelmail noch aussteht? */
    async cancellationPending(cancellationId) {
        if (!cancellationId) return false;
        const record = await this.cancellations.get(cancellationId);
        return Boolean(record && !record.notified);
    }

    /**
     * Sammelmails verschicken, deren Erstattungen alle abgeschlossen sind (genau einmal, auch bei mehreren
     * Prozessen). Wird nach jedem Erstattungsversuch und stündlich aufgerufen.
     */
    async notifyCancellations() {
        const notify = this.options.onCancelNotify ?? (this.options.onCancel ? info => this.options.onCancel({ ...info, notify: true, onlyNotify: true }) : null);
        for (const record of await this.cancellations.list()) {
            if (record.notified) continue;
            const payments = [];
            for (const id of record.paymentIds) payments.push(await this.store.get(id));
            if (!payments.every(payment => PaymentModule.refundSettled(payment?.refund))) continue;
            const claimed = await this.cancellations.update(data => {
                if (!data[record.id] || data[record.id].notified) return false;
                data[record.id].notified = true;
                data[record.id].notifiedAt = new Date(this.now()).toISOString();
                return true;
            });
            if (!claimed) continue;
            const refunds = [];
            for (const payment of payments.filter(Boolean)) {
                const stored = payment.refund?.correction;
                const correction = stored ? {
                    number: stored.number,
                    pdf: await this.invoices?.read(stored.path),
                    xml: stored.xmlPath ? await this.invoices?.read(stored.xmlPath) : null
                } : null;
                refunds.push({ payment: structuredClone(payment), refund: structuredClone(payment.refund), correction: correction?.pdf ? correction : null });
            }
            try {
                await notify?.({ ...record, refunds });
            } catch (error) {
                console.error("[Zahlung] Kündigungsmail:", error);
            }
        }
    }

    /** Nächsten schnellen Versuch planen (Zeitgeber; geht er verloren, z.B. Neustart, holt das Aufräumen ihn nach). */
    scheduleRefundRetry(id) {
        clearTimeout(this.retryTimers.get(id));
        const timer = setTimeout(() => {
            this.retryTimers.delete(id);
            this.processRefund(id).catch(error => console.error("[Zahlung] Erstattung (Wiederholung):", error));
        }, this.refundRetryMs);
        timer.unref?.();
        this.retryTimers.set(id, timer);
    }

    /** Stündlich: fällige Wiederholungen (auch nach Neustart verlorene) und ausstehende Sammelmails. */
    async retryRefunds() {
        const now = this.now();
        let retried = 0;
        for (const payment of await this.store.list()) {
            const refund = payment.refund;
            if (!refund || !refund.nextAttemptAt || Date.parse(refund.nextAttemptAt) > now) continue;
            if (!(refund.status === "retrying" || (refund.status === "failed" && refund.transient))) continue;
            retried++;
            await this.processRefund(payment.id);
        }
        await this.notifyCancellations();
        return retried;
    }

    /**
     * Erstattung einer Zahlung auslösen (PayPal/Stripe) bzw. für den Admin vormerken (Überweisung).
     * Bei Erfolg: Rechnungskorrektur und Ereignis "refund".
     */
    async processRefund(id, { quiet = false, manual = false } = {}) {
        const payment = await this.store.get(id);
        const refund = payment?.refund;
        const ready = refund && (refund.status === "processing" || refund.status === "retrying" || (refund.status === "failed" && (manual || refund.transient)));
        if (!ready) return { reference: payment?.reference, status: refund?.status ?? null };

        const attempts = (refund.attempts ?? 0) + 1;
        const now = this.now();
        let update = {};
        try {
            if (payment.provider === "bank") {
                update = { status: "open" };
            } else if (payment.details?.captureId) {
                const result = await this.paypalFor(payment).refund(payment.details.captureId, refund.amountCents, payment.currency, `refund-${refund.id}`, `Erstattung ${payment.reference}`);
                update = { status: "done", providerRefundId: result.refundId, providerStatus: result.status, doneAt: new Date(now).toISOString() };
            } else if (payment.details?.sessionId) {
                const result = await this.stripeFor(payment).refund(payment.details.sessionId, refund.amountCents, `refund-${refund.id}`);
                update = { status: "done", providerRefundId: result.refundId, providerStatus: result.status, doneAt: new Date(now).toISOString() };
            } else {
                throw new PaymentError(502, "Zur Zahlung fehlt die Kennung des Anbieters.");
            }
            update = { ...update, attempts, error: null, nextAttemptAt: null };
        } catch (error) {
            // Vorübergehende Störung (5xx, 429, Zeitüberschreitung): 5 Versuche im Abstand von 30 s, danach stündlich
            const transient = error.transient === true;
            const fast = transient && attempts < PaymentModule.REFUND_FAST_ATTEMPTS;
            update = {
                status: fast ? "retrying" : "failed",
                attempts,
                error: error.message,
                transient,
                nextAttemptAt: transient ? new Date(now + (fast ? this.refundRetryMs : PaymentModule.REFUND_HOURLY_MS)).toISOString() : null
            };
            console.error(`[Zahlung] Erstattung ${payment.reference} (Versuch ${attempts}):`, error.message);
        }
        await this.store.update(data => { Object.assign(data[id].refund, update); });

        // Mails: gehört die Erstattung zu einer noch nicht gemeldeten Kündigung, kommt alles in der Sammelmail.
        // Sonst: Erfolg immer melden; Scheitern nur beim ersten Mal (nicht bei jeder stündlichen Wiederholung)
        const silent = quiet || await this.cancellationPending(refund.cancellationId);
        let correction = null;
        if (update.status === "done") {
            correction = await this.finishRefund(id, { quiet: silent });
        } else if (update.status === "retrying") {
            this.scheduleRefundRetry(id);
        } else if (!silent && !manual && refund.status !== "failed") {
            await this.event("refund", { ...payment, refund: { ...refund, ...update } }, { refund: { ...refund, ...update } });
        }
        if (refund.cancellationId) await this.notifyCancellations();
        return { reference: payment.reference, status: update.status, amountCents: refund.amountCents, target: PaymentModule.refundTarget(payment), correction, attempts };
    }

    /** Erstattung ist erledigt: Rechnungskorrektur (einmal) und Ereignis "refund". */
    async finishRefund(id, { quiet = false } = {}) {
        let payment = await this.store.get(id);
        let correction = null;
        if (this.invoices && payment.invoice && !payment.refund.correction) {
            try {
                correction = await this.invoices.createCorrection(payment, payment.refund, { productName: this.productName, originalDate: payment.paidAt });
                await this.store.update(data => {
                    data[id].refund.correction = { number: correction.number, path: correction.relativePath, xmlPath: correction.xmlPath };
                });
            } catch (error) {
                console.error("[Zahlung] Rechnungskorrektur:", error);
            }
        }
        payment = await this.store.get(id);
        if (!quiet) await this.event("refund", payment, { refund: payment.refund, correction });
        return correction;
    }

    async adminRefundDone(req, body) {
        this.requireAdmin(req);
        const id = String(body.id ?? "");
        const changed = await this.store.update(data => {
            const refund = data[id]?.refund;
            if (!refund || !["open", "failed"].includes(refund.status)) return false;
            refund.status = "done";
            refund.doneAt = new Date(this.now()).toISOString();
            refund.manual = true;
            return true;
        });
        if (!changed) throw new PaymentError(404, "Keine offene Erstattung zu dieser Zahlung.");
        await this.finishRefund(id);
        return { ok: true };
    }

    /** Fehlgeschlagene automatische Erstattung (PayPal/Stripe) erneut auslösen - z.B. wenn die Zahlung beim Anbieter noch nicht freigegeben war. */
    async adminRefundRetry(req, body) {
        this.requireAdmin(req);
        const id = String(body.id ?? "");
        const payment = await this.store.get(id);
        if (!payment?.refund || !["failed", "retrying"].includes(payment.refund.status) || payment.provider === "bank") {
            throw new PaymentError(404, "Keine fehlgeschlagene Erstattung zu dieser Zahlung.");
        }
        clearTimeout(this.retryTimers.get(id));
        const result = await this.processRefund(id, { manual: true });
        return { ok: result.status === "done", status: result.status, error: (await this.store.get(id))?.refund?.error ?? null };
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

    /** Protokoll der Rückkehr (Server-Log, z.B. Plesk -> Node.js -> Protokolle) - zeigt, ob der Käufer ankam. */
    log(message) {
        (this.options.log ?? (text => console.log(text)))(`[Zahlung] ${message}`);
    }

    async returnPayPal(url, req) {
        const payment = await this.store.get(String(url.searchParams.get("pid") ?? ""));
        this.log(`Rückkehr von PayPal: ${payment?.reference ?? "unbekannte Zahlung"} (Status ${payment?.status ?? "-"})`);
        if (!payment || payment.provider !== "paypal") return this.returnUrl("fehler", req, payment);
        if (payment.status === "paid") return this.returnUrl("ok", req, payment);

        const orderId = url.searchParams.get("token") || payment.providerRef;
        if (orderId !== payment.providerRef) {
            this.log(`PayPal-Rückkehr ${payment.reference}: Bestellnummer passt nicht (${orderId}).`);
            return this.returnUrl("fehler", req, payment);
        }
        await this.patch(payment.id, { returnedAt: new Date(this.now()).toISOString() });
        try {
            const result = await this.paypalFor(payment).capture(orderId, payment);
            await this.activate(payment.id, { captureId: result.captureId });
            this.log(`PayPal ${payment.reference}: bezahlt und freigeschaltet.`);
            return this.returnUrl("ok", req, payment);
        } catch (error) {
            this.log(`PayPal ${payment.reference}: ${error.message}`);
            await this.patch(payment.id, { message: error.message });
            return this.returnUrl(error.status === 402 && /prüft/.test(error.message) ? "offen" : "fehler", req, payment);
        }
    }

    async returnStripe(url, req) {
        const payment = await this.store.get(String(url.searchParams.get("pid") ?? ""));
        this.log(`Rückkehr von Stripe: ${payment?.reference ?? "unbekannte Zahlung"} (Status ${payment?.status ?? "-"})`);
        if (!payment || payment.provider !== "stripe") return this.returnUrl("fehler", req, payment);
        if (payment.status === "paid") return this.returnUrl("ok", req, payment);

        const sessionId = url.searchParams.get("session_id") || payment.providerRef;
        if (sessionId !== payment.providerRef) return this.returnUrl("fehler", req, payment);
        try {
            await this.stripeFor(payment).verifySession(sessionId, payment);
            await this.activate(payment.id, { sessionId });
            return this.returnUrl("ok", req, payment);
        } catch (error) {
            await this.patch(payment.id, { message: error.message });
            return this.returnUrl("fehler", req, payment);
        }
    }

    // ---------- Käufer nicht zurückgekommen: beim Anbieter nachfragen ----------

    static RECONCILE_MIN_MS = 30 * 1000;            // höchstens alle 30 Sekunden je Zahlung nachfragen
    static ABANDON_AFTER_MS = 6 * 60 * 60 * 1000;   // nach 6 Stunden ohne Abschluss als abgebrochen werten

    /**
     * Stand einer begonnenen PayPal-/Kartenzahlung beim Anbieter abfragen: bezahlt -> freischalten,
     * abgelaufen/abgebrochen -> "cancelled". Fehler beim Anbieter ändern nichts.
     * @param {string} id Zahlung.
     * @param {{force?: boolean}} [options] force: auch innerhalb von 30 Sekunden erneut fragen (Admin).
     * @returns {Promise<string>} Neuer Status.
     */
    async reconcile(id, { force = false } = {}) {
        const payment = await this.store.get(id);
        if (!payment || payment.status !== "redirected" || !payment.providerRef) return payment?.status ?? "unknown";
        const now = this.now();
        if (!force && payment.checkedAt && now - Date.parse(payment.checkedAt) < PaymentModule.RECONCILE_MIN_MS) return payment.status;
        await this.patch(id, { checkedAt: new Date(now).toISOString() });
        const old = now - Date.parse(payment.createdAt) > PaymentModule.ABANDON_AFTER_MS;
        try {
            if (payment.provider === "paypal") {
                const status = await this.paypalFor(payment).orderStatus(payment.providerRef);
                if (status === "APPROVED" || status === "COMPLETED") {
                    const result = await this.paypalFor(payment).capture(payment.providerRef, payment);
                    await this.activate(id, { captureId: result.captureId });
                    return "paid";
                }
                if (status === "VOIDED" || status === "NOT_FOUND" || old) {
                    await this.patch(id, { status: "cancelled", message: "Beim Zahlungsanbieter nicht abgeschlossen." });
                    return "cancelled";
                }
                await this.patch(id, { message: `PayPal meldet: ${status} (${status === "PAYER_ACTION_REQUIRED" || status === "CREATED" ? "Käufer hat noch nicht bestätigt" : "noch nicht abgeschlossen"})` });
            } else if (payment.provider === "stripe") {
                const session = await this.stripeFor(payment).sessionStatus(payment.providerRef);
                if (session.paymentStatus === "paid") {
                    await this.stripeFor(payment).verifySession(payment.providerRef, payment);
                    await this.activate(id, { sessionId: payment.providerRef });
                    return "paid";
                }
                if (session.status === "expired" || old) {
                    await this.patch(id, { status: "cancelled", message: "Beim Zahlungsanbieter nicht abgeschlossen." });
                    return "cancelled";
                }
            }
        } catch (error) {
            await this.patch(id, { message: error.message });
        }
        return (await this.store.get(id))?.status ?? payment.status;
    }

    /** Alle begonnenen PayPal-/Kartenzahlungen (älter als 2 Minuten) prüfen - für das stündliche Aufräumen. */
    async reconcileOpen() {
        const result = { checked: 0, paid: 0, cancelled: 0, refundsRetried: await this.retryRefunds() };
        const now = this.now();
        for (const payment of await this.store.list()) {
            if (payment.status !== "redirected" || now - Date.parse(payment.createdAt) < 2 * 60 * 1000) continue;
            result.checked++;
            const status = await this.reconcile(payment.id, { force: true });
            if (status === "paid") result.paid++;
            if (status === "cancelled") result.cancelled++;
        }
        return result;
    }

    async adminCheck(req, body) {
        this.requireAdmin(req);
        const payment = await this.store.get(String(body.id ?? ""));
        if (!payment) throw new PaymentError(404, "Zahlung nicht gefunden.");
        if (payment.status !== "redirected") return { status: payment.status, payment: this.publicPayment(payment) };
        const status = await this.reconcile(payment.id, { force: true });
        const fresh = await this.store.get(payment.id);
        return { status, message: fresh.message ?? null, payment: this.publicPayment(fresh) };
    }

    async returnCancel(url, req) {
        const payment = await this.store.get(String(url.searchParams.get("pid") ?? ""));
        if (payment && payment.status !== "paid") {
            await this.patch(payment.id, { status: "cancelled", message: "Beim Zahlungsanbieter abgebrochen." });
        }
        return this.returnUrl("abgebrochen", req, payment);
    }

    // ---------- Webhooks ----------

    /** PayPal-Webhook: Sandbox und Live schicken an dieselbe Adresse - geprüft mit dem Zugang, der die Signatur bestätigt. */
    async webhookPayPal(req) {
        const providers = [...new Set([this.paypal, ...Object.values(this.paypalModes)].filter(Boolean))];
        if (!providers.length) throw new PaymentError(404, "PayPal nicht eingerichtet.");
        const raw = await this.readRaw(req);
        let event = null;
        let lastError = null;
        for (const provider of providers) {
            try {
                event = await provider.parseWebhook(req.headers, raw);
                break;
            } catch (error) {
                lastError = error;
            }
        }
        if (!event) throw lastError;
        const payment = event.paymentId ? await this.store.get(event.paymentId) : null;
        if (!payment || payment.provider !== "paypal" || payment.status === "paid") return { ok: true };

        if (event.type === "approved") {
            const result = await this.paypalFor(payment).capture(event.orderId, payment);
            await this.activate(payment.id, { captureId: result.captureId });
        } else if (event.type === "completed") {
            PayPalProvider.checkAmount(event.amount, payment);
            await this.activate(payment.id, { captureId: event.captureId });
        }
        return { ok: true };
    }

    async webhookStripe(req) {
        const providers = [...new Set([this.stripe, ...Object.values(this.stripeModes)].filter(Boolean))];
        if (!providers.length) throw new PaymentError(404, "Stripe nicht eingerichtet.");
        const raw = await this.readRaw(req);
        let event = null;
        let lastError = null;
        for (const provider of providers) {
            try {
                event = provider.parseWebhook(req.headers, raw, this.now());
                break;
            } catch (error) {
                lastError = error;
            }
        }
        if (!event) throw lastError;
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
                provider: payment.provider,
                refundAdmin: payment.refund ? { iban: payment.refund.iban ?? null, holder: payment.refund.holder ?? null, error: payment.refund.error ?? null, manual: Boolean(payment.refund.manual), attempts: payment.refund.attempts ?? 0, nextAttemptAt: payment.refund.nextAttemptAt ?? null, transient: Boolean(payment.refund.transient) } : null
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

    // ---------- Rechnungen ----------

    /** Musterrechnung mit den aktuellen Angaben (Adminbereich). */
    invoicePreview(format = "pdf") {
        if (!this.invoices) throw new PaymentError(404, "Rechnungen sind nicht eingerichtet.");
        return this.invoices.preview(this.productName, format);
    }

    /** Was fehlt für E-Rechnungen (Adminbereich)? */
    eInvoiceCheck() {
        if (!this.invoices) return { errors: ["Rechnungen sind nicht eingerichtet."], xrechnung: [] };
        return this.invoices.checkEInvoice();
    }

    async customerInvoice(req, id) {
        const customer = await this.customer(req);
        const payment = await this.store.get(String(id ?? ""));
        if (!payment || payment.customerId !== customer.id || !payment.invoice) throw new PaymentError(404, "Rechnung nicht gefunden.");
        return payment;
    }

    async adminInvoice(req, id) {
        this.requireAdmin(req);
        const payment = await this.store.get(String(id ?? ""));
        if (!payment?.invoice) throw new PaymentError(404, "Rechnung nicht gefunden.");
        return payment;
    }

    async sendInvoice(res, payment, format, kind = "invoice") {
        const xml = format === "xml";
        const source = kind === "correction" ? payment.refund?.correction : payment.invoice;
        if (!source) throw new PaymentError(404, "Rechnungskorrektur nicht gefunden.");
        const relativePath = xml ? source.xmlPath : source.path;
        const content = relativePath ? await this.invoices?.read(relativePath) : null;
        if (!content) throw new PaymentError(404, xml ? "E-Rechnung nicht gefunden." : "Rechnung nicht gefunden.");
        res.writeHead(200, {
            "Content-Type": xml ? "application/xml; charset=utf-8" : "application/pdf",
            "Content-Disposition": `${xml ? "attachment" : "inline"}; filename="${source.number}.${xml ? "xml" : "pdf"}"`,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store"
        });
        res.end(content);
        return true;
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

        const period = await this.options.onPaid({
            customerId: payment.customerId,
            product: payment.product ?? "time",
            months: payment.months,
            amountCents: payment.amountCents,
            currency: payment.currency,
            method: payment.method,
            paymentId: payment.id,
            reference: payment.reference
        });
        // Zeitraum merken (für Kündigung und Erstattung)
        if (period?.periodStart && period?.periodEnd) {
            await this.patch(payment.id, { period: { start: period.periodStart, end: period.periodEnd } });
            payment.period = { start: period.periodStart, end: period.periodEnd };
        }

        // Rechnung: genau eine je Zahlung; ein Fehler dabei verhindert die Freischaltung nicht
        let invoice = null;
        if (this.invoices) {
            try {
                invoice = await this.invoices.create(payment, { productName: this.productName, periodStart: period?.periodStart, periodEnd: period?.periodEnd });
                await this.patch(payment.id, { invoice: { number: invoice.number, path: invoice.relativePath, xmlPath: invoice.xmlPath, xrechnung: invoice.xrechnung, net: invoice.net, tax: invoice.tax, rate: invoice.rate } });
                payment.invoice = { number: invoice.number, path: invoice.relativePath, xmlPath: invoice.xmlPath };
            } catch (error) {
                console.error("[Zahlung] Rechnung:", error);
            }
        }

        await this.event("paid", payment, { invoice, period });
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
