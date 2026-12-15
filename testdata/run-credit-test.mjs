// testdata/run-credit-test.mjs
// Prüft das KI-Guthaben über den Bezahlbaustein: Pakete 5/10/20 €, nur angebotene Beträge, Zahlung per Überweisung
// und PayPal (nachgemacht), Gutschrift im Konto genau einmal, Rechnung "KI-Guthaben" (PDF + XML, Menge 1, Leistungsdatum),
// getrennte Listen (/mine Laufzeit vs. ?product=credit), Rückkehr mit &produkt=guthaben, Kündigung erstattet kein Guthaben,
// Admin-Korrektur nur mit Freigabe.
// Aufruf: node testdata/run-credit-test.mjs
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PaymentModule } from "../payment/server/PaymentModule.js";
import { Cancellation } from "../payment/server/Cancellation.js";
import { AccountHandler } from "../server/account/AccountHandler.js";
import { AiCredit } from "../server/ai/AiCredit.js";
import { AiProfit } from "../admin/AiProfit.js";

let passed = 0;
let failed = 0;
const check = (name, ok) => { if (ok) passed++; else { failed++; console.log(`FEHLER: ${name}`); } };

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-credit-"));
const paypalOrders = new Map();
async function fakeFetch(url, init = {}) {
    const target = new URL(url);
    const body = init.body ? String(init.body) : "";
    const json = (status, data) => ({ ok: status < 400, status, json: async () => data });
    if (target.pathname === "/v1/oauth2/token") return json(200, { access_token: "T", expires_in: 3600 });
    if (target.pathname === "/v2/checkout/orders" && init.method === "POST") {
        const id = `ORDER${paypalOrders.size + 1}`;
        paypalOrders.set(id, JSON.parse(body));
        return json(201, { id, status: "PAYER_ACTION_REQUIRED", links: [{ rel: "payer-action", href: `https://paypal.test/checkoutnow?token=${id}` }] });
    }
    const capture = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(target.pathname);
    if (capture) {
        const unit = paypalOrders.get(capture[1]).purchase_units[0];
        return json(201, { id: capture[1], status: "COMPLETED", purchase_units: [{ reference_id: unit.reference_id, payments: { captures: [{ id: `CAP-${capture[1]}`, status: "COMPLETED", custom_id: unit.custom_id, amount: unit.amount }] } }] });
    }
    return json(404, {});
}

// Konto: echte AccountHandler-Gutschrift (extendPaid mit product "credit")
const accounts = new AccountHandler({ dataDir: path.join(tempDir, "data"), userStore: { removeUser: async () => {} } });
const account = await accounts.accounts.create("kunde@example.de");
const paid = [];
const module = new PaymentModule({
    dataDir: tempDir,
    productName: "Bewerbungsmanager",
    referencePrefix: "BM",
    returnPath: "/#/konto",
    creditPackages: [500, 1000, 2000],
    creditLabel: "KI-Guthaben für Anschreiben",
    creditUnit: { cents: 1, label: "Anschreiben" },
    paypal: { clientId: "id", secret: "secret", mode: "live", baseUrl: "https://paypal.test" },
    bank: { holder: "Jörg Muster", iban: "DE89 3704 0044 0532 0130 00" },
    getCustomer: async req => req.headers["x-test-customer"] ? { id: account.id, name: account.email, email: account.email } : null,
    isAdmin: req => req.headers["x-test-admin"] === "1",
    baseUrl: () => "https://app.test",
    onPaid: async info => { paid.push(info); return accounts.extendPaid(info); },
    invoice: {
        invoiceDir: path.join(tempDir, "invoices"),
        seller: () => ({ name: "Jörg Muster", street: "Musterweg 1", city: "12345 Musterstadt", email: "kontakt@example.de", taxId: "12/345/67890" }),
        vatRate: () => 19,
        bank: () => ({ holder: "Jörg Muster", iban: "DE89370400440532013000" })
    },
    fetch: fakeFetch
});

