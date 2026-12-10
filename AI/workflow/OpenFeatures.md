# Offene Funktionen (Ideen und größere Vorhaben)

Hier stehen größere Funktionen, die noch nicht umgesetzt sind und bei denen erst entschieden wird, ob und
wann. Kleine, klar beschriebene Aufgaben gehören in `todo.md`. Eine Funktion wandert aus dieser Datei in
`todo.md`, sobald sie beschlossen ist, und wird hier gestrichen, wenn sie umgesetzt ist (Eintrag im Log).

Stand: 2026-12-10

## Firmenseite mit dem Chrome des Servers laden (Rückfall für Seiten mit JavaScript)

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

# Betrieb auf einem Server (netcup, Linux)

Ziel: Die App läuft auf einem Server; der Nutzer braucht nur einen Browser. Heute ist alles auf den Betrieb
am eigenen PC ausgelegt (`node server.js`, Port 3000, keine Anmeldung). Die folgenden Punkte gehören
zusammen und sind vor einem öffentlichen Betrieb nötig. Reihenfolge: 1 (Webserver), dann 2 (Anmeldung und
Abgleich), 5 nach Bedarf. Erledigt am 2026-12-10 (siehe Log): 3 `/api/fetch-url` auf das Nötigste beschränkt,
4 Auslieferung auf die App beschränkt, Projektdaten nur für den Admin.

## 1. Webserver davor (HTTPS) und Port

**Heute:** `server.js` hört fest auf Port 3000, die Startmeldung nennt immer `localhost`.

**Entscheidung:** Ein Webserver nimmt die Anfragen an (HTTPS mit Let's Encrypt) und leitet sie an Node
weiter (Reverse Proxy). Am PC kann der vorhandene Apache genutzt werden (Module `proxy`, `proxy_http`,
`ssl`, `headers`); auf dem netcup-Server Apache oder nginx, je nachdem, was dort schon läuft.

**Umsetzung:**
- Erledigt (2026-12-10): Port und Adresse über Umgebungsvariablen (`PORT`, `HOST`, Standard 3000 und
  `127.0.0.1`), Vorlagen `dok/nginx-bewerbungsmanager.conf` (verwendet; PC und netcup) und
  `dok/apache-bewerbungsmanager.conf`.
- Upload-Größe im Webserver passend zu `FileConstants.MAX_UPLOAD_SIZE` einstellen.
- Node als Dienst starten (systemd), Neustart bei Absturz, Log über journald.
- Der Webserver muss `X-Forwarded-For` setzen (Apache macht das von selbst, bei nginx
  `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`). Sonst gilt jede Anfrage als Admin
  (`AccessControl.isAdmin`: localhost ohne Weiterleitungs-Header) und alle Nutzer teilen sich eine Grenze
  für Abrufe.

## 2. Freie Version ohne Anmeldung, Abgleich mit dem Server nach Anmeldung

**Heute:** Alle Bewerbungen liegen nur im Browser (IndexedDB, `AppDB`/`LocalDB`); auf dem Server liegen
nur hochgeladene Dateien (`documents/`, für alle gemeinsam).

**Entscheidung:**
- Ohne Anmeldung (freie Version): Bewerbungen nur im Browser. Für Uploads wird automatisch ein Benutzer
  angelegt, dessen Kennung auf dem Rechner des Nutzers liegt (Cookie); jeder sieht und löscht nur seine
  eigenen Dateien; nach 30 Tagen ohne Nutzung werden seine Dateien gelöscht. Erledigt am 2026-12-10
  (`UserSession`, `UserStore`). Bei der Anmeldung später: Dateien dieses Benutzers in das Konto übernehmen.
- Mit Anmeldung: Bewerbungen, Skills und Dateien werden mit dem Server abgeglichen; die IndexedDB bleibt
  der Arbeitsspeicher (App läuft weiter ohne Netz), der Server die Sicherung und Quelle für andere Geräte.
- Anmeldung in zwei Schritten, einfach zu bedienen:
  1. Registrierung mit E-Mail-Bestätigung (Link mit Ablaufzeit).
  2. Direkt danach zweiter Faktor, möglichst automatisch: bevorzugt Passkey (WebAuthn; Fingerabdruck,
     Gesicht oder PIN des Geräts, keine App nötig), als Alternative TOTP-App per QR-Code. Dazu
     Wiederherstellungscodes zum Ausdrucken.

**Offene Fragen:**
- Abgleich: je Bewerbung ein Änderungszeitpunkt (`updatedAt`) und gelöschte Einträge merken; Konflikt,
  wenn auf zwei Geräten dieselbe Bewerbung geändert wurde (neuere gewinnt oder Nachfrage).
- Erste Anmeldung: lokale Daten in das Konto übernehmen (Nachfrage).
- Speicher auf dem Server: Datenbank (z. B. SQLite) statt Dateien; Dateien je Nutzer in eigenem Ordner,
  Abruf nur mit Anmeldung.
- `/api/fetch-url` nach der Anmeldung nur für angemeldete Nutzer bzw. mit engerer Grenze für die freie
  Version.
- Offen für die freie Version: Speicherplatz je Benutzer begrenzen (Anzahl/Größe der Dateien) und Uploads
  je Zeit begrenzen, damit niemand den Server füllt. Die Bewerbungen im Browser bleiben nach 30 Tagen
  erhalten; ihre Dateien sind dann weg (die Knöpfe Anzeigen/Download werden schon jetzt abgeschaltet).
- Kennwort ja/nein: mit Passkey als erstem Faktor ist kein Kennwort nötig (E-Mail + Passkey).
- E-Mail-Versand über SMTP des netcup-Postfachs.
- Datenschutz: Bewerbungsdaten sind personenbezogen (Ansprechpartner) - Datenschutzerklärung,
  Löschen des Kontos samt Daten, Export.

**Aufwand (Schätzung):** groß (Server-Datenbank, Anmeldung, Abgleich, Oberfläche, Tests).

## 5. Chrome auf dem Linux-Server (LinkedIn-Import)

**Heute:** `BrowserSession` startet Chrome/Edge mit dem Profil `.chrome-profile`, in dem LinkedIn
angemeldet ist; am PC meldet man sich dort einmal im sichtbaren Fenster an.

**Problem auf dem Server:** Kein Bildschirm (Chrome läuft unsichtbar/headless), die Anmeldung bei
LinkedIn ist dort umständlich; außerdem würden sich alle Nutzer ein LinkedIn-Konto teilen.

**Vorschlag:**
- Für Nutzer: LinkedIn über das vorhandene Bookmarklet importieren - die Seite wird im eigenen Browser
  gelesen, in dem der Nutzer ohnehin bei LinkedIn angemeldet ist. Kein Chrome auf dem Server, keine
  geteilte Anmeldung. Prüfen, ob das Bookmarklet alle Teile liefert, die heute der Server-Chrome holt.
- Server-Chrome nur noch für den Admin oder für öffentliche Seiten ohne Anmeldung (siehe "Firmenseite
  mit dem Chrome des Servers laden").
- Falls der Server-Chrome doch angemeldet sein muss: einmalige Anmeldung durch den Admin über einen
  SSH-Tunnel auf den Debug-Port (`ssh -L 9222:127.0.0.1:9222 server`, dann am PC in Chrome
  `chrome://inspect` öffnen und die Seite fernsteuern). Der Port bleibt dabei nur auf `127.0.0.1`.
- Voraussetzung bei netcup: ein Server, auf dem eigene Programme laufen dürfen (VPS oder Root-Server).
  Auf einem reinen Webhosting-Paket läuft Chrome in der Regel nicht.
