# Bezahlbaustein (Blackbox)

Laufzeit in Monaten verkaufen: **PayPal**, **Kreditkarte** (Stripe; ohne Stripe über die Gastzahlung von
PayPal) und **Überweisung** (Bestätigung durch den Admin). Betrag = Monate x Preis je Monat (Standard 2 €).
Kommt die Bestätigung (Anbieter oder Admin), ruft der Baustein `onPaid` des Programms auf - das Programm
schaltet frei. Ohne Zusatzpakete (Node 18+), ohne Skripte von PayPal/Stripe im Browser (Weiterleitung).

Der Baustein kennt das Programm nicht. Er braucht nur vier Angaben: **wer zahlt**, **wer Admin ist**,
**was nach der Zahlung passiert** und **wie die App erreichbar ist**.

```
payment/
├── server/
│   ├── PaymentModule.js        einzige Schnittstelle für den Server
│   ├── PaymentStore.js         Zahlungen in <dataDir>/payments.json
│   ├── PaymentError.js
│   ├── InvoiceService.js       Rechnungen (Nummer, Umsatzsteuer, Ablage)
│   ├── InvoicePdf.js           kleiner PDF-Erzeuger
│   └── providers/              PayPalProvider, StripeProvider, BankTransferProvider
└── client/
    ├── PaymentWidget.js        Bezahlblock für Nutzer
    ├── PaymentAdmin.js         Überweisungen bestätigen (Admin)
    └── payment.css
```

## Server einbinden

```js
import { PaymentModule } from "./payment/server/PaymentModule.js";

const payments = PaymentModule.fromEnv(process.env, {
    dataDir: "./data",                       // payments.json
    productName: "MeinProgramm",             // steht in Verwendungszweck und Beschreibung
    referencePrefix: "MP",                   // Kennung MP-XXXXXX
    returnPath: "/#/konto",                  // Rückkehr nach der Zahlung (?zahlung=ok|offen|abgebrochen|fehler)
    getCustomer: async req => req.user ? { id: req.user.id, name: req.user.email, email: req.user.email } : null,
    isAdmin: req => req.user?.isAdmin === true,
    baseUrl: req => "https://meinprogramm.example.de",
    onPaid: async ({ customerId, months, amountCents, currency, method, paymentId, reference }) => {
        // Laufzeit verlängern, Bestätigung schicken ...
    },
    onEvent: async (type, payment, details) => {
        // optional: "bank-pending" (details.bank = Bankdaten -> Mail an den Kunden),
        // "paid" (details.invoice = { number, pdf } -> Rechnung mailen), "cancelled", "rejected"
    },
    invoiceDir: "./invoices"                 // optional: Rechnungen (PDF); Angaben aus LEGAL_*, INVOICE_VAT_RATE
});

// in der Anfrage-Verarbeitung (vor statischen Dateien):
if (await payments.handle(req, res, pathname)) return;
```

`onPaid` wird je Zahlung **genau einmal** aufgerufen, auch wenn Rückkehr und Webhook gleichzeitig kommen.
Gibt `onPaid` `{ periodStart, periodEnd }` zurück, steht der Leistungszeitraum auf der Rechnung.

## Guthaben aufladen (optional)

Neben der Laufzeit kann der Baustein ein Guthaben verkaufen: `creditPackages: [500, 1000, 2000]` (erlaubte Beträge in
Cent) und `creditLabel` ("KI-Guthaben für Anschreiben"). `POST /start {product: "credit", amountCents, method, ...}`
legt eine Zahlung mit `product: "credit"` und `months: 0` an; `onPaid` bekommt `product: "credit"` (das Programm
schreibt gut, kein Leistungszeitraum). Rechnung: eine Position "<Produkt> - <Bezeichnung>", Menge 1, Leistungsdatum.
`GET /mine` liefert nur Laufzeit-Zahlungen, `GET /mine?product=credit` nur Guthaben. Die Rückkehr vom Anbieter hängt
`&produkt=guthaben` an. Die Kündigung (Cancellation) berücksichtigt Guthaben nicht - Erstattung von Restguthaben
erledigt das Programm (bzw. der Admin) selbst. Browser: `new PaymentWidget(element, { product: "credit" })`.