const call = async (route, { body, admin = false, customer = true, query = "" } = {}) => {
    const text = body ? JSON.stringify({ acceptTerms: true, earlyStart: true, ...body }) : "";
    const method = route.startsWith("GET ") ? "GET" : "POST";
    const pathname = `/api/payment${route.replace(/^(GET|POST) /, "")}`;
    const req = {
        method,
        url: `${pathname}${query}`,
        headers: { "content-type": "application/json", ...(customer ? { "x-test-customer": "1" } : {}), ...(admin ? { "x-test-admin": "1" } : {}) },
        socket: { remoteAddress: "127.0.0.1" },
        async *[Symbol.asyncIterator]() { if (text) yield Buffer.from(text); }
    };
    const res = { status: 0, headers: {}, body: null, writeHead(status, headers) { this.status = status; this.headers = headers ?? {}; }, end(data) { try { this.body = JSON.parse(data); } catch { this.body = data; } } };
    await module.handle(req, res, pathname);
    return res;
};

const config = await call("GET /config");
check("Config: Pakete 5/10/20 €, Bezeichnung, Preis je Anschreiben", JSON.stringify(config.body.credit) === JSON.stringify({ packages: [500, 1000, 2000], label: "KI-Guthaben für Anschreiben", unit: { cents: 1, label: "Anschreiben" } }));
const offModule = new PaymentModule({ dataDir: tempDir, productName: "Bewerbungsmanager", creditPackages: [], bank: { holder: "A", iban: "DE89 3704 0044 0532 0130 00" }, getCustomer: async () => ({ id: account.id, email: account.email }), isAdmin: () => false, baseUrl: () => "https://app.test", onPaid: async () => null });
check("KI nicht eingerichtet: kein Guthaben in der Config", offModule.config().credit === null);
let offError = null;
try { await offModule.start({ headers: {} }, { product: "credit", amountCents: 500, method: "bank", acceptTerms: true, earlyStart: true }); } catch (error) { offError = error.message; }
check("KI nicht eingerichtet: Aufladen abgelehnt", offError === "Aufladen ist derzeit nicht möglich.");

const wrong = await call("POST /start", { body: { product: "credit", amountCents: 700, method: "bank" } });
check("Nur angebotene Beträge", wrong.status === 400);
const noLogin = await call("POST /start", { body: { product: "credit", amountCents: 500, method: "bank" }, customer: false });
check("Aufladen nur angemeldet", noLogin.status === 401 || noLogin.status === 403);

const bank = await call("POST /start", { body: { product: "credit", amountCents: 1000, method: "bank" } });
check("Überweisung: angelegt mit Betrag 10 €", bank.status === 200 && bank.body.bank && bank.body.payment.amountCents === 1000 && bank.body.payment.product === "credit");
check("Überweisung: Bezeichnung in der Zahlung", bank.body.payment.label === "KI-Guthaben für Anschreiben 10,00 €");

const confirm = await call("POST /admin/confirm", { body: { id: bank.body.id }, admin: true });
check("Admin bestätigt Eingang", confirm.status === 200);
let current = await accounts.accounts.get(account.id);
check("Gutschrift im Konto: 10 €", AiCredit.balance(current) === 1000 && current.aiCredit.history[0].type === "topup" && current.aiCredit.history[0].ref === bank.body.payment.reference);
check("Keine Laufzeit durch Guthaben", !current.paidUntil);
check("onPaid mit product credit", paid[0]?.product === "credit" && paid[0].amountCents === 1000);
const again = await call("POST /admin/confirm", { body: { id: bank.body.id }, admin: true });
current = await accounts.accounts.get(account.id);
check("Gutschrift genau einmal", AiCredit.balance(current) === 1000 && paid.length === 1 && again.status !== 500);

// Rechnung
const payments = await module.store.list(payment => payment.id === bank.body.id);
const invoicePath = path.join(tempDir, "invoices", payments[0].invoice.path);
const pdf = (await fs.readFile(invoicePath)).toString("latin1");
const xml = await fs.readFile(path.join(tempDir, "invoices", payments[0].invoice.xmlPath), "utf-8");
check("Rechnung PDF: KI-Guthaben, Menge 1, Leistungsdatum", pdf.includes("KI-Guthaben f\xfcr Anschreiben") && pdf.includes("(Leistungsdatum)") && !pdf.includes("Monat"));
check("E-Rechnung: Bezeichnung, brutto 10,00, bezahlt", xml.includes("KI-Guthaben für Anschreiben") && xml.includes(">10.00</cbc:TaxInclusiveAmount>") && xml.includes(">0.00</cbc:PayableAmount>"));

