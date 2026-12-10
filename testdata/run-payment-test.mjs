import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PaymentModule } from "../payment/server/PaymentModule.js";
import { StripeProvider } from "../payment/server/providers/StripeProvider.js";
import { AccountHandler } from "../server/account/AccountHandler.js";
import { UserStore } from "../server/UserStore.js";

// Prüft den Bezahlbaustein (payment/) mit nachgemachtem PayPal und Stripe: Betrag = Monate x 2 Euro,
// Betreff/Verwendungszweck mit Programm und Benutzer, Freischaltung genau einmal nach Bestätigung
// (Rückkehr, Webhook oder Admin bei Überweisung), Ablehnung falscher Beträge, fremder Bestellungen und
// gefälschter Nachrichten; dazu die Verlängerung der Laufzeit im Konto.

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-payment-"));
const calls = [];
const paypalOrders = new Map();
let paypalCaptureAmount = null;       // anderer Betrag beim Abbuchen (Angriffsfall)
let paypalVerify = "SUCCESS";
const stripeSessions = new Map();

// ---------- nachgemachte Anbieter ----------
async function fakeFetch(url, init = {}) {
    const target = new URL(url);
    const body = init.body ? String(init.body) : "";
    calls.push({ url: target.pathname, method: init.method ?? "GET", body, headers: init.headers ?? {} });
    const json = (status, data) => ({ ok: status < 400, status, json: async () => data });

    if (target.host === "paypal.test") {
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
            return json(200, { id: stored.id, payment_status: stored.payment_status, client_reference_id: stored.params.get("client_reference_id"), metadata: { paymentId: stored.params.get("metadata[paymentId]") }, amount_total: Number(stored.params.get("line_items[0][price_data][unit_amount]")), currency: stored.params.get("line_items[0][price_data][currency]") });
        }
    }
    return json(404, {});
}

// ---------- Baustein mit nachgemachtem Programm ----------
const paid = [];
const events = [];
const customers = { "kunde-1": { id: "kunde-1", name: "joerg@example.de", email: "joerg@example.de" }, "kunde-2": { id: "kunde-2", name: "anna@example.de", email: "anna@example.de" } };
const makeModule = (overrides = {}) => new PaymentModule({
    dataDir: tempDir,
    productName: "Bewerbungsmanager",
    referencePrefix: "BM",
    returnPath: "/#/konto",
    paypal: { clientId: "id", secret: "secret", mode: "sandbox", webhookId: "WH1", baseUrl: "https://paypal.test" },
    stripe: { secretKey: "sk_test", webhookSecret: "whsec_test", baseUrl: "https://stripe.test" },
    bank: { holder: "Jörg Muster", iban: "DE89 3704 0044 0532 0130 00", bic: "COBADEFFXXX", bankName: "Testbank" },
    getCustomer: async req => customers[req.headers["x-test-customer"]] ?? null,
    isAdmin: req => req.headers["x-test-admin"] === "1",
    baseUrl: () => "https://app.test",
    onPaid: async info => { paid.push(info); },
    onEvent: async (type, payment) => { events.push({ type, id: payment.id }); },
    fetch: fakeFetch,
    ...overrides
});
const module = makeModule();
const server = http.createServer(async (req, res) => {
    if (!(await module.handle(req, res, new URL(req.url, "http://x").pathname))) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/api/payment`;
const call = async (pathName, { body, customer = "kunde-1", admin = false, method, headers = {} } = {}) => {
    const response = await fetch(base + pathName, {
        method: method ?? (body !== undefined ? "POST" : "GET"),
        redirect: "manual",
        headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(customer ? { "x-test-customer": customer } : {}), ...(admin ? { "x-test-admin": "1" } : {}), ...headers },
        body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined
    });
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

server.close();

// ---------- Laufzeit im Konto verlängern ----------
let clock = Date.parse("2027-01-31T10:00:00Z");
const mails = [];
const handler = new AccountHandler({ dataDir: path.join(tempDir, "data"), userStore: new UserStore(tempDir), now: () => clock, mailer: { send: async mail => { mails.push(mail); return { sent: true }; } } });
const account = await handler.accounts.create("kunde@example.de");
await handler.extendPaid({ customerId: account.id, months: 1, amountCents: 200, currency: "EUR", reference: "BM-TEST01" });
const first = (await handler.accounts.get(account.id)).paidUntil;
await handler.extendPaid({ customerId: account.id, months: 3, amountCents: 600, currency: "EUR", reference: "BM-TEST02" });
const second = (await handler.accounts.get(account.id)).paidUntil;
await handler.accounts.update(account.id, data => { data.paidUntil = "2026-12-01T00:00:00.000Z"; data.paymentNotice = { paidUntil: data.paidUntil, sent: 1 }; });
await handler.extendPaid({ customerId: account.id, months: 2, amountCents: 400, currency: "EUR", reference: "BM-TEST03" });
const fromNow = await handler.accounts.get(account.id);
await handler.paymentEvent("bank-pending", { customerEmail: "kunde@example.de", currency: "EUR", amountCents: 600, months: 3 }, { bank: { holder: "Jörg Muster", iban: "DE89 3704", bic: "", purpose: "Bewerbungsmanager kunde@example.de BM-ABC" } });
await fs.rm(tempDir, { recursive: true, force: true });

const day = iso => iso?.slice(0, 10);
const checks = [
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

    ["Konto: 1 Monat ab heute (31.01. -> 28.02.), Bestätigungsmail", day(first) === "2027-02-28" && mails[0]?.subject.includes("Zahlung erhalten")],
    ["Konto: weitere 3 Monate ab Ende der bezahlten Zeit", day(second) === "2027-05-28"],
    ["Konto: abgelaufen -> ab heute, Erinnerungen zurückgesetzt", day(fromNow.paidUntil) === "2027-03-31" && fromNow.paymentNotice === null],
    ["Konto: Mail mit Bankdaten bei Überweisung", mails.some(mail => mail.subject.includes("Überweisung für 3 Monate") && mail.text.includes("Verwendungszweck: Bewerbungsmanager kunde@example.de BM-ABC"))]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