## Rechnungen

Mit `invoiceDir` erstellt der Baustein zu jeder bezahlten Zahlung eine Rechnung (PDF, ohne Zusatzpakete):
fortlaufende Nummer `RE-<Jahr>-00001` (lückenlos, `<invoiceDir>/counter.json`), Endpreis mit herausgerechneter
Umsatzsteuer oder bei Steuersatz 0 der Hinweis auf § 19 UStG. Ablage `<invoiceDir>/<Jahr>/<Nummer>.pdf` -
den Ordner **nicht** öffentlich ausliefern. Kunde: `GET /api/payment/invoice?id=...` (nur eigene),
Admin: `GET /api/payment/admin/invoice?id=...`. Angaben des Verkäufers: `LEGAL_NAME`, `LEGAL_STREET`,
`LEGAL_CITY`, `LEGAL_EMAIL`, `LEGAL_TAX_ID` oder `LEGAL_VAT_ID`, Steuersatz `INVOICE_VAT_RATE` (Standard 19).
Bis 250 € brutto ist das eine Kleinbetragsrechnung (§ 33 UStDV); darüber verlangt `POST /start` eine vollständige
Rechnungsadresse (`billing`). Keine Rechtsberatung.

**E-Rechnung:** Zu jeder Rechnung entsteht `<invoiceDir>/<Jahr>/<Nummer>.xml` (EN 16931, Syntax UBL 2.1,
`EInvoiceXml.js`), bereits bezahlt (offener Betrag 0). Mit PLZ/Ort des Kunden und Telefon des Verkäufers
(`LEGAL_PHONE`) als XRechnung 3.0 gekennzeichnet, sonst als EN 16931. Abruf mit `&format=xml`; das Ereignis
`paid` liefert `details.invoice.xml`. `eInvoiceCheck()` nennt fehlende Angaben.

## Kündigen mit Erstattung

- `POST /admin/check {id}` (Admin): Stand einer begonnenen PayPal-/Kartenzahlung beim Anbieter abfragen. Kommt der
  Käufer nicht zurück (Fenster zu, Zertifikatsfehler), bleibt die Zahlung `redirected`; `reconcile()` fragt nach
  (bezahlt -> freischalten, VOIDED/abgelaufen bzw. nach 6 h -> `cancelled`) - automatisch beim Öffnen des Kontos
  (`/mine`, höchstens alle 30 s je Zahlung) und beim stündlichen Aufräumen (`reconcileOpen()`, Zahlungen älter als 2 min).
- `GET /contract-preview`, `POST /contract-cancel {confirm, iban?, holder?, waiveRefund?}`; Berechnung in `server/Cancellation.js`:
  Bestellung höchstens 14 Tage alt = Widerruf (voller Betrag, Nutzung dieser Bestellung endet sofort); sonst
  angefangener Monat bleibt, je voller Restmonat halber Monatspreis (auch für noch nicht begonnene Verlängerungen).
- Erstattung auf demselben Weg: PayPal `POST /v2/payments/captures/{id}/refund`, Stripe `POST /v1/refunds`
  (payment_intent aus der Checkout-Sitzung), Überweisung: braucht Kontoinhaber + gültige IBAN (Prüfziffer;
  Client prüft schon beim Tippen), sonst 400 - außer `waiveRefund: true` ("Ohne Kontoangaben kündigen"): Status `waived`,
  `waivedCents`, keine Erstattung/Rechnungskorrektur. Mit IBAN Status `open`: der Admin überweist einzeln (Daten
  zum Kopieren und GiroCode für die Banking-App, Freigabe per pushTAN) und bestätigt mit `POST /admin/refund-done {id}`;
  fehlgeschlagene automatische Erstattungen ebenso.
- Danach Rechnungskorrektur `RK-<Jahr>-00001` (PDF + UBL CreditNote 381 mit Bezug auf die Rechnung), Ereignis
  `refund` (details.refund, details.correction mit pdf/xml) für Mails an Kunde und Betreiber.
