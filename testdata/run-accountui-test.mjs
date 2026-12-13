// testdata/run-accountui-test.mjs
// Prüft die aufgeräumte Kontoseite "Zahlung": Vertragskarte (Kostenlos / Aktiv / Gekündigt / Abgelaufen),
// Angebotskarten vor dem ersten Kauf, Kaufen- und Verlängern-Formular, Klappbereich "Deine Zahlungen".
// Aufruf: node testdata/run-accountui-test.mjs
import { AccountTemplate } from "../js/templates/account/AccountTemplate.js";
import { PaymentWidget } from "../payment/client/PaymentWidget.js";

let failed = 0;
let passed = 0;
const check = (name, condition) => {
    if (condition) passed++;
    else {
        failed++;
        console.log(`FEHLER: ${name}`);
    }
};

const day = 86400000;
const iso = offset => new Date(Date.now() + offset).toISOString();
const template = new AccountTemplate();

// Vertragskarte
const free = template.contract({ paidUntil: null });
check("Kostenlos: Titel", free.includes("<h3>Kostenlos</h3>"));
check("Kostenlos: kein Verlängern-Knopf", !free.includes("data-account-extend"));
check("Kostenlos: keine Kennzahlen", !free.includes("account-stats"));

const active = template.contract({ paidUntil: iso(90 * day) });
check("Aktiv: Titel", active.includes("Konto mit Laufzeit"));
check("Aktiv: grünes Abzeichen", active.includes("account-badge--ok"));
check("Aktiv: einziger Knopf Laufzeit verlängern", (active.match(/<button/g) ?? []).length === 1 && active.includes("data-account-extend"));
check("Aktiv: Restlaufzeit in Tagen", /9[01] Tage/.test(active));
check("Aktiv: kündbar", template.cancellable({ paidUntil: iso(90 * day) }));

const cancelled = template.contract({ paidUntil: iso(30 * day), cancelled: { at: iso(-day) } });
check("Gekündigt: Abzeichen", cancelled.includes("account-badge--warn") && cancelled.includes("Gekündigt"));
check("Gekündigt: nicht noch einmal kündbar", !template.cancellable({ paidUntil: iso(30 * day), cancelled: { at: iso(-day) } }));

const expired = template.contract({ paidUntil: iso(-5 * day), deleteAt: iso(55 * day) });
check("Abgelaufen: rotes Abzeichen", expired.includes("account-badge--error") && expired.includes("Abgelaufen"));
check("Abgelaufen: Löschdatum", expired.includes("Löschung am"));
check("Abgelaufen: Verlängern möglich", expired.includes("data-account-extend"));

const loggedIn = template.loggedIn({ me: { email: "a@b.de", paidUntil: iso(10 * day), passkeys: [], recoveryCodesLeft: 10 }, area: "zahlung" });
check("Zahlung: Vertragskarte, Bezahlblock, Kündigen als Klappbereich",
    loggedIn.includes("account-contract-card") && loggedIn.includes('id="paymentBlock"') && /<details class="payment-fold[^"]*">\s*<summary><span>Vertrag kündigen/.test(loggedIn));
const loggedInFree = template.loggedIn({ me: { email: "a@b.de", paidUntil: null, passkeys: [], recoveryCodesLeft: 10 }, area: "zahlung" });
check("Kostenlos: kein Kündigen-Bereich", !loggedInFree.includes("cancelBlock"));

// Bezahlblock
const widget = new PaymentWidget(null, {
    account: () => ({ paidUntil: null }),
    offers: { paid: ["Vorteil A"], free: ["Frei B", { text: "Fehlt C", missing: true }], freeHref: "#/" }
});
widget.config = {
    currency: "EUR", priceCentsPerMonth: 200, minMonths: 1, maxMonths: 24, vatRate: 19, productName: "Konto mit Laufzeit",
    methods: { paypal: true, card: true, bank: true }, links: { terms: "#/agb", withdrawal: "#/widerruf" }, addressRequiredAboveCents: 25000
};
widget.months = 3;

check("Noch nicht gekauft: Angebote", !widget.hasBought());
const offers = widget.offersHtml(false);
check("Angebote: Kaufen-Knopf", offers.includes('data-payment-view="buy"') && offers.includes("Laufzeit kaufen"));
check("Angebote: Preis mit USt.", offers.includes("2,00") && offers.includes("inkl. 19 % USt."));
check("Angebote: Vorteile und Fehlendes", offers.includes("Vorteil A") && offers.includes("payment-offer-missing"));
check("Angebote: Kostenlos weiter nutzen", offers.includes('href="#/"') && offers.includes("Kostenlos weiter nutzen"));

const buy = widget.buyHtml();
check("Kaufen: Zusammenfassung mit Gesamt", buy.includes("Zusammenfassung") && buy.includes("Gesamt") && buy.includes("6,00"));
check("Kaufen: USt.-Anteil", buy.includes("darin 19 % USt. 0,96"));
check("Kaufen: Knopf nach § 312j", buy.includes("Zahlungspflichtig bestellen"));
check("Kaufen: Zustimmungen nicht vorbelegt", !/data-payment-terms\s+checked/.test(buy) && !/data-payment-early\s+checked/.test(buy));
check("Kaufen: Zurück", buy.includes('data-payment-view="overview"'));
check("Kaufen: Rechnungsadresse direkt sichtbar", buy.includes("<fieldset class=\"payment-billing\">") && buy.includes('data-billing="city"'));

widget.last = { months: 3, method: "paypal" };
widget.method = "paypal";
widget.billing = { name: "Erika Kunde", street: "Musterweg 5", zip: "49716", city: "Meppen" };
widget.account = () => ({ paidUntil: iso(30 * day) });
check("Gekauft: nur Verlängern", widget.hasBought());
const extend = widget.extendHtml();
check("Verlängern: Knopf", extend.includes("Zahlungspflichtig verlängern"));
check("Verlängern: Angaben vorbelegt und zugeklappt", extend.includes("Angaben wie beim letzten Kauf") && extend.includes("Musterweg 5") && !/data-payment-details\s+open/.test(extend));
check("Verlängern: neues Enddatum", extend.includes("Neu bezahlt bis"));
widget.method = null;
check("Verlängern ohne Zahlungsart: aufgeklappt", /data-payment-details\s+open/.test(widget.extendHtml()));

const start = new Date(Date.parse(iso(30 * day)));
const until = new Date(start);
until.setMonth(until.getMonth() + 3);
if (until.getDate() !== start.getDate()) until.setDate(0);
check("Neu bezahlt bis: ab Ende der bezahlten Zeit", widget.untilAfter(3) === until.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }));
check("Letzte Zahlung: Platz in der Vertragskarte", active.includes("data-account-last"));

widget.payments = [{ id: "p1", status: "paid", method: "paypal", months: 3, amountCents: 600, reference: "BM-1", createdAt: iso(-day), paidAt: iso(-day), invoiceNumber: "RE-2026-00001" }];
const history = widget.historyHtml();
check("Deine Zahlungen: Klappbereich mit Anzahl und letzter Zahlung", history.includes('<details class="payment-fold payment-history"') && history.includes("1 Zahlung") && history.includes("bezahlt am"));
check("Erledigte Zahlung: kein Status oben", widget.statusHtml() === "");
widget.payments = [{ ...widget.payments[0], status: "redirected", paidAt: null }];
check("Offene Zahlung: Status oben mit Aktualisieren", widget.statusHtml().includes("data-payment-refresh"));

console.log(`Konto-Oberfläche: ${passed} bestanden, ${failed} fehlgeschlagen`);
process.exit(failed ? 1 : 0);
