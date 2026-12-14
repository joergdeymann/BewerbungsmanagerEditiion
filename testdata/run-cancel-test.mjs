import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { PaymentModule } from "../payment/server/PaymentModule.js";
import { Cancellation } from "../payment/server/Cancellation.js";
import { AccountHandler } from "../server/account/AccountHandler.js";
import { UserStore } from "../server/UserStore.js";

// Kündigung mit Erstattung: Berechnung (Widerruf 14 Tage voll, sonst halber Monatspreis je voller Restmonat),
// Erstattung über PayPal/Stripe/Überweisung, Rechnungskorrektur (PDF + E-Rechnung CreditNote), Konto-Seite
// (bezahlte Zeit gekürzt, 60 Tage aufheben, Reaktivieren).

const DAY = 24 * 60 * 60 * 1000;
const iso = value => new Date(value).toISOString();
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-cancel-"));

// ---------- 1. Berechnung ----------
const T0 = Date.parse("2027-01-10T10:00:00.000Z");
const pay = (id, { ordered, start, months, amount = months * 200, status = "paid", provider = "paypal" }) => ({
    id, reference: `BM-${id}`, status, provider, method: provider === "stripe" ? "card" : provider, months, amountCents: amount, currency: "EUR",
    createdAt: iso(ordered), consent: { at: iso(ordered) }, paidAt: iso(ordered),
    period: { start: iso(start), end: Cancellation.addMonths(start, months).toISOString() }
});
// a) 3 Monate, bestellt vor 20 Tagen -> angefangener Monat bleibt, 2 Restmonate x 1,00 €
const qA = Cancellation.quote([pay("A", { ordered: T0 - 20 * DAY, start: T0 - 20 * DAY, months: 3 })], T0);
// b) bestellt vor 5 Tagen -> Widerruf: alles zurück, Ende sofort
const qB = Cancellation.quote([pay("B", { ordered: T0 - 5 * DAY, start: T0 - 5 * DAY, months: 3 })], T0);
// c) laufend (alt) + Verlängerung vor 3 Tagen bestellt (noch nicht begonnen)
const startC = T0 - 40 * DAY;
const endC = Cancellation.addMonths(startC, 2).getTime();
const qC = Cancellation.quote([
    pay("C1", { ordered: startC, start: startC, months: 2 }),
    pay("C2", { ordered: T0 - 3 * DAY, start: endC, months: 6 })
], T0);
// d) laufend + alte, noch nicht begonnene Verlängerung -> halber Monatspreis auch für die Verlängerung
const qD = Cancellation.quote([
    pay("D1", { ordered: startC, start: startC, months: 2 }),
    pay("D2", { ordered: T0 - 30 * DAY, start: endC, months: 4 })
], T0);
// e) im letzten Monat -> keine Erstattung, Ende = Laufzeitende
const qE = Cancellation.quote([pay("E", { ordered: T0 - 70 * DAY, start: T0 - 70 * DAY, months: 3 })], T0);
// f) nichts laufend
const qF = Cancellation.quote([pay("F", { ordered: T0 - 200 * DAY, start: T0 - 200 * DAY, months: 1 })], T0);
// g) Monatsende: Start 31.01., jetzt 15.03. -> Monatsgrenzen 28.02., 31.03.
const startG = Date.parse("2027-01-31T10:00:00.000Z");
const qG = Cancellation.quote([pay("G", { ordered: startG, start: startG, months: 6 })], Date.parse("2027-03-15T10:00:00.000Z"));
// h) ungerader Preis: 3 Monate für 5,00 € -> Monatspreis 1,67 €, halb 0,83 €
const qH = Cancellation.quote([pay("H", { ordered: T0 - 20 * DAY, start: T0 - 20 * DAY, months: 3, amount: 500 })], T0);

