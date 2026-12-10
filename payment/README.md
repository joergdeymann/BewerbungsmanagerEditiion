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
        // optional: "bank-pending" (details.bank = Bankdaten -> Mail an den Kunden), "paid", "cancelled", "rejected"
    }
});

// in der Anfrage-Verarbeitung (vor statischen Dateien):
if (await payments.handle(req, res, pathname)) return;
```

`onPaid` wird je Zahlung **genau einmal** aufgerufen, auch wenn Rückkehr und Webhook gleichzeitig kommen.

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
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | App bei developer.paypal.com |
| `PAYPAL_MODE` | `sandbox` (Test) oder `live` |
| `PAYPAL_WEBHOOK_ID` | Webhook `.../api/payment/webhook/paypal` (Ereignisse CHECKOUT.ORDER.APPROVED, PAYMENT.CAPTURE.COMPLETED) |
| `STRIPE_SECRET_KEY` | optional, `sk_test_...`/`sk_live_...` |
| `STRIPE_WEBHOOK_SECRET` | Webhook `.../api/payment/webhook/stripe` (checkout.session.completed) |
| `BANK_HOLDER`, `BANK_IBAN`, `BANK_BIC`, `BANK_NAME` | Bankverbindung für Überweisungen |
| `PAYPAL_API_BASE`, `STRIPE_API_BASE` | nur für Tests (nachgemachte Anbieter) |

Eine Zahlungsart erscheint nur, wenn ihre Angaben gesetzt sind.

## Routen (`/api/payment/...`)

| Route | Zweck |
|---|---|
| `GET /config` | Preis, Laufzeiten, Zahlungsarten |
| `POST /start {months, method}` | `paypal`/`card`: `redirectUrl`; `bank`: Bankdaten |
| `GET /mine` | eigene Zahlungen mit Status |
| `POST /cancel {id}` | eigene offene Überweisung zurückziehen |
| `GET /return/paypal`, `/return/stripe`, `/return/cancel` | Rückkehr vom Anbieter |
| `POST /webhook/paypal`, `/webhook/stripe` | Nachrichten der Anbieter (Signatur wird geprüft) |
| `GET /admin/list`, `POST /admin/confirm {id}`, `POST /admin/reject {id}` | nur Admin |

## Sicherheit

- Betrag und Laufzeit rechnet nur der Server; beim Anbieter wird Betrag, Währung und Zahlungs-Id geprüft.
- Webhooks: PayPal über die PayPal-API geprüft, Stripe über die HMAC-Signatur (höchstens 5 Minuten alt).
- Jede Zahlung schaltet einmal frei; Kunden sehen nur ihre eigenen Zahlungen.
- Kartendaten erreichen den eigenen Server nie (Zahlung auf den Seiten von PayPal/Stripe).

## Test

`node testdata/run-payment-test.mjs` (nachgemachtes PayPal und Stripe).
