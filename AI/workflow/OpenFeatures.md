# Offene Funktionen (Ideen und größere Vorhaben)

Hier stehen größere Funktionen, die noch nicht umgesetzt sind und bei denen erst entschieden wird, ob und
wann. Kleine, klar beschriebene Aufgaben gehören in `todo.md`. Eine Funktion wandert aus dieser Datei in
`todo.md`, sobald sie beschlossen ist, und wird hier gestrichen, wenn sie umgesetzt ist (Eintrag im Log).

Stand: 2026-12-10

## Firmenseite mit dem Chrome des Servers laden (Rückfall für Seiten mit JavaScript)

> Hinweis 2026-12-18: Das Server-Chrome (`/api/browser-fetch`, `BrowserSession`) ist entfernt (LinkedIn nur noch
> über das Lesezeichen). Diese Idee bräuchte also einen neuen, eigenen Abruf mit Chrome - nur für Firmen-Websites,
> nie für Jobbörsen (`shared/JobBoardConstants.js`).

**Ziel:** Fotos der Ansprechpartner und weitere Angaben von Firmenseiten, deren Inhalt erst im Browser
entsteht (nachgeladene Galerien, Karussells, Seiten, die nur mit JavaScript Text zeigen).

**Heute:** Die Firmenseite und ihre Unterseiten (Kontakt, Team, Karriere, Impressum) werden mit einem
einfachen Abruf des Servers (`/api/fetch-url`) geladen, also ohne JavaScript. Schon umgesetzt, um mehr
herauszuholen: Bilder aus `<noscript>`, `<picture><source>` und `data-src`. Der Chrome-Abruf des Servers
(`/api/browser-fetch`, `BrowserSession`) ist auf LinkedIn-Adressen beschränkt (`BrowserConstants.HOST_REGEX`).

**Idee:** Liefert der einfache Abruf der Firmenseite kaum Text oder keine Bilder, wird sie als Rückfall im
Chrome des Servers geladen und wie bisher ausgewertet.

**Voraussetzungen und Risiken (vor einer Entscheidung klären):**
- `/api/browser-fetch` müsste für Adressen außerhalb von LinkedIn geöffnet werden. Das braucht einen
  Schutz vor Zugriffen auf `localhost`, das lokale Netz und interne Adressen (Server-Side-Request-Forgery),
  z. B. nur öffentliche Adressen, nur http und https, nur die Domain aus `company.website` samt
  Unterdomänen.
- Der Chrome läuft mit dem Profil `.chrome-profile`, in dem LinkedIn angemeldet ist. Fremde Seiten würden in
  diesem Profil geladen; dafür eventuell ein eigenes, abgemeldetes Profil verwenden.
- Cookie-Abfragen und Wartezeiten: die Seiten brauchen Sekunden länger, der Import dauert spürbar länger.
- Die Unterseiten (Kontakt, Team, ...) müssten ebenfalls so geladen werden können.

**Entscheidungshilfe:** Erst umsetzen, wenn eine echte Firmenseite bekannt ist, bei der der einfache Abruf
nachweislich scheitert (Beispieladresse und gespeicherte Seite in `dok/` ablegen). Dann Rückfall nur bei
leerem Ergebnis auslösen (Text unter `ImportConstants.MIN_COMPANY_PAGE_CHARS` oder keine Bilder), nicht
grundsätzlich.

**Aufwand (Schätzung):** mittel (Server, `UrlImporter`, Tests mit Beispielseite).

---

# Betrieb auf einem Server (netcup, Linux) - Reste

Erledigt am 2026-12-10 (siehe Log): Webserver davor (Vorlagen nginx/Apache, `PORT`/`HOST`), Dienst
(`dok/bewerbungsmanager.service`, `dok/bewerbungsmanager.env.example`), `/api/fetch-url` beschränkt,
Auslieferung beschränkt (Projektdaten nur Admin), Benutzer ohne Anmeldung mit eigenen Dateien und Löschen
nach 30 Tagen, Grenzen je Benutzer, Anmeldung (E-Mail-Link, Passkey oder Code-App, Wiederherstellungscodes)
mit Abgleich von Bewerbungen, Kenntnissen und Dateien, LinkedIn auf dem Server nur über das Lesezeichen
(Server-Chrome nur Admin). Ebenfalls erledigt: QR-Code für die Code-App, Aufräumen (ohne Konto und angefangene Konten nach
30 Tagen ohne Rückfrage, fertige Konten bleiben; Zahlung abgelaufen: Erinnerungen und Löschung nach 60 Tagen), Impressum und Datenschutzerklärung (`legal/`, Angaben über `LEGAL_*`),
automatische Wiederherstellung bei verlorenem Zugang (72 Stunden Wartezeit), Bezahlbaustein (`payment/`:
PayPal, Kreditkarte, Überweisung; 2 € je Monat), fester Footer mit Firmendaten, Rechnungen mit
Umsatzsteuer (PDF, Ablage invoices/ nur Admin), Einrichtungsanleitung mit Pflege der Einstellungen im
Adminbereich.

Noch offen (klein, nach Bedarf):

- **Bezahlen - Recht:** AGB und Widerrufsbelehrung sind als MUSTER angelegt (`legal/agb.html`,
  `legal/widerruf.html`) - vom Betreiber anpassen und rechtlich prüfen lassen (Hinweis im Adminbereich,
  Schritt "AGB und Widerruf"). Bestellablauf, Widerrufsfunktion und E-Rechnung sind erledigt.
- **Widerruf: Erstattung automatisch:** heute von Hand (PayPal/Stripe-Konto bzw. Überweisung) und im
  Adminbereich als erledigt markieren; Laufzeit des Kontos bei Bedarf von Hand kürzen. Eine Gutschrift bzw.
  Stornorechnung erzeugt das Programm noch nicht.
- **E-Rechnung amtlich prüfen:** Die XML ist gegen das UBL-2.1-Schema geprüft und die Summenregeln sind getestet;
  eine Prüfung mit dem KoSIT-Validator (Schematron EN 16931 + XRechnung) stand hier nicht zur Verfügung -
  einmal mit einer echten Rechnung nachholen.
- **Überweisung automatisch erkennen:** heute bestätigt der Admin den Eingang von Hand. Automatisch ginge
  über eine Bank-Schnittstelle (FinTS/HBCI oder ein Kontoauszugs-Import, Kennung BM-XXXXXX im Verwendungszweck).
- **Mehrere Server-Prozesse:** Konten, Sitzungen und Abgleich liegen in JSON-Dateien und sind für einen
  Node-Prozess gebaut. Für mehrere Prozesse oder viele Nutzer auf eine Datenbank (z.B. SQLite) umstellen.
- **Abgleich bei gleichzeitiger Änderung:** Ändern zwei Geräte dieselbe Bewerbung, gewinnt die neuere
  Fassung ganz (keine Zusammenführung einzelner Felder, keine Nachfrage).
- **Server-Chrome anmelden** (nur falls der Admin ihn auf dem Server braucht): einmalig über einen
  SSH-Tunnel auf den Debug-Port (`ssh -L 9222:127.0.0.1:9222 server`, dann am PC `chrome://inspect`).

- **Webhosting (Plesk) live prüfen:** Umsetzung ist lokal getestet (Passenger-Start per require, Admin-Schlüssel, Cron,
  mehrere Prozesse). Auf dem echten netcup-Webhosting prüfen: Node-Version, ob X-Real-IP die echte Besucher-IP enthält
  (Werkzeuge → Server), ob Passenger mehrere Prozesse startet, Mailversand von dort.