- `options.onCancel({customerId, accessUntil, deleteData, deleteNow, withdrawal, refundCents, waivedCents, refunds, withdrawalRecord})`: Programm kürzt die bezahlte Zeit. Mit `onCancel` gibt es beim Kündigen keine einzelnen Ereignisse `refund`/`withdrawal`: `refunds` (`[{payment, refund, correction}]`, `correction` mit `number`, `pdf`, `xml`) und `withdrawalRecord` kommen gesammelt hier an, damit der Kunde **eine** Mail bekommt. Spätere Erstattungen (Admin "Überwiesen", "Erneut versuchen") melden sich weiter einzeln als `refund`.
- `options.onCancelNotify(info)` (optional): Sammelmail zur Kündigung. Kommt, sobald alle Erstattungen erledigt oder ausgereizt sind (`info.email`, `refunds` mit Rechnungskorrekturen, `withdrawalRecord`). Ohne diese Option wird `onCancel` mit `notify: true, onlyNotify: true` aufgerufen; beim Kündigen selbst kommt `onCancel` mit `notify: false` (nur Zeit kürzen).
- Erstattung bei Störung von PayPal/Stripe (5xx, 429, Zeitüberschreitung): bis zu 5 Versuche im Abstand von 30 s (`options.refundRetryMs`), danach stündlich über `reconcileOpen()`. Stände: `retrying`, `failed` (mit `attempts`, `nextAttemptAt`, `transient`).
- Client: `client/CancelWidget.js` (Vorschau, optionale IBAN, Bestätigung); `PaymentWidget` zeigt Erstattungen
  und Rechnungskorrekturen in der Zahlungsliste.

## Bestellen und Widerruf

- **Bestellen (§ 312j BGB):** `POST /start` verlangt `acceptTerms: true` (AGB) und gesondert `earlyStart: true`
  (Leistung beginnt vor Ende der Widerrufsfrist, Wertersatz bei Widerruf). Beides wird mit Zeitpunkt an der Zahlung
  gespeichert (`consent`). Das Widget zeigt Zusammenfassung und den Knopf "Zahlungspflichtig bestellen".
  Links zu AGB/Widerruf: Option `links` (Standard `#/agb`, `#/widerruf`, `#/widerrufen`).
- **Widerrufsfunktion (§ 356a BGB):** `client/WithdrawalForm.js` (zweistufig: Angaben, dann "Widerruf bestätigen"),
  `POST /withdraw {name, contract, email}` ohne Anmeldung (5 je IP und Stunde). Ablage `<dataDir>/withdrawals.json`,
  Zuordnung über die Kennung (z.B. BM-ABC123). Das Programm muss im Ereignis `withdrawal` sofort eine
  Eingangsbestätigung mit Inhalt, Datum und Uhrzeit schicken. Admin: `GET /admin/withdrawals`,
  `POST /admin/withdrawal-done {id}`; die Erstattung erfolgt von Hand.

## Browser einbinden

```html
<link rel="stylesheet" href="payment/client/payment.css">
<div id="paymentBlock"></div>
<script type="module">
    import { PaymentWidget } from "./payment/client/PaymentWidget.js";
    new PaymentWidget(document.querySelector("#paymentBlock"), {
        qrSvg: text => myQrLibrary(text),   // optional: GiroCode für Überweisungen
        onPaid: () => location.reload()      // optional
    }).render();
</script>
```

Admin: `new PaymentAdmin(element).render()` aus `payment/client/PaymentAdmin.js`.
Der Ordner `payment/client/` muss öffentlich ausgeliefert werden, `payment/server/` nicht.

## Einstellungen (Umgebungsvariablen, `fromEnv`)

