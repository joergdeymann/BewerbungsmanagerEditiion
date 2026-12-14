import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PaymentModule } from "../payment/server/PaymentModule.js";
import { InvoicePdf } from "../payment/server/InvoicePdf.js";
import { StripeProvider } from "../payment/server/providers/StripeProvider.js";
import { AccountHandler } from "../server/account/AccountHandler.js";
import { UserStore } from "../server/UserStore.js";
import { Mailer } from "../server/account/Mailer.js";
import { LegalHandler } from "../server/LegalHandler.js";
import { EInvoiceXml } from "../payment/server/EInvoiceXml.js";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Prüft den Bezahlbaustein (payment/) mit nachgemachtem PayPal und Stripe: Betrag = Monate x 2 Euro,
// Betreff/Verwendungszweck mit Programm und Benutzer, Freischaltung genau einmal nach Bestätigung
// (Rückkehr, Webhook oder Admin bei Überweisung), Ablehnung falscher Beträge, fremder Bestellungen und
// gefälschter Nachrichten; dazu die Verlängerung der Laufzeit im Konto.

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-payment-"));
const calls = [];
const paypalOrders = new Map();
let paypalCaptureAmount = null;       // anderer Betrag beim Abbuchen (Angriffsfall)
let paypalVerify = "SUCCESS";
const paypalStatus = new Map();         // Stand einer Bestellung beim Lesen (GET), z.B. APPROVED
const stripeSessions = new Map();

// ---------- nachgemachte Anbieter ----------
async function fakeFetch(url, init = {}) {
    const target = new URL(url);
    const body = init.body ? String(init.body) : "";
    calls.push({ url: target.pathname, host: target.host, method: init.method ?? "GET", body, headers: init.headers ?? {} });
    const json = (status, data) => ({ ok: status < 400, status, json: async () => data });

    if (target.host === "paypal.test" || target.host === "sandbox.paypal.test") {
        if (target.pathname === "/v1/oauth2/token") return json(200, { access_token: "TOKEN", expires_in: 3600 });
        if (target.pathname === "/v2/checkout/orders" && init.method === "POST") {
            const order = JSON.parse(body);
            const id = `ORDER${paypalOrders.size + 1}`;
            paypalOrders.set(id, order);
            return json(201, { id, status: "PAYER_ACTION_REQUIRED", links: [{ rel: "payer-action", href: `https://paypal.test/checkoutnow?token=${id}` }] });
        }
        const capture = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(target.pathname);
        if (capture) {
            const order = paypalOrders.get(capture[1]);
            if (!order) return json(404, { name: "RESOURCE_NOT_FOUND" });
            const unit = order.purchase_units[0];
            return json(201, { id: capture[1], status: "COMPLETED", purchase_units: [{ reference_id: unit.reference_id, payments: { captures: [{ id: `CAP-${capture[1]}`, status: "COMPLETED", custom_id: unit.custom_id, amount: paypalCaptureAmount ?? unit.amount }] } }] });
        }
        const read = /^\/v2\/checkout\/orders\/([^/]+)$/.exec(target.pathname);
        if (read && (init.method ?? "GET") === "GET") {
            if (!paypalOrders.has(read[1])) return json(404, { name: "RESOURCE_NOT_FOUND" });
            return json(200, { id: read[1], status: paypalStatus.get(read[1]) ?? "PAYER_ACTION_REQUIRED" });
        }
        if (target.pathname === "/v1/notifications/verify-webhook-signature") return json(200, { verification_status: paypalVerify });
    }
    if (target.host === "stripe.test") {
        if (target.pathname === "/v1/checkout/sessions" && init.method === "POST") {
            const params = new URLSearchParams(body);
            const id = `cs_test_${stripeSessions.size + 1}`;
            stripeSessions.set(id, { id, params, payment_status: "unpaid" });
            return json(200, { id, url: `https://stripe.test/pay/${id}` });
        }
        const session = /^\/v1\/checkout\/sessions\/(.+)$/.exec(target.pathname);
        if (session) {
            const stored = stripeSessions.get(session[1]);
            return json(200, { id: stored.id, status: stored.status ?? (stored.payment_status === "paid" ? "complete" : "open"), payment_status: stored.payment_status, client_reference_id: stored.params.get("client_reference_id"), metadata: { paymentId: stored.params.get("metadata[paymentId]") }, amount_total: Number(stored.params.get("line_items[0][price_data][unit_amount]")), currency: stored.params.get("line_items[0][price_data][currency]") });
        }
    }
    return json(404, {});
}

