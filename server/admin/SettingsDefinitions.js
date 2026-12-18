// server/admin/SettingsDefinitions.js
/**
 * Alle Einstellungen, die im Adminbereich gepflegt werden können (Name der Umgebungsvariable, Gruppe,
 * Beschriftung, Art, Hilfe). Die Gruppen entsprechen den Schritten der Einrichtungsanleitung.
 * type: text | email | url | number | secret | select | textarea; required: für "Schritt vollständig".
 */
export const SETTINGS = [
    { key: "APP_URL", group: "basis", label: "Adresse der App", type: "url", required: true, placeholder: "https://bewerbung.example.de", help: "Öffentliche Adresse mit https, ohne / am Ende. Wird für Links in Mails, Passkeys und die Rückkehr von PayPal/Stripe gebraucht." },

    { key: "SMTP_HOST", group: "mail", label: "Mailserver", type: "text", required: true, placeholder: "mxf9a1.netcup.net", help: "Steht im netcup-Kundencenter beim Postfach. Leer = Mails werden nur gespeichert (data/mail/)." },
    { key: "SMTP_PORT", group: "mail", label: "Port", type: "select", options: [["465", "465 (verschlüsselt, empfohlen)"], ["587", "587 (STARTTLS)"]], placeholder: "465" },
    { key: "SMTP_USER", group: "mail", label: "Benutzer (Postfach)", type: "email", required: true, placeholder: "bewerbung@example.de" },
    { key: "SMTP_PASS", group: "mail", label: "Kennwort des Postfachs", type: "secret", required: true },
    { key: "SMTP_FROM", group: "mail", label: "Absender", type: "text", required: true, placeholder: "Bewerbungsmanager <bewerbung@example.de>", help: "Name und Adresse, wie sie beim Empfänger erscheinen. Die Adresse muss das Postfach oben sein (gleiche Domain) - sonst landen Mails eher im Spam." },
    { key: "MAIL_SIGNATURE", group: "mail", label: "Unterschrift der Mails", type: "textarea", placeholder: "Ihr Bewerbungsmanager-Team\nJörg Deymann\nbewerbungsmanager.dd-office.de", help: "Steht unter \"Mit freundlichen Grüßen\". Leer = \"Ihr Bewerbungsmanager-Team\", Name/Firma und Adresse der App. Darunter folgen automatisch Anschrift, Kontakt und Impressum." },
    { key: "MAIL_REPLY_TO", group: "mail", label: "Antworten an (optional)", type: "email", placeholder: "kontakt@example.de", help: "Wohin Antworten der Kunden gehen. Leer = Kontakt-E-Mail (LEGAL_EMAIL)." },
    { key: "SUPPORT_NOTIFY_EMAIL", group: "mail", label: "Support-Benachrichtigung an (optional)", type: "email", placeholder: "support@example.de", help: "Hierhin kommt eine kurze Mail (ohne Inhalt), wenn eine neue Support-Anfrage oder Nachricht eingeht. Leer = \"Antworten an\" bzw. Kontakt-E-Mail." },
    { key: "SMTP_CA_FILE", group: "mail", label: "Zertifikat (PEM-Datei, optional)", type: "text", placeholder: "C:\\Zertifikate\\virenscanner.pem", help: "Nur nötig, wenn der Test \"Dem Zertifikat wird nicht vertraut\" meldet (z.B. Virenscanner am eigenen PC). Vollständiger Pfad zu einer PEM-Datei. Auf dem Server leer lassen." },

    { key: "LEGAL_NAME", group: "legal", label: "Name / Firma", type: "text", required: true, placeholder: "Vorname Nachname", help: "Steht in Impressum, Datenschutz, Footer und auf jeder Rechnung." },
    { key: "LEGAL_STREET", group: "legal", label: "Straße und Hausnummer", type: "text", required: true },
    { key: "LEGAL_CITY", group: "legal", label: "PLZ und Ort", type: "text", required: true, placeholder: "12345 Musterstadt" },
    { key: "LEGAL_EMAIL", group: "legal", label: "Kontakt-E-Mail", type: "email", required: true },
    { key: "LEGAL_PHONE", group: "legal", label: "Telefon", type: "text", help: "Für E-Rechnungen im Format XRechnung Pflicht; erscheint auch im Impressum und in der Widerrufsbelehrung." },
    { key: "LEGAL_HOSTER", group: "legal", label: "Hoster (Datenschutz)", type: "text", placeholder: "netcup GmbH, Emmy-Noether-Straße 10, 76131 Karlsruhe, Deutschland" },
    { key: "LEGAL_LOG_DAYS", group: "legal", label: "Server-Protokolle löschen nach (Tagen)", type: "number", placeholder: "14" },
    { key: "LEGAL_DATE", group: "legal", label: "Stand der Datenschutzerklärung", type: "text", placeholder: "Dezember 2026" },

    { key: "INVOICE_VAT_RATE", group: "tax", label: "Umsatzsteuer auf Rechnungen", type: "select", required: true, options: [["19", "19 % (Regelsteuersatz)"], ["7", "7 % (ermäßigt)"], ["0", "0 % - Kleinunternehmer (§ 19 UStG), keine Umsatzsteuer"]], placeholder: "19", help: "Kleinunternehmer dürfen keine Umsatzsteuer ausweisen - sonst schulden sie sie trotzdem (§ 14c UStG)." },
    { key: "LEGAL_TAX_ID", group: "tax", label: "Steuernummer", type: "text", placeholder: "12/345/67890", help: "Vom Finanzamt. Steht auf der Rechnung, wenn keine USt-IdNr. eingetragen ist." },
    { key: "LEGAL_VAT_ID", group: "tax", label: "USt-IdNr. (optional)", type: "text", placeholder: "DE123456789", help: "Falls vorhanden, steht sie statt der Steuernummer auf der Rechnung." },
    { key: "INVOICE_COPY_EMAIL", group: "tax", label: "Rechnungskopie an (E-Mail)", type: "email", placeholder: "buchhaltung@example.de", help: "Jede Rechnung (PDF und E-Rechnung XML) geht als Kopie an diese Adresse, ebenso Hinweise auf Widerrufe. Leer = Kontakt-E-Mail (LEGAL_EMAIL)." },

    { key: "PAYMENT_PRICE_CENTS_PER_MONTH", group: "price", label: "Preis je Monat (in Cent, brutto)", type: "number", required: true, placeholder: "200", help: "200 = 2,00 €. Ist der Endpreis inkl. Umsatzsteuer." },
    { key: "PAYMENT_MIN_MONTHS", group: "price", label: "Mindestlaufzeit (Monate)", type: "number", placeholder: "1", help: "Wegen der festen Gebühren je Zahlung (PayPal 0,39 €, Stripe 0,25 €) lohnen sich z.B. 3 Monate." },
    { key: "PAYMENT_MAX_MONTHS", group: "price", label: "Höchstlaufzeit (Monate)", type: "number", placeholder: "24" },
    { key: "PAYMENT_INFO", group: "price", label: "Zusatztext in Erinnerungsmails", type: "textarea", help: "Optional. Sonst Hinweis auf \"Laufzeit kaufen\" auf der Konto-Seite." },

    { key: "PAYPAL_MODE", group: "paypal", label: "Modus (gilt sofort)", type: "select", required: true, options: [["sandbox", "Sandbox (Test mit Spielgeld)"], ["live", "Live (echtes Geld)"]], placeholder: "sandbox", help: "Schaltet zwischen den beiden Zugangsdaten unten um. Begonnene Zahlungen laufen mit ihren Zugangsdaten zu Ende." },
    { key: "PAYPAL_SANDBOX_CLIENT_ID", group: "paypal", label: "Sandbox: Client-ID", type: "text", help: "developer.paypal.com -> Apps & Credentials, Schalter \"Sandbox\"." },
    { key: "PAYPAL_SANDBOX_CLIENT_SECRET", group: "paypal", label: "Sandbox: Secret", type: "secret" },
    { key: "PAYPAL_SANDBOX_WEBHOOK_ID", group: "paypal", label: "Sandbox: Webhook-ID", type: "text", help: "Damit auch freigeschaltet wird, wenn jemand nach dem Zahlen den Tab schließt." },
    { key: "PAYPAL_LIVE_CLIENT_ID", group: "paypal", label: "Live: Client-ID", type: "text", help: "developer.paypal.com -> Apps & Credentials, Schalter \"Live\"." },
    { key: "PAYPAL_LIVE_CLIENT_SECRET", group: "paypal", label: "Live: Secret", type: "secret" },
    { key: "PAYPAL_LIVE_WEBHOOK_ID", group: "paypal", label: "Live: Webhook-ID", type: "text" },

    { key: "STRIPE_MODE", group: "stripe", label: "Modus (gilt sofort)", type: "select", options: [["test", "Test (Testkarten, kein echtes Geld)"], ["live", "Live (echtes Geld)"]], placeholder: "test", help: "Schaltet zwischen den beiden Schlüsseln unten um. Kein Schlüssel im gewählten Modus = Kreditkarte läuft über PayPal." },
    { key: "STRIPE_TEST_SECRET_KEY", group: "stripe", label: "Test: Geheimer Schlüssel", type: "secret", help: "sk_test_..." },
    { key: "STRIPE_TEST_WEBHOOK_SECRET", group: "stripe", label: "Test: Webhook-Signatur", type: "secret", help: "whsec_... (vom Test-Webhook)" },
    { key: "STRIPE_LIVE_SECRET_KEY", group: "stripe", label: "Live: Geheimer Schlüssel", type: "secret", help: "sk_live_..." },
    { key: "STRIPE_LIVE_WEBHOOK_SECRET", group: "stripe", label: "Live: Webhook-Signatur", type: "secret", help: "whsec_... (vom Live-Webhook)" },

    { key: "AI_API_KEY", group: "ai", label: "Mistral: API-Schlüssel", type: "secret", help: "Mistral: Admin → API → API-Schlüssel → Neuer Schlüssel. Leer = nur kostenloser Weg über einen KI-Chat und eigene Schlüssel der Benutzer." },
    { key: "AI_MODEL", group: "ai", label: "Modell", type: "text", placeholder: "mistral-small-latest", help: "Leer = mistral-small-latest (günstig, gutes Deutsch). Besser, aber teurer: mistral-medium-latest." },
    { key: "AI_PRICE_CENTS", group: "ai", label: "Preis je Anschreiben (Cent, brutto)", type: "number", placeholder: "5", help: "Wird vom KI-Guthaben des Kunden abgebucht (Aufladen mit 5, 10 oder 20 €). Mistral kostet je Anschreiben grob 0,1 bis 0,3 Cent, dazu kommen Umsatzsteuer und die Gebühren beim Aufladen - der Rechner darunter zeigt, was bleibt." },

    { key: "AI_COST_INPUT", group: "ai", label: "Mistral-Preis Eingabe (€ je 1 Mio. Tokens, optional)", type: "text", placeholder: "automatisch", help: "Leer lassen = automatisch: der Server holt die Preise des Modells monatlich (Preisliste von LiteLLM, umgerechnet mit dem EZB-Kurs) - Stand im Adminbereich → KI. Nur eintragen, wenn du einen festen Preis vorgeben willst." },
    { key: "AI_COST_OUTPUT", group: "ai", label: "Mistral-Preis Ausgabe (€ je 1 Mio. Tokens, optional)", type: "text", placeholder: "automatisch", help: "Leer lassen = automatisch (monatlich)." },

    { key: "ANTHROPIC_API_KEY", group: "ai", label: "Claude: API-Schlüssel (fehlende Felder beim Import)", type: "secret", help: "console.anthropic.com → API Keys → Create Key. Damit erscheint beim Import der Knopf \"Fehlende Felder mit KI ergänzen\" für angemeldete Benutzer (kostenlos für sie, die Kosten trägst du; Grenze je Konto und Tag unten). Leer = Knopf nicht sichtbar." },
    { key: "ANTHROPIC_MODEL", group: "ai", label: "Claude: Modell", type: "text", placeholder: "claude-haiku-5-5", help: "Leer = claude-haiku-5-5 (schnell und günstig, reicht zum Auslesen von Feldern)." },
    { key: "AI_FILL_DAILY_LIMIT", group: "ai", label: "KI-Ergänzungen je Konto und Tag", type: "number", placeholder: "30", help: "Schützt vor Missbrauch und hält die Kosten planbar. 0 = keine." },
    { key: "ANTHROPIC_COST_INPUT", group: "ai", label: "Claude-Preis Eingabe (€ je 1 Mio. Tokens, optional)", type: "text", placeholder: "wie Mistral", help: "Nur für die Kostenübersicht im Adminbereich → KI. Den aktuellen Preis des Modells bei Anthropic nachsehen." },
    { key: "ANTHROPIC_COST_OUTPUT", group: "ai", label: "Claude-Preis Ausgabe (€ je 1 Mio. Tokens, optional)", type: "text", placeholder: "wie Mistral", help: "Nur für die Kostenübersicht." },

    { key: "LANGUAGETOOL_URL", group: "ai", label: "Eigener LanguageTool-Server (optional)", type: "url", placeholder: "http://127.0.0.1:8081", help: "Für die Rechtschreibprüfung im Anschreiben. Leer = kostenlose öffentliche Prüfung von LanguageTool (nur auf Knopfdruck, max. 20 je Minute). Mit eigenem Server (z.B. Docker auf einem VPS, nicht auf Webhosting) prüft die App auch automatisch." },

    { key: "BANK_HOLDER", group: "bank", label: "Kontoinhaber", type: "text", required: true },
    { key: "BANK_IBAN", group: "bank", label: "IBAN", type: "text", required: true, placeholder: "DE00 0000 0000 0000 0000 00" },
    { key: "BANK_BIC", group: "bank", label: "BIC", type: "text" },
    { key: "BANK_NAME", group: "bank", label: "Bank", type: "text" }
];

export const SETTINGS_BY_KEY = Object.fromEntries(SETTINGS.map(setting => [setting.key, setting]));
