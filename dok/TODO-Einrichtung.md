# TODO: Was noch von Hand einzustellen ist

> **Webhosting mit Plesk (z.B. netcup Webhosting 4000):** statt der Abschnitte zu eigenem Server, Dienst und nginx
> gilt `dok/PLESK-Einrichtung.md` (Admin-Anmeldung mit Schlüssel, geplante Aufgabe für das Aufräumen).

> **Bequemer im Adminbereich:** `/admin/` &rarr; Reiter **Einrichtung** führt Schritt für Schritt durch diese
> Liste, mit Eingabefeldern (gelten sofort), Testmail, Verbindungsprüfung PayPal/Stripe, Musterrechnung und
> Haken je Schritt. Diese Datei ist die Fassung zum Ausdrucken.

Stand: 10.12.2026. Alles, was das Programm nicht selbst kann: Konten bei Anbietern, Zugangsdaten,
Server-Einstellungen, rechtliche Prüfung. Die Einstellungen stehen (außer wo anders angegeben) in
**`/etc/bewerbungsmanager.env`** auf dem Server - Vorlage: `dok/bewerbungsmanager.env.example`.
Nach jeder Änderung dort: `sudo systemctl restart bewerbungsmanager`.

Abhaken: `- [ ]` -> `- [x]`

---

## 1. Server bei netcup

- [ ] **VPS oder Root-Server** buchen (kein reines Webhosting - dort laufen weder Node noch Chrome).
      Wo: netcup Kundencenter (CCP) -> Produkte.
- [ ] **Vertrag zur Auftragsverarbeitung (AVV)** mit netcup abschließen.
      Wo: netcup CCP -> Stammdaten -> Auftragsverarbeitung. (Pflicht nach DSGVO, steht so in der Datenschutzerklärung.)
- [ ] **Domain** auf den Server zeigen lassen (A-Eintrag, ggf. AAAA für IPv6).
      Wo: netcup CCP -> Domains -> DNS. Beispiel: `bewerbung.example.de -> <IP des Servers>`.
- [ ] **Node.js 22** installieren und prüfen: `node -v`.
- [ ] **Programm einrichten** nach der Anleitung oben in `dok/bewerbungsmanager.service`
      (Benutzer `bewerbung`, Ordner `/opt/bewerbungsmanager`, `mkdir -p documents data invoices && touch error.log`,
      Dienst aktivieren).
- [ ] **Firewall**: nur 22 (SSH), 80 und 443 offen; Port 3000 **nicht** von außen.
      `sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable`
- [ ] **Datensicherung** des Servers einrichten - mindestens die Ordner `data/` (Konten, Zahlungen) und
      `documents/` (Dateien) täglich wegsichern (z.B. netcup-Snapshots oder `restic`/`rsync` auf ein
      anderes Ziel). Ohne Sicherung sind bei einem Plattenschaden alle Konten weg.

## 2. Webserver (nginx) und HTTPS

- [ ] `dok/nginx-bewerbungsmanager.conf`, **Variante B**, nach `/etc/nginx/sites-available/bewerbungsmanager`,
      Domain eintragen, aktivieren, `sudo nginx -t && sudo systemctl reload nginx`.
- [ ] **Zertifikat**: `sudo certbot --nginx -d bewerbung.example.de` (erneuert sich danach selbst).
- [ ] Prüfen, dass die Zeile `proxy_set_header X-Forwarded-For ...` drin ist (sonst ist jeder Besucher Admin).
- [ ] **Protokolle**: nginx-Logs nach 14 Tagen löschen (Debian: `/etc/logrotate.d/nginx`, `rotate 14`) -
      so steht es in der Datenschutzerklärung (`LEGAL_LOG_DAYS`).

## 3. Grundeinstellungen (`/etc/bewerbungsmanager.env`)

- [ ] `APP_URL=https://bewerbung.example.de` - für Links in Mails, Passkeys und die Rückkehr von PayPal/Stripe.
- [ ] `HOST=127.0.0.1` und `PORT=3000` (so lassen).
- [ ] Datei schützen: `sudo chmod 600 /etc/bewerbungsmanager.env` (enthält Kennwörter und Schlüssel).

## 4. E-Mail-Versand (netcup-Postfach)

- [ ] Postfach anlegen, z.B. `bewerbung@example.de`.
      Wo: netcup CCP -> Produkte -> Webhosting/Mail bzw. Webmail-Verwaltung.