// ---------- Baustein mit nachgemachtem Programm ----------
const paid = [];
const events = [];
const eventDetails = [];
const customers = { "kunde-1": { id: "kunde-1", name: "joerg@example.de", email: "joerg@example.de" }, "kunde-2": { id: "kunde-2", name: "anna@example.de", email: "anna@example.de" } };
const makeModule = (overrides = {}) => new PaymentModule({
    dataDir: tempDir,
    productName: "Bewerbungsmanager",
    referencePrefix: "BM",
    returnPath: "/#/konto",
    // Live-Modus (echte Rechnungsnummern RE-...); Sandbox wird unten eigens geprüft
    paypal: { clientId: "id", secret: "secret", mode: "live", webhookId: "WH1", baseUrl: "https://paypal.test" },
    stripe: { secretKey: "sk_live", webhookSecret: "whsec_test", mode: "live", baseUrl: "https://stripe.test" },
    bank: { holder: "Jörg Muster", iban: "DE89 3704 0044 0532 0130 00", bic: "COBADEFFXXX", bankName: "Testbank" },
    getCustomer: async req => customers[req.headers["x-test-customer"]] ?? null,
    isAdmin: req => req.headers["x-test-admin"] === "1",
    clientIp: req => req.headers["x-test-ip"] ?? "127.0.0.1",
    baseUrl: () => "https://app.test",
    onPaid: async info => { paid.push(info); return { periodStart: "2026-12-10T10:00:00.000Z", periodEnd: "2027-03-10T10:00:00.000Z" }; },
    onEvent: async (type, payment, details) => { events.push({ type, id: payment?.id ?? null }); eventDetails.push({ type, details, payment }); },
    invoice: {
        invoiceDir: path.join(tempDir, "invoices"),
        seller: () => ({ name: "Jörg Muster", street: "Musterweg 1", city: "12345 Musterstadt", email: "kontakt@example.de", phone: "+49 123 456789", taxId: "12/345/67890" }),
        vatRate: () => 19,
        bank: () => ({ holder: "Jörg Muster", iban: "DE89 3704 0044 0532 0130 00" })
    },
    fetch: fakeFetch,
    ...overrides
});
const module = makeModule();
const server = http.createServer(async (req, res) => {
    if (!(await module.handle(req, res, new URL(req.url, "http://x").pathname))) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/api/payment`;
const call = async (pathName, { body, customer = "kunde-1", admin = false, method, headers = {}, ip } = {}) => {
    // Bestellung: AGB und sofortiger Beginn bestätigt, außer der Test lässt es weg (noConsent)
    if (pathName === "/start" && body && typeof body === "object") {
        const { noConsent, ...rest } = body;
        body = noConsent ? rest : { acceptTerms: true, earlyStart: true, ...rest };
    }
    if (ip) headers = { ...headers, "x-test-ip": ip };
    const response = await fetch(base + pathName, {
        method: method ?? (body !== undefined ? "POST" : "GET"),
        redirect: "manual",
        headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(customer ? { "x-test-customer": customer } : {}), ...(admin ? { "x-test-admin": "1" } : {}), ...headers },
        body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined
    });
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("application/pdf")) return { status: response.status, pdf: Buffer.from(await response.arrayBuffer()), type };
    if (type.includes("application/xml")) return { status: response.status, xml: await response.text(), type, disposition: response.headers.get("content-disposition") };
    return { status: response.status, location: response.headers.get("location"), body: await response.json().catch(() => null) };
};

// Einstellungen und Prüfungen beim Anlegen
const config = await call("/config");
const notLoggedIn = await call("/start", { body: { months: 3, method: "paypal" }, customer: null });
const tooMany = await call("/start", { body: { months: 25, method: "paypal" } });
const zero = await call("/start", { body: { months: 0, method: "paypal" } });
const fraction = await call("/start", { body: { months: 1.5, method: "paypal" } });
const unknownMethod = await call("/start", { body: { months: 1, method: "bitcoin" } });
const crossSite = await call("/start", { body: { months: 1, method: "paypal" }, headers: { "sec-fetch-site": "cross-site" } });

// Überweisung
const bank = await call("/start", { body: { months: 3, method: "bank" } });
const mineBank = await call("/mine");
const foreignMine = await call("/mine", { customer: "kunde-2" });
const notAdminList = await call("/admin/list");
const adminList = await call("/admin/list", { admin: true });
const confirm1 = await call("/admin/confirm", { body: { id: bank.body.id }, admin: true });
const confirm2 = await call("/admin/confirm", { body: { id: bank.body.id }, admin: true });
const paidAfterBank = paid.length;
const bank2 = await call("/start", { body: { months: 1, method: "bank" } });
const foreignCancel = await call("/cancel", { body: { id: bank2.body.id }, customer: "kunde-2" });
const ownCancel = await call("/cancel", { body: { id: bank2.body.id } });
const bank3 = await call("/start", { body: { months: 2, method: "bank" } });
const reject = await call("/admin/reject", { body: { id: bank3.body.id }, admin: true });
const notAdminConfirm = await call("/admin/confirm", { body: { id: bank3.body.id } });

// PayPal
const pp = await call("/start", { body: { months: 6, method: "paypal" } });
const ppOrder = paypalOrders.get("ORDER1");
const ppReturn = await call(`/return/paypal?pid=${pp.body.id}&token=ORDER1`);
const ppReturnAgain = await call(`/return/paypal?pid=${pp.body.id}&token=ORDER1`);
const paidAfterPayPal = paid.length;
const ppWrongToken = await call("/start", { body: { months: 1, method: "paypal" } });
const wrongTokenReturn = await call(`/return/paypal?pid=${ppWrongToken.body.id}&token=ORDER1`);
const ppCheat = await call("/start", { body: { months: 12, method: "paypal" } });
paypalCaptureAmount = { currency_code: "EUR", value: "0.01" };
const cheatReturn = await call(`/return/paypal?pid=${ppCheat.body.id}&token=ORDER3`);
paypalCaptureAmount = null;
const paidAfterCheat = paid.length;
const ppCancel = await call("/start", { body: { months: 1, method: "paypal" } });
const cancelReturn = await call(`/return/cancel?pid=${ppCancel.body.id}`);

// PayPal-Webhook (Tab geschlossen): gefälscht -> abgelehnt, echt -> freigeschaltet
const ppHook = await call("/start", { body: { months: 2, method: "paypal" } });
const hookOrder = [...paypalOrders.keys()].at(-1);
const hookEvent = { event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "CAP-X", custom_id: ppHook.body.id, amount: { currency_code: "EUR", value: "4.00" } } };
paypalVerify = "FAILURE";
const fakeHook = await call("/webhook/paypal", { body: hookEvent, customer: null });
paypalVerify = "SUCCESS";
const realHook = await call("/webhook/paypal", { body: hookEvent, customer: null });
const hookReturn = await call(`/return/paypal?pid=${ppHook.body.id}&token=${hookOrder}`);
const paidAfterHook = paid.length;

// Karte ohne Stripe -> PayPal-Gastzahlung
const noStripe = makeModule({ stripe: null });
const noStripeConfig = noStripe.config();

// Stripe
const card = await call("/start", { body: { months: 4, method: "card" } });
const session = stripeSessions.get("cs_test_1");
const unpaidReturn = await call(`/return/stripe?pid=${card.body.id}&session_id=cs_test_1`);
session.payment_status = "paid";
const paidReturn = await call(`/return/stripe?pid=${card.body.id}&session_id=cs_test_1`);
const paidAfterStripe = paid.length;

// Stripe-Webhook mit Signatur
const card2 = await call("/start", { body: { months: 1, method: "card" } });
const stripeEvent = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_test_2", payment_status: "paid", client_reference_id: card2.body.id, amount_total: 200, currency: "eur" } } });
const sign = (payload, secret = "whsec_test", time = Math.floor(Date.now() / 1000)) => `t=${time},v1=${crypto.createHmac("sha256", secret).update(`${time}.${payload}`).digest("hex")}`;
const badSig = await call("/webhook/stripe", { body: stripeEvent, customer: null, headers: { "stripe-signature": sign(stripeEvent, "falsch") } });
const oldSig = await call("/webhook/stripe", { body: stripeEvent, customer: null, headers: { "stripe-signature": sign(stripeEvent, "whsec_test", Math.floor(Date.now() / 1000) - 3600) } });
const goodSig = await call("/webhook/stripe", { body: stripeEvent, customer: null, headers: { "stripe-signature": sign(stripeEvent) } });
const goodAgain = await call("/webhook/stripe", { body: stripeEvent, customer: null, headers: { "stripe-signature": sign(stripeEvent) } });
const paidAfterStripeHook = paid.length;

// Gleichzeitig Rückkehr und Webhook -> genau einmal
const race = await call("/start", { body: { months: 1, method: "paypal" } });
const raceOrder = [...paypalOrders.keys()].at(-1);
const raceEvent = { event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "CAP-R", custom_id: race.body.id, amount: { currency_code: "EUR", value: "2.00" } } };
const paidBeforeRace = paid.length;
await Promise.all([call(`/return/paypal?pid=${race.body.id}&token=${raceOrder}`), call("/webhook/paypal", { body: raceEvent, customer: null }), call(`/return/paypal?pid=${race.body.id}&token=${raceOrder}`)]);
const raceCount = paid.length - paidBeforeRace;

// Rechnungen
const minePaid = (await call("/mine")).body.payments.filter(payment => payment.status === "paid");
const invoiceNumbers = minePaid.map(payment => payment.invoiceNumber).filter(Boolean).sort();
const ownInvoice = await call(`/invoice?id=${pp.body.id}`);
const foreignInvoice = await call(`/invoice?id=${pp.body.id}`, { customer: "kunde-2" });
const adminInvoice = await call(`/admin/invoice?id=${pp.body.id}`, { admin: true });
const notAdminInvoice = await call(`/admin/invoice?id=${pp.body.id}`, { customer: "kunde-2" });
const paidEvents = eventDetails.filter(event => event.type === "paid");
const invoiceFiles = (await fs.readdir(path.join(tempDir, "invoices", String(new Date().getFullYear())))).sort();
const pdfText = ownInvoice.pdf?.toString("latin1") ?? "";
const paidAtInvoices = paid.length;

// Bestellen: Zustimmungen, Rechnungsadresse (Pflicht über 250 €)
const noTerms = await call("/start", { body: { months: 1, method: "paypal", earlyStart: true, noConsent: true } });
const noEarly = await call("/start", { body: { months: 1, method: "paypal", acceptTerms: true, noConsent: true } });
const configNew = (await call("/config")).body;
const bigModule = makeModule({ maxMonths: 200 });
const bigServer = http.createServer(async (req, res) => { if (!(await bigModule.handle(req, res, new URL(req.url, "http://x").pathname))) { res.writeHead(404); res.end(); } });
await new Promise(resolve => bigServer.listen(0, "127.0.0.1", resolve));
const bigCall = (body) => fetch(`http://127.0.0.1:${bigServer.address().port}/api/payment/start`, { method: "POST", headers: { "content-type": "application/json", "x-test-customer": "kunde-1" }, body: JSON.stringify({ acceptTerms: true, earlyStart: true, ...body }) }).then(async response => ({ status: response.status, body: await response.json() }));
const big125 = await bigCall({ months: 125, method: "bank" });          // 250,00 € -> ohne Anschrift erlaubt
const big126 = await bigCall({ months: 126, method: "bank" });          // 252,00 € -> Anschrift Pflicht
const big126Address = await bigCall({ months: 126, method: "bank", billing: { name: "Erika Muster", street: "Weg 2", zip: "54321", city: "Ort" } });
bigServer.close();
const badZip = await call("/start", { body: { months: 1, method: "bank", billing: { name: "A", zip: "1234x", city: "Ort" } } });
const badCountry = await call("/start", { body: { months: 1, method: "bank", billing: { name: "A", country: "Deutschland" } } });
const tooLong = await call("/start", { body: { months: 1, method: "bank", billing: { name: "x".repeat(81) } } });

// Mit Rechnungsadresse per Überweisung -> XRechnung; ohne Adresse (PayPal oben) -> EN 16931
const withAddress = await call("/start", { body: { months: 2, method: "bank", billing: { name: "Erika Mustermann", company: "Muster & Söhne <GmbH>", street: "Musterweg 7", zip: "54321", city: "Beispielstadt", vatId: "DE123456789" } } });
await call("/admin/confirm", { body: { id: withAddress.body.id }, admin: true });
const mineAfterAddress = await call("/mine");
const addrPayment = mineAfterAddress.body.payments.find(payment => payment.id === withAddress.body.id);
const addrXml = await call(`/invoice?id=${withAddress.body.id}&format=xml`);
const addrPdf = await call(`/invoice?id=${withAddress.body.id}`);
const ppXml = await call(`/invoice?id=${pp.body.id}&format=xml`);
const foreignXml = await call(`/invoice?id=${pp.body.id}&format=xml`, { customer: "kunde-2" });
const adminXml = await call(`/admin/invoice?id=${pp.body.id}&format=xml`, { admin: true });
const addrEvent = eventDetails.filter(event => event.type === "paid").at(-1);
const xmlFiles = (await fs.readdir(path.join(tempDir, "invoices", String(new Date().getFullYear())))).filter(name => name.endsWith(".xml"));
const previewXml = module.invoicePreview("xml").toString("utf-8");
const checkAll = module.eInvoiceCheck();
const checkMissing = makeModule({ invoice: { invoiceDir: path.join(tempDir, "inv2"), seller: () => ({ name: "X", city: "Ort", email: "a@b.de" }), vatRate: () => 0 } }).eInvoiceCheck();

// Zahlen in der E-Rechnung prüfen (Regeln aus EN 16931: Summen, Steuer, offener Betrag)
const pick = (xml, tag) => [...xml.matchAll(new RegExp(`<cbc:${tag}[^>]*>([^<]*)</cbc:${tag}>`, "g"))].map(match => match[1]);
const xmlRules = xml => {
    const num = tag => Number(pick(xml, tag)[0]);
    const taxAmounts = pick(xml, "TaxAmount").map(Number);
    return num("TaxInclusiveAmount") === Math.round((num("TaxExclusiveAmount") + taxAmounts[0]) * 100) / 100
        && num("PayableAmount") === Math.round((num("TaxInclusiveAmount") - num("PrepaidAmount")) * 100) / 100
        && num("LineExtensionAmount") === num("TaxExclusiveAmount")
        && Math.abs(taxAmounts[0] - Math.round(num("TaxableAmount") * Number(pick(xml, "Percent")[0])) / 100) <= 0.01
        && pick(xml, "IssueDate")[0]?.match(/^\d{4}-\d{2}-\d{2}$/) !== null
        && pick(xml, "BuyerReference")[0]?.startsWith("BM-")
        && xml.includes("<cac:PaymentMeans>");
};
// Schema-Prüfung (UBL 2.1), wenn die XSD vorhanden ist: BM_UBL_XSD=/pfad/UBL-Invoice-2.1.xsd
let xsdResult = "übersprungen";
if (process.env.BM_UBL_XSD) {
    const files = [["adresse.xml", addrXml.xml], ["paypal.xml", ppXml.xml], ["muster.xml", previewXml]];
    try {
        for (const [name, xml] of files) await fs.writeFile(path.join(tempDir, name), xml);
        execFileSync("xmllint", ["--noout", "--schema", process.env.BM_UBL_XSD, ...files.map(([name]) => path.join(tempDir, name))], { stdio: "pipe" });
        xsdResult = "gültig";
    } catch (error) {
        xsdResult = `ungültig: ${error.stderr?.toString() ?? error.message}`;
    }
}

// Widerruf (§ 356a BGB): ohne Anmeldung, zuordnen, Eingangsbestätigung über onEvent, begrenzt
const wNoName = await call("/withdraw", { body: { name: "", contract: "BM-X", email: "a@b.de" }, customer: null });
const wNoMail = await call("/withdraw", { body: { name: "A", contract: "BM-X", email: "kein" }, customer: null });
const ppReference = minePaid.find(payment => payment.id === pp.body.id)?.reference;
const wOk = await call("/withdraw", { body: { name: "Jörg Muster", contract: `Bestellung ${ppReference.toLowerCase()} vom Dezember`, email: "JOERG@example.de", reason: "soll ignoriert werden" }, customer: null, ip: "10.0.0.1" });
const wForeign = await call("/withdraw", { body: { name: "Fremd", contract: ppReference, email: "fremd@example.de" }, customer: null, ip: "10.0.0.2" });
const wEvent = eventDetails.filter(event => event.type === "withdrawal");
const mineWithdrawn = (await call("/mine")).body.payments.find(payment => payment.id === pp.body.id);
const wListNotAdmin = await call("/admin/withdrawals");
const wList = await call("/admin/withdrawals", { admin: true });
const wDone = await call("/admin/withdrawal-done", { body: { id: wOk.body?.withdrawal ? wList.body.withdrawals.find(item => item.name === "Jörg Muster").id : "" }, admin: true });
const wListAfter = await call("/admin/withdrawals", { admin: true });
const limited = [];
for (let index = 0; index < 6; index++) limited.push((await call("/withdraw", { body: { name: "Spam", contract: "x", email: "s@example.de" }, customer: null, ip: "10.9.9.9" })).status);
const crossWithdraw = await call("/withdraw", { body: { name: "A", contract: "x", email: "a@b.de" }, customer: null, headers: { "sec-fetch-site": "cross-site" }, ip: "10.0.0.3" });

// Käufer kommt nach PayPal/Karte nicht zurück: Nachfragen beim Anbieter (beim Öffnen des Kontos, Aufräumen, Admin)
const paidBeforeReconcile = paid.length;
const lostPayPal = await call("/start", { body: { months: 2, method: "paypal" }, customer: "kunde-2" });
const lostOrder = new URL(lostPayPal.body.redirectUrl).searchParams.get("token");
const mineStillOpen = (await call("/mine", { customer: "kunde-2" })).body.payments.find(payment => payment.id === lostPayPal.body.id);
paypalStatus.set(lostOrder, "APPROVED");
const mineTooSoon = (await call("/mine", { customer: "kunde-2" })).body.payments.find(payment => payment.id === lostPayPal.body.id);
const adminCheckForeign = await call("/admin/check", { body: { id: lostPayPal.body.id } });
const adminCheck = await call("/admin/check", { body: { id: lostPayPal.body.id }, admin: true });
const adminCheckAgain = await call("/admin/check", { body: { id: lostPayPal.body.id }, admin: true });
const lostStripe = await call("/start", { body: { months: 1, method: "card" }, customer: "kunde-2" });
const lostSessionId = new URL(lostStripe.body.redirectUrl).pathname.split("/").pop();
stripeSessions.get(lostSessionId).payment_status = "paid";
const abandoned = await call("/start", { body: { months: 1, method: "paypal" }, customer: "kunde-2" });
const abandonedOrder = new URL(abandoned.body.redirectUrl).searchParams.get("token");
paypalStatus.set(abandonedOrder, "VOIDED");
const reconcileFresh = await module.reconcileOpen();            // jünger als 2 Minuten: noch nicht
const realNow = module.now;
module.now = () => realNow() + 3 * 60 * 1000;
const reconcileAll = await module.reconcileOpen();
module.now = realNow;
const afterReconcile = (await call("/mine", { customer: "kunde-2" })).body.payments;
const stripeAfter = afterReconcile.find(payment => payment.id === lostStripe.body.id);
const abandonedAfter = afterReconcile.find(payment => payment.id === abandoned.body.id);
const reconcilePaid = paid.length - paidBeforeReconcile;

// Testbetrieb: Sandbox aktiv -> Hinweis, TEST-Rechnung; nach dem Umschalten auf Live läuft die Sandbox-Zahlung
// mit den Sandbox-Zugangsdaten zu Ende (eigene Adresse sandbox.paypal.test)
const sandboxModule = makeModule({
    paypal: { clientId: "sb", secret: "sb-secret", mode: "sandbox", webhookId: "WH-SB", baseUrl: "https://sandbox.paypal.test" },
    paypalModes: { live: { clientId: "id", secret: "secret", mode: "live", webhookId: "WH1", baseUrl: "https://paypal.test" } },
    stripe: null
});
const sandboxServer = http.createServer(async (req, res) => { if (!(await sandboxModule.handle(req, res, new URL(req.url, "http://x").pathname))) { res.writeHead(404); res.end(); } });
await new Promise(resolve => sandboxServer.listen(0, "127.0.0.1", resolve));
const sandboxBase = `http://127.0.0.1:${sandboxServer.address().port}/api/payment`;
const sandboxCall = async (pathName, { body, customer = "kunde-2", admin = false } = {}) => {
    const response = await fetch(sandboxBase + pathName, {
        method: body !== undefined ? "POST" : "GET", redirect: "manual",
        headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), "x-test-customer": customer, ...(admin ? { "x-test-admin": "1" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    return { status: response.status, location: response.headers.get("location"), body: await response.json().catch(() => null) };
};
const sandboxConfig = await sandboxCall("/config");
const sandboxStart = await sandboxCall("/start", { body: { months: 1, method: "paypal", acceptTerms: true, earlyStart: true } });
sandboxServer.close();
// Umschalten auf Live: neues Modul (wie nach dem Speichern im Adminbereich), Sandbox bleibt als zweiter Satz
const liveModule = makeModule({
    paypal: { clientId: "id", secret: "secret", mode: "live", webhookId: "WH1", baseUrl: "https://paypal.test" },
    paypalModes: { sandbox: { clientId: "sb", secret: "sb-secret", mode: "sandbox", webhookId: "WH-SB", baseUrl: "https://sandbox.paypal.test" } },
    stripe: null
});
const sandboxOrder = new URL(sandboxStart.body.redirectUrl).searchParams.get("token");
const callsBeforeReturn = calls.length;
const liveReturn = await liveModule.returnPayPal(new URL(`https://app.test/api/payment/return/paypal?pid=${sandboxStart.body.id}&token=${sandboxOrder}`), {});
const returnHosts = calls.slice(callsBeforeReturn).map(item => item.host);
const sandboxPaid = await liveModule.store.get(sandboxStart.body.id);
const liveConfig = liveModule.config();

server.close();

// Mail mit Anhang
const attachmentMail = new Mailer({ host: "", from: "Bewerbungsmanager <app@example.de>" }).build({ to: "a@b.de", subject: "Rechnung", text: "Hallo", attachments: [{ filename: "RE-2026-00001.pdf", content: Buffer.from("%PDF-1.4 TEST"), contentType: "application/pdf" }] });

// ---------- Laufzeit im Konto verlängern ----------
let clock = Date.parse("2027-01-31T10:00:00Z");
const mails = [];
const handler = new AccountHandler({ dataDir: path.join(tempDir, "data"), userStore: new UserStore(tempDir), now: () => clock, mailer: { send: async mail => { mails.push(mail); return { sent: true }; } } });
const account = await handler.accounts.create("kunde@example.de");
const period = await handler.extendPaid({ customerId: account.id, months: 1, amountCents: 200, currency: "EUR", reference: "BM-TEST01" });
const first = (await handler.accounts.get(account.id)).paidUntil;
await handler.extendPaid({ customerId: account.id, months: 3, amountCents: 600, currency: "EUR", reference: "BM-TEST02" });
const second = (await handler.accounts.get(account.id)).paidUntil;
await handler.accounts.update(account.id, data => { data.paidUntil = "2026-12-01T00:00:00.000Z"; data.paymentNotice = { paidUntil: data.paidUntil, sent: 1 }; });
await handler.extendPaid({ customerId: account.id, months: 2, amountCents: 400, currency: "EUR", reference: "BM-TEST03" });
const fromNow = await handler.accounts.get(account.id);
const envBefore = { INVOICE_COPY_EMAIL: process.env.INVOICE_COPY_EMAIL, APP_URL: process.env.APP_URL, LEGAL_EMAIL: process.env.LEGAL_EMAIL };
process.env.INVOICE_COPY_EMAIL = "buchhaltung@example.de";
process.env.APP_URL = "https://bewerbung.example.de";
const repoDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
handler.legal = new LegalHandler(repoDir, { LEGAL_NAME: "Jörg Muster", LEGAL_STREET: "Weg 1", LEGAL_CITY: "12345 Ort", LEGAL_EMAIL: "kontakt@example.de", APP_URL: "https://bewerbung.example.de", INVOICE_VAT_RATE: "19" });
await handler.paymentEvent("paid", { customerEmail: "kunde@example.de", currency: "EUR", amountCents: 600, months: 3, reference: "BM-TEST04", method: "paypal", createdAt: "2027-01-31T09:00:00Z", consent: { terms: true, earlyStart: true, at: "2027-01-31T09:00:00Z" } }, { invoice: { number: "RE-2027-00001", pdf: Buffer.from("%PDF"), xml: Buffer.from("<Invoice/>"), xrechnung: false, missing: ["PLZ und Ort des Kunden"] }, period: { periodEnd: "2027-05-28T10:00:00.000Z" } });
const paidMail = mails.find(mail => mail.to === "kunde@example.de" && mail.subject.includes("RE-2027-00001"));
const copyMail = mails.find(mail => mail.to === "buchhaltung@example.de" && mail.subject.includes("RE-2027-00001"));
await handler.paymentEvent("bank-pending", { customerEmail: "kunde@example.de", currency: "EUR", amountCents: 600, months: 3, reference: "BM-ABC", method: "bank", createdAt: "2027-01-31T09:00:00Z", consent: { terms: true, earlyStart: true, at: "2027-01-31T09:00:00Z" } }, { bank: { holder: "Jörg Muster", iban: "DE89 3704", bic: "", purpose: "Bewerbungsmanager kunde@example.de BM-ABC" } });
const bankMail = mails.at(-1);
await handler.paymentEvent("withdrawal", null, { withdrawal: { name: "Max", contract: "BM-ABC123", email: "max@example.de", createdAt: "2027-02-03T14:05:09.000Z", emailMatches: false } });
const withdrawalMail = mails.find(mail => mail.to === "max@example.de");
const withdrawalOwner = mails.find(mail => mail.to === "buchhaltung@example.de" && mail.subject.includes("Widerruf"));
const agbText = await handler.legal.text("agb");
const widerrufHtml = await handler.legal.render("widerruf");
for (const [key, value] of Object.entries(envBefore)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
await fs.rm(tempDir, { recursive: true, force: true });

const day = iso => iso?.slice(0, 10);
// Rechnungs-PDF: Umbruch, damit lange Texte (Firma, Leistung, Zur Rechnung) nicht in die Nachbarspalte laufen
const wrapLong = InvoicePdf.wrap("Kündigung - Erstattung für 9 nicht genutzte Monate (je halber Monatspreis)", 9, 234);
const wrapCompany = InvoicePdf.wrap("Mustermann Consulting und Personalvermittlung GmbH & Co. KG Niederlassung Emsland", 11, 260);
const wrapWord = InvoicePdf.wrap("Donaudampfschifffahrtsgesellschaftskapitänsmütze", 10, 80);
const wrapOk = wrapLong.length === 2 && wrapLong.every(line => InvoicePdf.textWidth(line, 9) <= 234) && wrapCompany.length === 2
    && wrapCompany.every(line => InvoicePdf.textWidth(line, 11) <= 260) && wrapWord.length === 1 && wrapWord[0].endsWith("…") && InvoicePdf.textWidth(wrapWord[0], 10) <= 80;

const checks = [
    ["Rechnungs-PDF: lange Texte werden umgebrochen und bleiben in ihrer Spalte (keine Überlappung im Kopf)", wrapOk],
    ["Testbetrieb: Kunden sehen den Hinweis (Sandbox), Live nicht", sandboxConfig.body?.testMode?.paypal === true && liveConfig.testMode.paypal === false],
    ["Umschalten: Sandbox-Zahlung läuft nach dem Wechsel auf Live mit den Sandbox-Zugangsdaten zu Ende", /zahlung=ok/.test(liveReturn) && sandboxPaid.status === "paid" && sandboxPaid.providerMode === "sandbox" && returnHosts.length > 0 && returnHosts.every(host => host === "sandbox.paypal.test")],
    ["Testzahlung: Rechnung TEST-<Jahr>-00001, echte Nummern unberührt", /^TEST-\d{4}-00001$/.test(sandboxPaid.invoice?.number ?? "")],
    ["Käufer nicht zurück: Konto öffnen fragt bei PayPal nach, freigeschaltet erst bei Zahlung, höchstens alle 30 s", mineStillOpen?.status === "redirected" && mineTooSoon?.status === "redirected"],
    ["Admin: 'Beim Anbieter prüfen' nur für den Admin, schaltet bezahlte PayPal-Zahlung frei (einmal)", adminCheckForeign.status === 404 && adminCheck.body?.status === "paid" && adminCheckAgain.body?.status === "paid"],
    ["Aufräumen: Karte bezahlt -> frei, PayPal abgebrochen -> abgebrochen, junge Zahlungen noch nicht", reconcileFresh.checked === 0 && reconcileAll.paid === 1 && reconcileAll.cancelled === 1 && stripeAfter?.status === "paid" && abandonedAfter?.status === "cancelled" && reconcilePaid === 2],
    ["Einstellungen: 2 Euro je Monat, 1-24 Monate, alle drei Zahlungsarten", config.body.priceCentsPerMonth === 200 && config.body.minMonths === 1 && config.body.maxMonths === 24 && config.body.methods.paypal && config.body.methods.card && config.body.methods.bank && config.body.methods.cardVia === "stripe"],
    ["Anlegen: nur angemeldet, nur 1-24 ganze Monate, nur bekannte Zahlungsarten, nur eigene Seite", notLoggedIn.status === 401 && tooMany.status === 400 && zero.status === 400 && fraction.status === 400 && unknownMethod.status === 400 && crossSite.status === 403],

    ["Überweisung: Betrag 3 x 2 Euro, Verwendungszweck mit Programm, Benutzer und Kennung", bank.status === 200 && bank.body.bank.amount === "6.00" && bank.body.bank.purpose.startsWith("Bewerbungsmanager joerg@example.de BM-") && /^BM-[A-Z0-9]{6}$/.test(bank.body.payment.reference)],
    ["Überweisung: IBAN lesbar, GiroCode-Daten (EPC) vollständig", bank.body.bank.iban === "DE89 3704 0044 0532 0130 00" && bank.body.bank.epcQr.split("\n")[0] === "BCD" && bank.body.bank.epcQr.includes("EUR6.00") && bank.body.bank.epcQr.includes("DE89370400440532013000")],
    ["Überweisung: offen in der eigenen Liste, nicht bei anderen; Mail-Ereignis", mineBank.body.payments[0]?.status === "pending" && Boolean(mineBank.body.payments[0]?.bank) && foreignMine.body.payments.length === 0 && events.some(event => event.type === "bank-pending" && event.id === bank.body.id)],
    ["Überweisung: Admin-Liste nur für den Admin", notAdminList.status === 404 && adminList.body.payments.some(payment => payment.id === bank.body.id && payment.customerEmail === "joerg@example.de")],
    ["Überweisung: Admin bestätigt -> genau einmal freigeschaltet (3 Monate)", confirm1.status === 200 && confirm2.body.already === true && paidAfterBank === 1 && paid[0].months === 3 && paid[0].customerId === "kunde-1" && paid[0].amountCents === 600],
    ["Überweisung: zurückziehen nur selbst; Ablehnen; Bestätigen nur Admin", foreignCancel.status === 404 && ownCancel.status === 200 && reject.status === 200 && notAdminConfirm.status === 404 && events.some(event => event.type === "rejected")],

    ["PayPal: Bestellung mit Betrag 6 x 2 Euro, Zahlungs-Id und Beschreibung mit Programm und Benutzer", pp.body.redirectUrl === "https://paypal.test/checkoutnow?token=ORDER1" && ppOrder.purchase_units[0].amount.value === "12.00" && ppOrder.purchase_units[0].custom_id === pp.body.id && ppOrder.purchase_units[0].description.includes("Bewerbungsmanager") && ppOrder.purchase_units[0].description.includes("joerg@example.de") && ppOrder.payment_source.paypal.experience_context.return_url.startsWith("https://app.test/api/payment/return/paypal")],
    ["PayPal: Rückkehr bucht ab, schaltet frei, zurück ins Programm (Hash-Route bleibt)", ppReturn.status === 303 && ppReturn.location === "https://app.test/?zahlung=ok#/konto" && paid[1]?.months === 6 && paid[1]?.method === "paypal"],
    ["PayPal: zweite Rückkehr schaltet nicht noch einmal frei", ppReturnAgain.location.includes("zahlung=ok") && paidAfterPayPal === 2],
    ["PayPal: fremde Bestellung (anderer token) abgelehnt", wrongTokenReturn.location.includes("zahlung=fehler")],
    ["PayPal: falscher Betrag beim Abbuchen -> keine Freischaltung", cheatReturn.location.includes("zahlung=fehler") && paidAfterCheat === 2],
    ["PayPal: abgebrochen", cancelReturn.location === "https://app.test/?zahlung=abgebrochen#/konto"],
    ["PayPal-Webhook: gefälschte Nachricht abgelehnt, echte schaltet frei, Rückkehr danach doppelt nicht", fakeHook.status === 400 && realHook.status === 200 && hookReturn.location.includes("zahlung=ok") && paidAfterHook === 3],
    ["Karte ohne Stripe: über PayPal als Gast", noStripeConfig.methods.card === true && noStripeConfig.methods.cardVia === "paypal"],

    ["Stripe: Sitzung mit 4 x 2 Euro und Zahlungs-Id", card.body.redirectUrl === "https://stripe.test/pay/cs_test_1" && session.params.get("line_items[0][price_data][unit_amount]") === "800" && session.params.get("client_reference_id") === card.body.id && session.params.get("line_items[0][price_data][product_data][name]").includes("joerg@example.de")],
    ["Stripe: ohne Bezahlung keine Freischaltung, bezahlt -> frei", unpaidReturn.location.includes("zahlung=fehler") && paidReturn.location.includes("zahlung=ok") && paidAfterStripe === 4 && paid[3].months === 4],
    ["Stripe-Webhook: falsche oder alte Signatur abgelehnt, richtige schaltet einmal frei", badSig.status === 400 && oldSig.status === 400 && goodSig.status === 200 && goodAgain.status === 200 && paidAfterStripeHook === 5],
    ["Gleichzeitig Rückkehr und Webhook: genau eine Freischaltung", raceCount === 1],
    ["Stripe-Formular: verschachtelte Werte richtig kodiert", StripeProvider.form({ a: { 0: { b: "x y" } } }) === "a%5B0%5D%5Bb%5D=x%20y"],

    ["Rechnung: je bezahlter Zahlung genau eine, fortlaufend nummeriert ohne Lücke", invoiceNumbers.length === minePaid.length && paidEvents.length === minePaid.length && invoiceFiles.filter(name => name.endsWith(".pdf")).length === paidAtInvoices && /^RE-\d{4}-00001$/.test([...invoiceFiles].sort()[0].replace(".pdf", "")) && invoiceFiles.filter(name => name.endsWith(".pdf")).every((name, index, all) => name === `RE-${new Date().getFullYear()}-${String(index + 1).padStart(5, "0")}.pdf`)],
    ["Rechnung: Kunde lädt eigene als PDF, fremde nicht; Admin über eigene Route, andere nicht", ownInvoice.status === 200 && pdfText.startsWith("%PDF-1.4") && foreignInvoice.status === 404 && adminInvoice.status === 200 && notAdminInvoice.status === 404],
    ["Rechnung: Inhalt mit Nummer, Kennung, Brutto 12,00, Netto 10,08, USt 19 % 1,92, Leistungszeitraum", pdfText.includes("Rechnungsnummer") && pdfText.includes("10,08 \x80") && pdfText.includes("1,92 \x80") && pdfText.includes("12,00 \x80") && pdfText.includes("Umsatzsteuer 19 %") && pdfText.includes("10.12.2026 - 10.03.2027") && pdfText.includes(pp.body.payment?.reference ?? "BM-")],
    ["Rechnung: Ereignis 'paid' liefert PDF und E-Rechnung für die Mail", paidEvents.filter(event => event.details.invoice?.pdf && event.details.invoice?.xml).length === paidAtInvoices],
    ["Mail: Anhang als multipart/mixed mit PDF", attachmentMail.includes("Content-Type: multipart/mixed") && attachmentMail.includes('filename="RE-2026-00001.pdf"') && attachmentMail.includes(Buffer.from("%PDF-1.4 TEST").toString("base64"))],
    ["Konto: 1 Monat ab heute (31.01. -> 28.02.), Leistungszeitraum für die Rechnung", day(first) === "2027-02-28" && day(period.periodStart) === "2027-01-31" && day(period.periodEnd) === "2027-02-28"],
    ["Konto: weitere 3 Monate ab Ende der bezahlten Zeit", day(second) === "2027-05-28"],
    ["Konto: abgelaufen -> ab heute, Erinnerungen zurückgesetzt", day(fromNow.paidUntil) === "2027-03-31" && fromNow.paymentNotice === null],
    ["Konto: Bestätigungsmail mit Rechnung im Anhang und Laufzeit", paidMail?.subject.includes("Rechnung RE-2027-00001") && paidMail.attachments?.[0]?.filename === "RE-2027-00001.pdf" && paidMail.text.includes("bezahlt bis zum 28. Mai 2027")],
    ["Konto: Mail mit Bankdaten bei Überweisung", mails.some(mail => mail.subject.includes("Überweisung für 3 Monate") && mail.text.includes("Verwendungszweck: Bewerbungsmanager kunde@example.de BM-ABC"))],

    ["Bestellen: ohne AGB oder ohne Zustimmung zum sofortigen Beginn keine Zahlung", noTerms.status === 400 && /AGB/.test(noTerms.body.error) && noEarly.status === 400 && /sofort/.test(noEarly.body.error)],
    ["Bestellen: Einstellungen nennen Steuersatz, 250-€-Grenze und Links zu AGB/Widerruf", configNew.vatRate === 19 && configNew.addressRequiredAboveCents === 25000 && configNew.links.terms === "#/agb" && configNew.links.withdraw === "#/widerrufen"],
    ["Bestellen: bis 250 € ohne Anschrift, darüber nur mit vollständiger Rechnungsadresse", big125.status === 200 && big126.status === 400 && /250/.test(big126.body.error) && big126Address.status === 200],
    ["Rechnungsadresse: PLZ, Land und Länge geprüft", badZip.status === 400 && badCountry.status === 400 && tooLong.status === 400],
    ["Rechnungsadresse: zuletzt verwendete wird vorgeschlagen", mineAfterAddress.body.billing?.city === "Beispielstadt" && mineAfterAddress.body.billing?.country === "DE"],
    ["E-Rechnung: zu jeder Rechnung eine XML-Datei, Kunde lädt eigene, fremde nicht, Admin über eigene Route", xmlFiles.length === invoiceFiles.filter(name => name.endsWith(".pdf")).length + 1 && addrPayment?.eInvoice === true && ppXml.status === 200 && ppXml.disposition?.includes(".xml") && foreignXml.status === 404 && adminXml.status === 200],
    ["E-Rechnung: mit Anschrift XRechnung 3.0, ohne Anschrift EN 16931", addrXml.xml?.includes(`<cbc:CustomizationID>${EInvoiceXml.XRECHNUNG}</cbc:CustomizationID>`) && ppXml.xml?.includes(`<cbc:CustomizationID>${EInvoiceXml.EN16931}</cbc:CustomizationID>`) && addrEvent.details.invoice.xrechnung === true],
    ["E-Rechnung: Inhalt (Nummer, Käufer mit PLZ/Ort und USt-IdNr., Verkäufer mit Steuernummer und Telefon, SEPA mit IBAN, Leistungszeitraum)", addrXml.xml.includes(`<cbc:ID>${addrPayment.invoiceNumber}</cbc:ID>`) && addrXml.xml.includes("<cbc:PostalZone>54321</cbc:PostalZone>") && addrXml.xml.includes("Muster &amp; Söhne &lt;GmbH&gt;") && addrXml.xml.includes("<cbc:CompanyID>DE123456789</cbc:CompanyID>") && addrXml.xml.includes("<cbc:ID>FC</cbc:ID>") && addrXml.xml.includes("<cbc:Telephone>+49 123 456789</cbc:Telephone>") && addrXml.xml.includes(">58</cbc:PaymentMeansCode>") && addrXml.xml.includes("<cbc:ID>DE89370400440532013000</cbc:ID>") && addrXml.xml.includes("<cbc:StartDate>2026-12-10</cbc:StartDate>")],
    ["E-Rechnung: Summen stimmen (netto + Steuer = brutto, bezahlt, offen 0), Steuer 19 %", xmlRules(addrXml.xml) && xmlRules(ppXml.xml) && xmlRules(previewXml) && ppXml.xml.includes(">10.08</cbc:TaxableAmount>") && ppXml.xml.includes(">1.92</cbc:TaxAmount>") && ppXml.xml.includes(">0.00</cbc:PayableAmount>") && ppXml.xml.includes(">68</cbc:PaymentMeansCode>")],
    [`E-Rechnung: Schema UBL 2.1 (${xsdResult})`, xsdResult === "gültig" || xsdResult === "übersprungen"],
    ["E-Rechnung: Kleinunternehmer -> Steuerkategorie E mit Befreiungsgrund", (() => { const result = EInvoiceXml.build({ number: "RE-1", issued: new Date(), currency: "EUR", seller: { name: "A", taxId: "1" }, buyer: { email: "b@c.de" }, line: { name: "X" }, sums: { net: 600, tax: 0, gross: 600 }, rate: 0, paymentMeans: "paypal", paymentId: "BM-1" }); return result.xml.includes("<cbc:ID>E</cbc:ID>") && result.xml.includes("§ 19 UStG") && result.xml.includes(">0.00</cbc:TaxAmount>") && xmlRules(result.xml.replace("BM-1", "BM-1")) && result.xrechnung === false; })()],
    ["E-Rechnung: Prüfung nennt fehlende Angaben (Telefon, PLZ, Steuernummer)", checkAll.errors.length === 0 && checkAll.xrechnung.length === 0 && checkMissing.errors.some(text => text.includes("Steuernummer")) && checkMissing.xrechnung.some(text => text.includes("Telefon")) && checkMissing.xrechnung.some(text => text.includes("PLZ und Ort des Verkäufers"))],
    ["Rechnung (PDF): mit Rechnungsadresse des Kunden", addrPdf.pdf.toString("latin1").includes("Musterweg 7") && addrPdf.pdf.toString("latin1").includes("54321 Beispielstadt")],
    ["Bestellen: Zustimmungen mit Zeitpunkt an der Zahlung gespeichert", eventDetails.some(event => event.type === "bank-pending" && event.payment?.consent?.terms === true && event.payment?.consent?.earlyStart === true && Boolean(event.payment?.consent?.at))],

    ["Widerruf: Name, Vertrag und gültige E-Mail Pflicht", wNoName.status === 400 && wNoMail.status === 400],
    ["Widerruf: ohne Anmeldung, Eingang mit Zeitpunkt, Kennung erkannt und Zahlung zugeordnet, kein Grund gespeichert", wOk.status === 200 && Boolean(wOk.body.receivedAt) && wEvent[0]?.details.withdrawal.reference === ppReference && wEvent[0]?.payment?.id === pp.body.id && wEvent[0].details.withdrawal.emailMatches === true && !("reason" in wEvent[0].details.withdrawal)],
    ["Widerruf: beim Kunden vermerkt; fremde E-Mail nur zur Prüfung für den Admin", mineWithdrawn?.withdrawn === true && wForeign.status === 200 && wEvent[1]?.details.withdrawal.emailMatches === false],
    ["Widerruf: Liste nur für den Admin, mit Frist; als erledigt markieren", wListNotAdmin.status === 404 && wList.body.withdrawals.length === 2 && wList.body.withdrawals.every(item => item.inTime === true) && wDone.status === 200 && wListAfter.body.withdrawals.some(item => item.done)],
    ["Widerruf: höchstens 5 je IP und Stunde, nur von der eigenen Seite", limited.slice(0, 5).every(status => status === 200) && limited[5] === 429 && crossWithdraw.status === 403],

    ["Mail: Zahlung mit Rechnung (PDF + XML), Bestellbestätigung mit Zustimmungen, AGB und Widerrufsbelehrung im Anhang", paidMail?.attachments.map(item => item.filename).join(",") === "RE-2027-00001.pdf,RE-2027-00001.xml,AGB.txt,Widerrufsbelehrung.txt" && paidMail.text.includes("Bestellbestätigung") && paidMail.text.includes("vor Ablauf der Widerrufsfrist") && paidMail.text.includes("https://bewerbung.example.de/#/widerrufen") && paidMail.text.includes("inkl. 19 % Umsatzsteuer")],
    ["Mail: Kopie der Rechnung (PDF + XML) an den Betreiber mit Hinweis auf fehlende XRechnung-Angaben", copyMail?.attachments.length === 2 && copyMail.text.includes("PLZ und Ort des Kunden")],
    ["Mail: Überweisung ist zugleich Bestellbestätigung mit AGB im Anhang", bankMail.subject.startsWith("Bestellung und Überweisung") && bankMail.text.includes("Bestellbestätigung") && bankMail.attachments.some(item => item.filename === "AGB.txt")],
    ["Mail: Eingangsbestätigung des Widerrufs mit Inhalt, Datum und Uhrzeit; Hinweis an den Betreiber", withdrawalMail?.text.includes("3. Februar 2027 um 15:05:09") && withdrawalMail.text.includes("BM-ABC123") && withdrawalMail.text.includes("Max") && !/wirksam/i.test(withdrawalMail.text) && withdrawalOwner?.text.includes("Keine Zahlung automatisch zugeordnet")],
    ["Rechtstexte: AGB und Widerrufsbelehrung mit Angaben, Preis, Online-Widerruf; als Text ohne HTML", agbText.includes("2,00 € je Monat") && agbText.includes("19 %") && !agbText.includes("<") && !agbText.includes("{{") && widerrufHtml.includes("vierzehn Tagen") && widerrufHtml.includes("Widerruf") && widerrufHtml.includes("https://bewerbung.example.de/#/widerrufen") && widerrufHtml.includes("Muster-Widerrufsformular") && !widerrufHtml.includes("MUSTER - MUSS")]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