// PayPal mit Rückkehr
const pp = await call("POST /start", { body: { product: "credit", amountCents: 500, method: "paypal" } });
check("PayPal: Weiterleitung", pp.status === 200 && pp.body.redirectUrl.includes("paypal.test"));
const back = await call("GET /return/paypal", { query: `?pid=${pp.body.id}&token=ORDER1` });
check("Rückkehr mit &produkt=guthaben", back.status === 303 && back.headers.Location === "https://app.test/?zahlung=ok&produkt=guthaben#/konto");
current = await accounts.accounts.get(account.id);
check("PayPal: Guthaben jetzt 15 €", AiCredit.balance(current) === 1500);

// Listen getrennt
const time = await call("GET /mine");
const creditList = await call("GET /mine", { query: "?product=credit" });
check("Laufzeit-Liste ohne Guthaben", time.body.payments.length === 0 && time.body.last === null);
check("Guthaben-Liste mit beiden Aufladungen", creditList.body.payments.length === 2 && creditList.body.payments.every(payment => payment.product === "credit"));

// Kündigung: Guthaben zählt nicht als Laufzeit
const quote = Cancellation.quote(await module.store.list(() => true), Date.now());
check("Kündigung: Guthaben wird nicht über die Laufzeit erstattet", quote.possible === false && quote.items.length === 0);

// Laufzeit-Bestellung unverändert
const months = await call("POST /start", { body: { months: 2, method: "bank" } });
check("Laufzeit weiterhin bestellbar", months.status === 200 && months.body.payment.product === "time" && months.body.payment.amountCents === 400);

// Admin-Korrektur nur mit Freigabe
const adminReq = { headers: {}, socket: { remoteAddress: "127.0.0.1" } };
let denied = null;
try {
    await accounts.adminUpdate(adminReq, { id: account.id, changes: { creditCents: 0 } });
} catch (error) {
    denied = error.status;
}
check("Admin: ohne Freigabe kein Ändern des Guthabens", denied === 403);
await accounts.accounts.update(account.id, data => { data.adminAccess = { fields: ["credit"], until: new Date(Date.now() + 86400000).toISOString(), grantedAt: new Date().toISOString() }; });
accounts.notify = async () => {};
const corrected = await accounts.adminUpdate(adminReq, { id: account.id, changes: { creditCents: 300, creditReason: "Widerruf - Rest erstattet" } });
current = await accounts.accounts.get(account.id);
check("Admin: mit Freigabe neuer Stand und Buchung", AiCredit.balance(current) === 300 && current.aiCredit.history[0].type === "admin" && current.aiCredit.history[0].cents === -1200 && corrected.changed[0].includes("auf 3,00 €"));

// Konto-Liste für den Admin
const list = await accounts.listAccounts();
check("Admin-Liste zeigt Guthaben", list[0].creditCents === 300 && list[0].creditHistory.length === 3);

// Gewinnrechner im Adminbereich
const five = AiProfit.calc(5, 19)[0];
check("Rechner 5 Cent: 100 Anschreiben, USt 0,80 €, PayPal-Gebühr 0,54 €, bleibt 3,36-3,56 €", five.letters === 100 && five.vatCents === 80 && five.methods[0].feeCents === 54 && five.methods[0].lowCents === 336 && five.methods[0].highCents === 356);
const one = AiProfit.calc("1", 19);
check("Rechner 1 Cent: 500 / 1000 / 2000 Anschreiben, PayPal 5 € bleibt 2,16-3,16 €", one.map(row => row.letters).join() === "500,1000,2000" && one[0].methods[0].lowCents === 216 && one[0].methods[0].highCents === 316);
check("Rechner Kleinunternehmer: keine USt", AiProfit.calc(5, 0)[0].vatCents === 0);
check("Rechner: ungültiger Preis -> Hinweis", AiProfit.calc(0) === null && AiProfit.html("abc").includes("ab 1 Cent"));
check("Rechner: Tabelle mit allen Zahlungsarten", ["PayPal", "Karte (Stripe)", "Überweisung"].every(label => AiProfit.html(1, 19).includes(`Bleibt bei ${label}`)));

await fs.rm(tempDir, { recursive: true, force: true });
console.log(`${passed} OK, ${failed} Fehler`);
process.exit(failed ? 1 : 0);