- [ ] Mailserver-Namen nachsehen (steht beim Postfach, z.B. `mxf9a1.netcup.net`).
- [ ] Eintragen: `SMTP_HOST`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM=Bewerbungsmanager <bewerbung@example.de>`.
- [ ] Test: In der App unter "Anmelden" die eigene Adresse eingeben - kommt der Link an?
      (Ohne SMTP stehen die Mails in `data/mail/` und in `journalctl -u bewerbungsmanager`.)
- [ ] Damit Mails nicht im Spam landen: **SPF/DKIM/DMARC** für die Domain prüfen (netcup CCP -> DNS).

## 5. Impressum, Datenschutz, Footer

- [ ] Eintragen: `LEGAL_NAME`, `LEGAL_STREET`, `LEGAL_CITY` (Format "12345 Ort"), `LEGAL_EMAIL`, `LEGAL_PHONE`
      (für E-Rechnungen im Format XRechnung Pflicht). Erscheint im Impressum, in der Datenschutzerklärung,
      in AGB/Widerrufsbelehrung und einzeilig im Footer.
- [ ] Danach die Seiten `#/impressum` und `#/datenschutz` ansehen: keine gelb markierten Stellen mehr.
- [ ] Texte anpassen, falls nötig: `legal/impressum.html`, `legal/datenschutz.html`.
- [ ] **AGB und Widerrufsbelehrung - MUSTER, MÜSSEN ANGEPASST WERDEN:** `legal/agb.html`, `legal/widerruf.html`
      (Seiten `#/agb`, `#/widerruf`). Einfache Muster, keine Rechtsberatung. Vor der ersten echten Zahlung
      anpassen und rechtlich prüfen lassen. Siehe Adminbereich, Schritt "AGB und Widerruf".
- [ ] **Rechtlich prüfen lassen** (Anwalt oder z.B. IHK/Händlerbund) - ich bin kein Anwalt. Schon eingebaut, aber
      mit prüfen lassen:
  - [ ] **Bestellablauf**: Zahlungsart wählen (Logo/Symbol), Zusammenfassung mit Laufzeit, Gesamtpreis und Steuer,
        Haken AGB, gesonderter Haken "Leistung sofort beginnen / Wertersatz bei Widerruf", Knopf
        "Zahlungspflichtig bestellen" (§ 312j BGB). Bestellbestätigung per Mail mit AGB und Widerrufsbelehrung.
  - [ ] **Widerrufsfunktion** (§ 356a BGB, Pflicht seit 19.06.2026): "Vertrag widerrufen" unten auf jeder Seite,
        zweistufig ("Widerruf bestätigen"), sofortige Eingangsbestätigung per Mail. Widerrufe im Adminbereich
        unter "Zahlungen & Rechnungen" bearbeiten (Erstattung von Hand, innerhalb 14 Tagen).
  - [ ] **Preisangabe**: 2,00 € je Monat - mit Hinweis zur Umsatzsteuer (bei Kleinunternehmerregelung:
        "Kein Ausweis der Umsatzsteuer gemäß § 19 UStG").
  - [ ] **Rechnungen**: werden automatisch erstellt (PDF und E-Rechnung XML nach EN 16931, bei vollständigen
        Angaben XRechnung 3.0; fortlaufende Nummer, mit Umsatzsteuer oder Hinweis § 19 UStG) und dem Kunden
        geschickt, Kopie an `INVOICE_COPY_EMAIL` (sonst `LEGAL_EMAIL`); Ausfertigung in `invoices/`. Einstellen:
        `INVOICE_VAT_RATE` (19 oder 0 bei Kleinunternehmerregelung), `LEGAL_TAX_ID` bzw. `LEGAL_VAT_ID`.
        Musterrechnung und "E-Rechnung prüfen" im Adminbereich. `invoices/` in die Datensicherung aufnehmen.
        Anschrift des Kunden: bis 250 € nicht nötig (Kleinbetragsrechnung), darüber fragt das Programm sie ab.

## 6. Bezahlen

Preis: `PAYMENT_PRICE_CENTS_PER_MONTH=200` (2 €), Laufzeit `PAYMENT_MIN_MONTHS=1`, `PAYMENT_MAX_MONTHS=24`.
Tipp: Wegen der festen Gebühren je Zahlung (PayPal 0,39 €, Stripe 0,25 €) lohnt sich bei 2 € eine
Mindestlaufzeit, z.B. `PAYMENT_MIN_MONTHS=3`.

### 6a. PayPal (PayPal-Konto und Kreditkarte als Gast)
- [ ] **PayPal-Geschäftskonto** (kostenlos) anlegen bzw. Privatkonto umwandeln: paypal.com/de/business.
- [ ] **App anlegen** im Entwicklerbereich: developer.paypal.com -> Apps & Credentials -> "Create App".
      Erst **Sandbox** (Testgeld), später **Live**.