// ---------- 2. Ablauf über den Bezahlbaustein ----------
let clock = Date.parse("2027-02-01T09:00:00.000Z");
const calls = [];
let failNextRefund = false;
let refund503 = 0;
const notices = [];
const paypalOrders = new Map();
const stripeSessions = new Map();
async function fakeFetch(url, init = {}) {
    const target = new URL(url);
    const body = init.body ? String(init.body) : "";
    calls.push({ host: target.host, path: target.pathname, method: init.method ?? "GET", body, headers: init.headers ?? {} });
    const json = (status, data) => ({ ok: status < 400, status, json: async () => data });
    if (target.host === "paypal.test") {
        if (target.pathname === "/v1/oauth2/token") return json(200, { access_token: "TOKEN", expires_in: 3600 });
        if (target.pathname === "/v2/checkout/orders") {
            const order = JSON.parse(body);
            const id = `ORDER${paypalOrders.size + 1}`;
            paypalOrders.set(id, order);
            return json(201, { id, links: [{ rel: "payer-action", href: `https://paypal.test/go?token=${id}` }] });
        }
        const capture = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(target.pathname);
        if (capture) {
            const unit = paypalOrders.get(capture[1]).purchase_units[0];
            return json(201, { id: capture[1], status: "COMPLETED", purchase_units: [{ reference_id: unit.reference_id, payments: { captures: [{ id: `CAP-${capture[1]}`, status: "COMPLETED", custom_id: unit.custom_id, amount: unit.amount }] } }] });
        }
        const refund = /^\/v2\/payments\/captures\/([^/]+)\/refund$/.exec(target.pathname);
        if (refund && refund503 > 0) {
            refund503--;
            return json(503, { name: "SERVICE_UNAVAILABLE" });
        }
        if (refund && failNextRefund) {
            failNextRefund = false;
            return json(422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "TRANSACTION_REFUSED" }] });
        }
        if (refund) return json(201, { id: `REF-${refund[1]}`, status: "COMPLETED" });
    }
    if (target.host === "stripe.test") {
        if (target.pathname === "/v1/checkout/sessions" && init.method === "POST") {
            const params = new URLSearchParams(body);
            const id = `cs_${stripeSessions.size + 1}`;
            stripeSessions.set(id, params);
            return json(200, { id, url: `https://stripe.test/pay/${id}` });
        }
        const session = /^\/v1\/checkout\/sessions\/(.+)$/.exec(target.pathname);
        if (session) {
            const params = stripeSessions.get(session[1]);
            return json(200, { id: session[1], payment_status: "paid", payment_intent: `pi_${session[1]}`, client_reference_id: params.get("client_reference_id"), metadata: { paymentId: params.get("metadata[paymentId]") }, amount_total: Number(params.get("line_items[0][price_data][unit_amount]")), currency: params.get("line_items[0][price_data][currency]") });
        }
        if (target.pathname === "/v1/refunds") return json(200, { id: "re_1", status: "succeeded" });
    }
    return json(404, {});
}