| Variable | Bedeutung |
|---|---|
| `PAYMENT_PRICE_CENTS_PER_MONTH` | Preis je Monat in Cent (Standard 200) |
| `PAYMENT_CURRENCY` | Währung (Standard EUR) |
| `PAYMENT_MIN_MONTHS`, `PAYMENT_MAX_MONTHS` | Laufzeit (Standard 1-24) |
| `PAYPAL_MODE` | `sandbox` (Test) oder `live` - wählt den Satz Zugangsdaten |
| `PAYPAL_SANDBOX_CLIENT_ID`, `PAYPAL_SANDBOX_CLIENT_SECRET`, `PAYPAL_SANDBOX_WEBHOOK_ID` | Sandbox-App bei developer.paypal.com |
| `PAYPAL_LIVE_CLIENT_ID`, `PAYPAL_LIVE_CLIENT_SECRET`, `PAYPAL_LIVE_WEBHOOK_ID` | Live-App; Webhook `.../api/payment/webhook/paypal` (CHECKOUT.ORDER.APPROVED, PAYMENT.CAPTURE.COMPLETED) |
| `STRIPE_MODE` | `test` oder `live` - wählt den Schlüssel |
| `STRIPE_TEST_SECRET_KEY`, `STRIPE_TEST_WEBHOOK_SECRET` | optional, `sk_test_...`, Test-Webhook |
| `STRIPE_LIVE_SECRET_KEY`, `STRIPE_LIVE_WEBHOOK_SECRET` | optional, `sk_live_...`; Webhook `.../api/payment/webhook/stripe` (checkout.session.completed) |
| (älter) `PAYPAL_CLIENT_ID` ..., `STRIPE_SECRET_KEY` ... | gelten für den eingestellten Modus weiter; im Adminbereich gepflegte werden beim Start umgezogen |

Test und Live: Jede Zahlung merkt sich ihren Modus (`providerMode`). Abbuchen, Nachfragen, Erstattungen und
Webhooks nutzen immer die Zugangsdaten, mit denen sie begonnen wurde - Umschalten ist jederzeit möglich.
Testzahlungen bekommen eigene Rechnungsnummern `TEST-<Jahr>-00001` (Korrekturen `TESTK-...`), die echten
Nummern bleiben lückenlos; `config().testMode` zeigt Kunden einen Hinweis.
| `BANK_HOLDER`, `BANK_IBAN`, `BANK_BIC`, `BANK_NAME` | Bankverbindung für Überweisungen |
| `INVOICE_VAT_RATE` | Umsatzsteuer in Prozent für Rechnungen (Standard 19; 0 = Kleinunternehmer) |
| `LEGAL_NAME`, `LEGAL_STREET`, `LEGAL_CITY`, `LEGAL_EMAIL`, `LEGAL_TAX_ID`, `LEGAL_VAT_ID` | Verkäufer auf der Rechnung |
| `PAYPAL_API_BASE`, `STRIPE_API_BASE` | nur für Tests (nachgemachte Anbieter) |

Eine Zahlungsart erscheint nur, wenn ihre Angaben gesetzt sind.

## Routen (`/api/payment/...`)

| Route | Zweck |
|---|---|
| `GET /config` | Preis, Laufzeiten, Zahlungsarten, Steuersatz, Links |
| `POST /start {months, method, acceptTerms, earlyStart, billing?}` | `paypal`/`card`: `redirectUrl`; `bank`: Bankdaten |
| `GET /mine` | eigene Zahlungen mit Status, zuletzt verwendete Rechnungsadresse |
| `POST /withdraw {name, contract, email}` | Widerruf erklären (ohne Anmeldung) |
| `POST /cancel {id}` | eigene offene Überweisung zurückziehen |
| `GET /return/paypal`, `/return/stripe`, `/return/cancel` | Rückkehr vom Anbieter |
| `POST /webhook/paypal`, `/webhook/stripe` | Nachrichten der Anbieter (Signatur wird geprüft) |
| `GET /invoice?id=...&format=pdf\|xml` | Rechnung (PDF) bzw. E-Rechnung (XML) einer eigenen Zahlung |
| `GET /admin/list`, `POST /admin/confirm {id}`, `POST /admin/reject {id}`, `GET /admin/invoice?id=...&format=...`, `GET /admin/withdrawals`, `POST /admin/withdrawal-done {id}` | nur Admin |

## Sicherheit

- Betrag und Laufzeit rechnet nur der Server; beim Anbieter wird Betrag, Währung und Zahlungs-Id geprüft.
- Webhooks: PayPal über die PayPal-API geprüft, Stripe über die HMAC-Signatur (höchstens 5 Minuten alt).
- Jede Zahlung schaltet einmal frei; Kunden sehen nur ihre eigenen Zahlungen.
- Kartendaten erreichen den eigenen Server nie (Zahlung auf den Seiten von PayPal/Stripe).

## Test

`node testdata/run-payment-test.mjs` (nachgemachtes PayPal und Stripe).