- [ ] Eintragen: `PAYPAL_SANDBOX_CLIENT_ID`, `PAYPAL_SANDBOX_CLIENT_SECRET` (später auch `PAYPAL_LIVE_...`), `PAYPAL_MODE=sandbox` bzw. `live` schaltet um.
- [ ] **Webhook** anlegen (bei der App -> Webhooks -> Add Webhook):
      URL `https://bewerbung.example.de/api/payment/webhook/paypal`,
      Ereignisse `CHECKOUT.ORDER.APPROVED` und `PAYMENT.CAPTURE.COMPLETED`.
      Die angezeigte **Webhook-ID** eintragen: `PAYPAL_SANDBOX_WEBHOOK_ID` bzw. `PAYPAL_LIVE_WEBHOOK_ID`.
      (Sorgt dafür, dass auch freigeschaltet wird, wenn jemand nach dem Zahlen den Tab schließt.)
- [ ] **Testzahlung** mit Sandbox-Käuferkonto (developer.paypal.com -> Sandbox -> Accounts).
- [ ] Für den echten Betrieb: Live-Zugangsdaten eintragen, `PAYPAL_MODE=live`, Live-Webhook anlegen.

### 6b. Stripe (Kreditkarte, optional)
Ohne Stripe läuft "Mit Kreditkarte bezahlen" über die Gastzahlung von PayPal.
- [ ] Konto anlegen: dashboard.stripe.com (Firmen-/Personendaten, Bankkonto für Auszahlungen, Identitätsprüfung).
- [ ] **Geheimen Schlüssel** kopieren (Entwickler -> API-Schlüssel; erst Testmodus `sk_test_...`, später `sk_live_...`):
      `STRIPE_TEST_SECRET_KEY` bzw. `STRIPE_LIVE_SECRET_KEY` (`STRIPE_MODE` schaltet um).
- [ ] **Webhook** anlegen (Entwickler -> Webhooks): URL `https://bewerbung.example.de/api/payment/webhook/stripe`,
      Ereignisse `checkout.session.completed` und `checkout.session.async_payment_succeeded`.
      Signatur-Geheimnis (`whsec_...`) eintragen: `STRIPE_TEST_WEBHOOK_SECRET` bzw. `STRIPE_LIVE_WEBHOOK_SECRET`.
- [ ] Zahlungsarten im Dashboard wählen (Einstellungen -> Zahlungsmethoden; Karte, ggf. Apple/Google Pay).
- [ ] Testzahlung mit Testkarte `4242 4242 4242 4242`, beliebiges Datum in der Zukunft, beliebige Prüfziffer.

### 6c. Überweisung
- [ ] Bankverbindung eintragen: `BANK_HOLDER`, `BANK_IBAN`, `BANK_BIC`, `BANK_NAME`.
- [ ] Ablauf im Alltag: Kontoauszug prüfen -> Verwendungszweck enthält die Kennung `BM-XXXXXX` ->
      Admin-Seite (Abschnitt "Zahlungen") -> **"Eingang bestätigen"** (schaltet frei, Kunde bekommt Mail)
      oder "Ablehnen".

### 6d. Erinnerungsmails bei abgelaufener Zahlung
- [ ] Optional eigenen Text für die Erinnerungen: `PAYMENT_INFO=...` (sonst Hinweis auf "Laufzeit kaufen"
      auf der Konto-Seite). Erinnerungen gehen an Tag 20, 40 und 58 nach Ablauf raus, gelöscht wird an Tag 60.

## 7. Admin-Zugang

- [ ] Admin-Seite und Projektdaten gibt es nur direkt am Server. Von zu Hause:
      `ssh -L 3000:127.0.0.1:3000 benutzer@server`, dann am PC `http://127.0.0.1:3000/admin/`.
      Dort: Konten (bezahlt bis), Zahlungen (Überweisungen bestätigen), Seed/Backup.
- [ ] SSH absichern: Anmeldung nur mit Schlüssel, Kennwort-Anmeldung aus (`/etc/ssh/sshd_config`:
      `PasswordAuthentication no`).

## 8. Optional

- [ ] **Testdaten-Repository**: gesammelte Beispielseiten automatisch ins private GitHub-Repository übertragen -
      Umgebungsvariable `TESTDATA_GITHUB_TOKEN` (optional `TESTDATA_GITHUB_REPO`, `TESTDATA_GITHUB_BRANCH`), Anleitung im
      Adminbereich → Einrichtung → "Testdaten-Repository".
- [ ] **Lesezeichen** "Stelle importieren" auf der neuen Adresse neu anlegen (Reiter Import) - das alte zeigt auf localhost.

## 9. Abschluss-Test auf dem Server

- [ ] Seite über https öffnen, Footer zeigt die Firmendaten.
- [ ] Konto anlegen (Mail kommt an), Passkey einrichten, abmelden, wieder anmelden.
- [ ] Testzahlung PayPal-Sandbox, Stripe-Testkarte, Überweisung + "Eingang bestätigen" - "Bezahlt bis" stimmt.
- [ ] Zweites Gerät: mit Passkey anmelden, Bewerbungen sind da.
- [ ] `https://bewerbung.example.de/AI/README.md` und `/admin/` liefern **404** (von außen gesperrt).