const customers = { k6: { id: "k6", name: "stoer@example.de", email: "stoer@example.de" }, k7: { id: "k7", name: "lang@example.de", email: "lang@example.de" }, k5: { id: "k5", name: "fehl@example.de", email: "fehl@example.de" }, k4: { id: "k4", name: "zwei@example.de", email: "zwei@example.de" }, k1: { id: "k1", name: "kunde@example.de", email: "kunde@example.de" }, k2: { id: "k2", name: "fremd@example.de", email: "fremd@example.de" }, k3: { id: "k3", name: "ohne@example.de", email: "ohne@example.de" } };
const events = [];
const cancels = [];
const paidUntil = {};
const module = new PaymentModule({
    dataDir: path.join(tempDir, "data"),
    productName: "Bewerbungsmanager",
    referencePrefix: "BM",
    returnPath: "/#/konto",
    paypal: { clientId: "id", secret: "s", mode: "live", webhookId: "W", baseUrl: "https://paypal.test" },
    stripe: { secretKey: "sk", webhookSecret: "wh", mode: "live", baseUrl: "https://stripe.test" },
    bank: { holder: "Jörg Muster", iban: "DE89 3704 0044 0532 0130 00", bic: "", bankName: "Testbank" },
    getCustomer: async req => customers[req.headers["x-test-customer"]] ?? null,
    isAdmin: req => req.headers["x-test-admin"] === "1",
    baseUrl: () => "https://app.test",
    now: () => clock,
    onPaid: async info => {
        const current = paidUntil[info.customerId] && paidUntil[info.customerId] > clock ? paidUntil[info.customerId] : clock;
        const end = Cancellation.addMonths(current, info.months).getTime();
        paidUntil[info.customerId] = end;
        return { periodStart: iso(current), periodEnd: iso(end) };
    },
    onEvent: async (type, payment, details) => { events.push({ type, payment, details }); },
    onCancel: async info => { cancels.push(info); },
    onCancelNotify: async info => { notices.push(info); },
    refundRetryMs: 20,
    invoice: {
        invoiceDir: path.join(tempDir, "invoices"),
        seller: () => ({ name: "Jörg Muster", street: "Musterweg 1", city: "12345 Musterstadt", email: "kontakt@example.de", phone: "+49 123 456789", taxId: "12/345/67890" }),
        vatRate: () => 19,
        bank: () => ({ holder: "Jörg Muster", iban: "DE89 3704 0044 0532 0130 00" })
    },
    fetch: fakeFetch
});
const server = http.createServer(async (req, res) => {
    if (!(await module.handle(req, res, new URL(req.url, "http://x").pathname))) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/api/payment`;
const call = async (pathName, { body, customer = "k1", admin = false } = {}) => {
    if (pathName === "/start") body = { acceptTerms: true, earlyStart: true, ...body };
    const response = await fetch(base + pathName, {
        method: body !== undefined ? "POST" : "GET",
        redirect: "manual",
        headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(customer ? { "x-test-customer": customer } : {}), ...(admin ? { "x-test-admin": "1" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("pdf")) return { status: response.status, pdf: Buffer.from(await response.arrayBuffer()) };
    if (type.includes("xml")) return { status: response.status, xml: await response.text() };
    return { status: response.status, body: await response.json().catch(() => null) };
};

// Kunde 1: 3 Monate per Überweisung (01.02.), 2 Monate per PayPal (Verlängerung), 2 Monate per Karte (Verlängerung)
const bank = await call("/start", { body: { months: 3, method: "bank" } });
await call("/admin/confirm", { body: { id: bank.body.id }, admin: true });
clock += 60 * 1000;
const pp = await call("/start", { body: { months: 2, method: "paypal" } });
await call(`/return/paypal?pid=${pp.body.id}&token=ORDER1`);
clock += 60 * 1000;
const card = await call("/start", { body: { months: 2, method: "card" } });
await call(`/return/stripe?pid=${card.body.id}&session_id=cs_1`);

const mineLast = (await call("/mine")).body.last;

// 20 Tage später: Überweisung läuft (Monat 1 angefangen), PayPal/Karte noch nicht begonnen und älter als 14 Tage
clock += 20 * DAY;
const preview = await call("/contract-preview");
const previewForeign = await call("/contract-preview", { customer: "k2" });
const noConfirm = await call("/contract-cancel", { body: { confirm: false } });
const badIban = await call("/contract-cancel", { body: { confirm: true, iban: "DE00 1234", holder: "Kunde" } });
const noHolder = await call("/contract-cancel", { body: { confirm: true, iban: "DE89 3704 0044 0532 0130 00" } });
const noIban = await call("/contract-cancel", { body: { confirm: true } });
const cancelled = await call("/contract-cancel", { body: { confirm: true, iban: "de89 3704 0044 0532 0130 00", holder: "Erika Kunde" } });
const again = await call("/contract-cancel", { body: { confirm: true, iban: "DE89370400440532013000", holder: "Erika Kunde" } });
const mine = (await call("/mine")).body.payments;
const byId = id => mine.find(payment => payment.id === id);
const ppRefundCall = calls.find(item => item.path === "/v2/payments/captures/CAP-ORDER1/refund");
const stripeRefundCall = calls.find(item => item.path === "/v1/refunds");
const adminList = (await call("/admin/list", { admin: true })).body.payments;
const bankAdmin = adminList.find(payment => payment.id === bank.body.id);
const refundDoneForeign = await call("/admin/refund-done", { body: { id: bank.body.id } });
const refundDone = await call("/admin/refund-done", { body: { id: bank.body.id }, admin: true });
const refundDoneAgain = await call("/admin/refund-done", { body: { id: bank.body.id }, admin: true });
const mineAfter = (await call("/mine")).body.payments;
const bankAfter = mineAfter.find(payment => payment.id === bank.body.id);
const ppAfter = mineAfter.find(payment => payment.id === pp.body.id);
const correctionPdf = await call(`/invoice?id=${pp.body.id}&doc=correction`);
const correctionXml = await call(`/invoice?id=${pp.body.id}&doc=correction&format=xml`);
const correctionForeign = await call(`/invoice?id=${pp.body.id}&doc=correction`, { customer: "k2" });
const correctionAdmin = await call(`/admin/invoice?id=${bank.body.id}&doc=correction&format=xml`, { admin: true });
const refundEvents = events.filter(event => event.type === "refund");
const invoiceFiles = (await fs.readdir(path.join(tempDir, "invoices", "2027"))).sort();
let pdfText = "";
try {
    await fs.writeFile(path.join(tempDir, "rk.pdf"), correctionPdf.pdf);
    pdfText = execFileSync("pdftotext", [path.join(tempDir, "rk.pdf"), "-"], { encoding: "utf-8" });
} catch {
    pdfText = correctionPdf.pdf?.toString("latin1") ?? "";
}
let xsd = "übersprungen";
if (process.env.BM_UBL_XSD) {
    const creditXsd = path.join(path.dirname(process.env.BM_UBL_XSD), "UBL-CreditNote-2.1.xsd");
    try {
        await fs.writeFile(path.join(tempDir, "rk.xml"), correctionXml.xml);
        execFileSync("xmllint", ["--noout", "--schema", creditXsd, path.join(tempDir, "rk.xml")], { stdio: "pipe" });
        xsd = "gültig";
    } catch (error) {
        xsd = `ungültig: ${error.stderr?.toString() ?? error.message}`;
    }
}

// Kunde 2: bestellt und nach 3 Tagen gekündigt -> Widerruf, voller Betrag, Ende sofort, IBAN angegeben
const k2 = await call("/start", { body: { months: 6, method: "bank" }, customer: "k2" });
await call("/admin/confirm", { body: { id: k2.body.id }, admin: true });
clock += 3 * DAY;
const k2Cancel = await call("/contract-cancel", { body: { confirm: true, deleteData: true, deleteNow: true, iban: "DE89 3704 0044 0532 0130 00", holder: "Fremd Kunde" }, customer: "k2" });
const k2Clock = clock;
const k2Admin = (await call("/admin/list", { admin: true })).body.payments.find(payment => payment.id === k2.body.id);
const withdrawalEvent = events.find(event => event.type === "withdrawal");

// Kunde 3: Überweisung, kündigt ohne Kontodaten -> "Trotzdem weiter" = Verzicht auf die Erstattung
const k3 = await call("/start", { body: { months: 6, method: "bank" }, customer: "k3" });
await call("/admin/confirm", { body: { id: k3.body.id }, admin: true });
clock += 40 * DAY;
const refundEventsBeforeK3 = events.filter(event => event.type === "refund").length;
const k3Refused = await call("/contract-cancel", { body: { confirm: true }, customer: "k3" });
const k3Cancel = await call("/contract-cancel", { body: { confirm: true, waiveRefund: true }, customer: "k3" });
const k3Mine = (await call("/mine", { customer: "k3" })).body.payments.find(payment => payment.id === k3.body.id);
const k3Admin = (await call("/admin/list", { admin: true })).body.payments.find(payment => payment.id === k3.body.id);
const refundEventsAfterK3 = events.filter(event => event.type === "refund").length;
const withdrawals = (await call("/admin/withdrawals", { admin: true })).body.withdrawals;

// Kunde 4 (Fehlermeldung aus dem Betrieb): erst 3 Monate, dann 9 Monate per PayPal, am selben Tag gekündigt
// -> beide Zahlungen sind im Widerruf: 6 € + 18 € = 24 € zurück, zwei Erstattungen bei PayPal
const k4Buy = async months => {
    const started = await call("/start", { body: { months, method: "paypal" }, customer: "k4" });
    const token = new URL(started.body.redirectUrl).searchParams.get("token");
    await call(`/return/paypal?pid=${started.body.id}&token=${token}`, { customer: "k4" });
    clock += 10 * 60 * 1000;
    return started.body.id;
};
const k4First = await k4Buy(3);
const k4Second = await k4Buy(9);
const k4Preview = (await call("/contract-preview", { customer: "k4" })).body;
const k4CallsBefore = calls.length;
const k4Cancel = await call("/contract-cancel", { body: { confirm: true }, customer: "k4" });
const k4Refunds = calls.slice(k4CallsBefore).filter(item => /\/refund$/.test(item.path)).map(item => JSON.parse(item.body).amount.value).sort();
const k4Mine = (await call("/mine", { customer: "k4" })).body.payments;
const k4Withdrawal = (await call("/admin/withdrawals", { admin: true })).body.withdrawals.find(item => item.email === "zwei@example.de");

// Kunde 5: Erstattung bei PayPal scheitert -> "failed", Kunde und Admin informiert; Admin "Erneut versuchen" -> erledigt
const k5Started = await call("/start", { body: { months: 2, method: "paypal" }, customer: "k5" });
await call(`/return/paypal?pid=${k5Started.body.id}&token=${new URL(k5Started.body.redirectUrl).searchParams.get("token")}`, { customer: "k5" });
failNextRefund = true;
const k5Cancel = await call("/contract-cancel", { body: { confirm: true }, customer: "k5" });
const k5Failed = (await call("/mine", { customer: "k5" })).body.payments[0].refund.status;
const k5FailedEvent = events.filter(event => event.type === "refund" && event.payment.id === k5Started.body.id).at(-1)?.details.refund.status;
const k5RetryForeign = await call("/admin/refund-retry", { body: { id: k5Started.body.id } });
const k5Retry = await call("/admin/refund-retry", { body: { id: k5Started.body.id }, admin: true });
const k5After = (await call("/mine", { customer: "k5" })).body.payments[0].refund;
const k5RetryAgain = await call("/admin/refund-retry", { body: { id: k5Started.body.id }, admin: true });
const k5Notice = notices.find(item => item.customerId === "k5");

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const buyPayPal = async (customer, months) => {
    const started = await call("/start", { body: { months, method: "paypal" }, customer });
    await call(`/return/paypal?pid=${started.body.id}&token=${new URL(started.body.redirectUrl).searchParams.get("token")}`, { customer });
    return started.body.id;
};
// Kunde 6: PayPal gestört (2 x 503) -> 3. Versuch klappt; Sammelmail erst danach, mit "erstattet"
const k6Id = await buyPayPal("k6", 2);
refund503 = 2;
const k6Events = events.length;
const k6Cancel = await call("/contract-cancel", { body: { confirm: true }, customer: "k6" });
const k6Right = (await call("/mine", { customer: "k6" })).body.payments[0].refund.status;
const k6NoticeEarly = notices.some(item => item.customerId === "k6");
await sleep(300);
const k6After = await module.store.get(k6Id);
const k6Notices = notices.filter(item => item.customerId === "k6");
const k6RefundEvents = events.slice(k6Events).filter(event => event.type === "refund").length;
// Kunde 7: PayPal dauerhaft gestört -> 5 Versuche, dann Meldung ("failed"), stündlich weiter; klappt es, Einzelmail "erstattet"
const k7Id = await buyPayPal("k7", 2);
refund503 = 100;
await call("/contract-cancel", { body: { confirm: true }, customer: "k7" });
await sleep(400);
const k7Failed = structuredClone((await module.store.get(k7Id)).refund);
const k7Notices = notices.filter(item => item.customerId === "k7");
refund503 = 0;
const k7EventsBefore = events.length;
await module.reconcileOpen();     // noch keine Stunde vorbei -> nichts
const k7Early = (await module.store.get(k7Id)).refund.status;
clock += 61 * 60 * 1000;
await module.reconcileOpen();
const k7After = (await module.store.get(k7Id)).refund;
const k7DoneEvents = events.slice(k7EventsBefore).filter(event => event.type === "refund" && event.payment.id === k7Id && event.details.refund.status === "done");
server.close();

// ---------- 3. Konto: Kürzen, 60 Tage aufheben, Reaktivieren ----------
let accountClock = Date.parse("2027-03-01T10:00:00.000Z");
const mails = [];
const handler = new AccountHandler({ dataDir: path.join(tempDir, "acc"), userStore: new UserStore(tempDir), now: () => accountClock, mailer: { send: async mail => { mails.push(mail); return { sent: true }; } } });
const account = await handler.accounts.create("konto@example.de");
await handler.accounts.update(account.id, data => { data.totp = { secret: "X", lastStep: 0 }; data.paidUntil = "2027-06-01T10:00:00.000Z"; });
await handler.contractCancelled({ customerId: account.id, accessUntil: "2027-04-01T10:00:00.000Z", deleteData: false, withdrawal: false });
const afterCancel = structuredClone(await handler.accounts.get(account.id));
const cancelMail = mails.find(mail => mail.subject.startsWith("Ihre Kündigung ist bestätigt"));
const meCancelled = handler.me({ account: afterCancel });
accountClock = Date.parse("2027-04-25T10:00:00.000Z");     // 24 Tage nach Ende: keine Zahlungserinnerung
const mailsBeforeDay24 = mails.length;
await handler.cleanup();
const mailsDay24 = mails.length - mailsBeforeDay24;
accountClock = Date.parse("2027-05-29T10:00:00.000Z");     // 58 Tage nach Ende: ein Hinweis
await handler.cleanup();
await handler.cleanup();
const noticeMails = mails.filter(mail => mail.subject.includes("gekündigtes Konto")).length;
const reminderMails = mails.filter(mail => mail.subject.startsWith("Erinnerung")).length;
// Sammelmail: Widerruf mit zwei Erstattungen -> eine Mail mit beiden Beträgen und beiden Rechnungskorrekturen
const account3 = await handler.accounts.create("sammel@example.de");
await handler.accounts.update(account3.id, data => { data.totp = { secret: "X", lastStep: 0 }; data.paidUntil = "2027-09-01T10:00:00.000Z"; });
const mailsBeforeCombined = mails.length;
const fakePayment = (reference, amountCents) => ({ reference, provider: "paypal", method: "paypal", currency: "EUR" });
await handler.contractCancelled({
    customerId: account3.id, accessUntil: iso(accountClock), deleteData: false, withdrawal: true, refundCents: 2400, waivedCents: 0,
    withdrawalRecord: { createdAt: iso(accountClock), contract: "Kündigung im Konto: BM-A, BM-B" },
    refunds: [
        { payment: fakePayment("BM-A"), refund: { status: "done", amountCents: 600 }, correction: { number: "RK-1", pdf: Buffer.from("a"), xml: "<a/>" } },
        { payment: fakePayment("BM-B"), refund: { status: "done", amountCents: 1800 }, correction: { number: "RK-2", pdf: Buffer.from("b"), xml: "<b/>" } }
    ]
});
const combinedMails = mails.slice(mailsBeforeCombined).filter(mail => mail.to === "sammel@example.de");
const combinedOk = combinedMails.length === 1 && combinedMails[0].attachments.length === 4 && /BM-A:\s+6,00\s€ erstattet/.test(combinedMails[0].text) && /BM-B:\s+18,00\s€ erstattet/.test(combinedMails[0].text) && /Zusammen:\s+24,00\s€/.test(combinedMails[0].text) && /RK-1, RK-2/.test(combinedMails[0].text) && /Eingang:/.test(combinedMails[0].text);

// Reaktivieren durch neue Laufzeit
await handler.extendPaid({ customerId: account.id, months: 1, amountCents: 200, currency: "EUR", reference: "BM-NEU" });
const reactivated = structuredClone(await handler.accounts.get(account.id));
const reactivatedOk = reactivated.cancelled === null && Date.parse(reactivated.paidUntil) > accountClock;
// zweites Konto: gekündigt, Frist abgelaufen -> gelöscht
const account2 = await handler.accounts.create("weg@example.de");
await handler.accounts.update(account2.id, data => { data.totp = { secret: "X", lastStep: 0 }; data.paidUntil = "2027-07-01T10:00:00.000Z"; });
accountClock = Date.parse("2027-06-01T10:00:00.000Z");
await handler.contractCancelled({ customerId: account2.id, accessUntil: "2027-06-01T10:00:00.000Z", deleteData: false, withdrawal: true });
accountClock = Date.parse("2027-08-01T10:00:00.000Z");
const removed = await handler.cleanup();

await fs.rm(tempDir, { recursive: true, force: true });

const results = [
    ["Berechnung: nach 20 Tagen angefangener Monat bleibt, 2 Restmonate x halber Monatspreis", qA.possible && qA.totalCents === 200 && qA.items[0].months === 2 && qA.items[0].type === "cancel" && qA.accessUntil === Cancellation.addMonths(T0 - 20 * DAY, 1).toISOString()],
    ["Berechnung: innerhalb 14 Tagen Widerruf - voller Betrag, Nutzung endet sofort", qB.withdrawal && qB.totalCents === 600 && qB.items[0].type === "withdrawal" && qB.accessUntil === iso(T0)],
    ["Berechnung: laufend (letzter Monat) + frische Verlängerung -> Verlängerung voll zurück, laufende ohne Erstattung", qC.items.find(item => item.payment.id === "C2").amountCents === 1200 && qC.items.find(item => item.payment.id === "C2").type === "withdrawal" && qC.items.find(item => item.payment.id === "C1").amountCents === 0 && qC.totalCents === 1200 && qC.accessUntil === iso(endC)],
    ["Berechnung: alte, noch nicht begonnene Verlängerung -> alle Monate zum halben Preis", qD.items.find(item => item.payment.id === "D2").amountCents === 400 && qD.items.find(item => item.payment.id === "D2").type === "cancel"],
    ["Berechnung: im letzten Monat keine Erstattung, Ende = Laufzeitende", qE.totalCents === 0 && qE.accessUntil === Cancellation.addMonths(T0 - 70 * DAY, 3).toISOString()],
    ["Berechnung: ohne laufende Zahlung nicht kündbar", qF.possible === false],
    ["Berechnung: Monatsende 31.01. -> angefangener Monat bis 31.03., 4 Restmonate", qG.accessUntil === Cancellation.addMonths(startG, 2).toISOString() && new Date(qG.accessUntil).getDate() === 31 && qG.items[0].months === 4],
    ["Berechnung: ungerader Monatspreis wird auf Cent gerundet (3 x 0,83 €)", qH.totalCents === 2 * 83],

    ["Vorschau: nur eigene Verträge, Beträge und Ziel (Bankkonto/PayPal/Karte)", preview.body.possible && preview.body.totalCents === 2 * 100 + 2 * 100 + 2 * 100 && preview.body.needsIban && preview.body.items.map(item => item.target).join(",") === "Bankkonto,PayPal-Konto,Kreditkarte" && previewForeign.body.possible === false],
    ["Kündigen: Bestätigung Pflicht, ungültige IBAN / fehlender Inhaber / keine Kontodaten abgelehnt", noConfirm.status === 400 && badIban.status === 400 && /ungültig/.test(badIban.body.error) && noHolder.status === 400 && noIban.status === 400 && /Kontodaten/.test(noIban.body.error) && cancelled.status === 200 && cancelled.body.totalCents === 600],
    ["Kündigen: nur einmal", again.status === 400],
    ["Erstattung PayPal: über die Abbuchung, richtiger Betrag, eindeutige Anfrage-Id", ppRefundCall && JSON.parse(ppRefundCall.body).amount.value === "2.00" && Boolean(ppRefundCall.headers["PayPal-Request-Id"]) && byId(pp.body.id).refund.status === "done" && byId(pp.body.id).refund.target === "PayPal-Konto"],
    ["Erstattung Karte: über Stripe (payment_intent), Betrag in Cent", stripeRefundCall && new URLSearchParams(stripeRefundCall.body).get("payment_intent") === "pi_cs_1" && new URLSearchParams(stripeRefundCall.body).get("amount") === "200" && byId(card.body.id).refund.status === "done"],
    ["Erstattung Überweisung: offen für den Admin mit angegebenem Konto", byId(bank.body.id).refund.status === "open" && bankAdmin.refundAdmin.iban === "DE89370400440532013000" && bankAdmin.refundAdmin.holder === "Erika Kunde"],
    ["Ohne Kontodaten: erst abgelehnt, 'Trotzdem weiter' = Verzicht (keine Erstattung, keine Korrektur, Programm informiert)", k3Refused.status === 400 && k3Cancel.status === 200 && k3Cancel.body.totalCents === 0 && k3Cancel.body.waivedCents === 400 && k3Mine.refund.status === "waived" && k3Mine.refund.waivedCents === 400 && k3Admin.refundAdmin.iban === null && refundEventsAfterK3 === refundEventsBeforeK3 && cancels[2]?.waivedCents === 400 && cancels[2].refundCents === 0],
    ["Admin: 'Erstattet' nur als Admin, einmal; danach Rechnungskorrektur", refundDoneForeign.status === 404 && refundDone.status === 200 && refundDoneAgain.status === 404 && bankAfter.refund.status === "done" && /^RK-2027-\d{5}$/.test(bankAfter.refund.correctionNumber ?? "")],
    ["Rechnungskorrekturen: je Erstattung eine, fortlaufend RK-…, Dateien PDF + XML", invoiceFiles.filter(name => name.startsWith("RK-")).length === 6 && ppAfter.refund.correctionNumber !== bankAfter.refund.correctionNumber],
    ["Rechnungskorrektur PDF: Titel, Bezug zur Rechnung, negativer Betrag, Steueranteil", /Rechnungskorrektur/.test(pdfText) && pdfText.includes(`Zur Rechnung`) && /-2,00 €/.test(pdfText) && /Umsatzsteuer verringert sich um 0,32 €/.test(pdfText)],
    ["Rechnungskorrektur E-Rechnung: CreditNote 381 mit Bezug auf die Rechnung, Summen", correctionXml.xml.includes("<CreditNote ") && correctionXml.xml.includes(">381</cbc:CreditNoteTypeCode>") && correctionXml.xml.includes("<cac:BillingReference>") && correctionXml.xml.includes(">1.68</cbc:TaxableAmount>") && correctionXml.xml.includes(">0.32</cbc:TaxAmount>") && correctionXml.xml.includes("<cac:CreditNoteLine>")],
    [`Rechnungskorrektur E-Rechnung: Schema UBL 2.1 CreditNote (${xsd})`, xsd === "gültig" || xsd === "übersprungen"],
    ["Rechnungskorrektur: Kunde lädt eigene, fremde nicht; Admin über eigene Route", correctionPdf.status === 200 && correctionForeign.status === 404 && correctionAdmin.status === 200],
    ["Kündigen: alle Erstattungen mit Rechnungskorrektur gesammelt an das Programm (eine Mail), keine Einzel-Ereignisse; spätere Admin-Erstattung einzeln", notices[0]?.refunds?.length === 3 && notices[0].refunds.filter(item => item.correction?.pdf && item.correction?.xml).length === 2 && notices[0].refunds.some(item => item.refund.status === "open") && notices[0].email === "kunde@example.de" && !refundEvents.some(event => event.payment.id === pp.body.id || event.payment.id === card.body.id) && refundEvents.filter(event => event.payment.id === bank.body.id && event.details.refund.status === "done" && event.details.correction?.pdf).length === 1],
    ["Programm informiert: bezahlte Zeit endet am Ende des angefangenen Monats", cancels[0]?.customerId === "k1" && cancels[0].accessUntil === Cancellation.addMonths(Date.parse("2027-02-01T09:00:00.000Z"), 1).toISOString() && cancels[0].withdrawal === false],
    ["Widerruf über Kündigen: voller Betrag, Ende sofort, angegebene IBAN, Eingangsbestätigung", k2Cancel.body.withdrawal === true && k2Cancel.body.totalCents === 1200 && cancels[1].accessUntil === iso(k2Clock) && k2Admin.refundAdmin.iban === "DE89370400440532013000" && cancels[1].withdrawalRecord?.viaAccount === true && notices[1]?.withdrawalRecord?.viaAccount === true && !withdrawalEvent && withdrawals.some(item => item.viaAccount)],

    ["Zwei Käufe (3 + 9 Monate) am selben Tag gekündigt: beide voll erstattet (24 €), zwei Erstattungen bei PayPal", k4Preview.totalCents === 2400 && k4Preview.items.length === 2 && k4Cancel.body.totalCents === 2400 && k4Refunds.join(",") === "18.00,6.00" && [k4First, k4Second].every(id => k4Mine.find(payment => payment.id === id)?.refund?.status === "done")],
    ["Widerruf mehrerer Zahlungen: Admin sieht alle Zahlungen mit Stand der Erstattung", k4Withdrawal?.payments?.length === 2 && k4Withdrawal.payments.every(payment => payment.refund?.status === "done")],
    ["Erstattung scheitert: Stand 'failed', Ereignis für Mails; Admin 'Erneut versuchen' erledigt sie (nur Admin, nur einmal)", k5Cancel.status === 200 && k5Failed === "failed" && k5Notice?.refunds?.[0]?.refund.status === "failed" && k5FailedEvent === undefined && k5RetryForeign.status === 404 && k5Retry.status === 200 && k5Retry.body.ok === true && k5After.status === "done" && Boolean(k5After.correctionNumber) && k5RetryAgain.status === 404],
    ["Störung bei PayPal (503): nach 30 s erneut, 3. Versuch klappt; eine Mail erst danach mit 'erstattet', keine Einzelmails", k6Cancel.status === 200 && k6Right === "retrying" && !k6NoticeEarly && k6After.refund.status === "done" && k6After.refund.attempts === 3 && k6Notices.length === 1 && k6Notices[0].refunds[0].refund.status === "done" && Boolean(k6Notices[0].refunds[0].correction?.pdf) && k6RefundEvents === 0],
    ["Dauerstörung: 5 Versuche, dann eine Mail mit 'wird erledigt'; stündlich weiter, Erfolg -> Einzelmail mit Rechnungskorrektur", k7Failed.status === "failed" && k7Failed.attempts === 5 && k7Failed.transient === true && Boolean(k7Failed.nextAttemptAt) && k7Notices.length === 1 && k7Notices[0].refunds[0].refund.status === "failed" && k7Early === "failed" && k7After.status === "done" && k7After.attempts === 6 && k7DoneEvents.length === 1 && Boolean(k7DoneEvents[0].details.correction?.pdf)],
    ["Verlängern: letzte Bestellung (Monate, Zahlungsart) wird vorgeschlagen", mineLast?.months === 2 && mineLast.method === "card"],
    ["Vertrag kündigen und Konto löschen: Programm erfährt 'sofort löschen'", cancels[1]?.deleteData === true && cancels[1].deleteNow === true && cancels[0].deleteNow === false],
    ["Konto: Kündigung kürzt die bezahlte Zeit und schickt eine Bestätigung", afterCancel.paidUntil === "2027-04-01T10:00:00.000Z" && afterCancel.cancelled?.deleteData === false && cancelMail?.text.includes("1. April 2027") && cancelMail.text.includes("60 Tage")],
    ["Konto: Konto-Seite zeigt 'gekündigt'", meCancelled.cancelled?.deleteData === false],
    ["Konto: nach Kündigung keine Zahlungserinnerungen, nur ein Hinweis kurz vor dem Löschen", mailsDay24 === 0 && noticeMails === 1 && reminderMails === 0],
    ["Konto: neue Laufzeit innerhalb der 60 Tage reaktiviert (Kündigung erledigt)", reactivatedOk],
    ["Eine Mail beim Kündigen: Bestätigung, Widerrufseingang, jede Erstattung, Summe, alle Rechnungskorrekturen im Anhang", combinedOk],
    ["Konto: gekündigt und 60 Tage vorbei -> gelöscht", removed.includes("weg@example.de")]
];

let failed = 0;
for (const [name, ok] of results) {
    if (!ok) failed++;
    console.log(`${ok ? "OK    " : "FEHLER"} | ${name}`);
}
console.log(failed ? `\n=== ${failed} VON ${results.length} TESTS FEHLGESCHLAGEN ===` : `\n=== ALLE ${results.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
