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
zusammen und sind vor einem öffentlichen Betrieb nötig. Reihenfolge-Vorschlag: 3 und 4 (Absicherung), dann
1 (Webserver), dann 2 (Anmeldung und Abgleich), 5 nach Bedarf.

## 1. Webserver davor (HTTPS) und Port

**Heute:** `server.js` hört fest auf Port 3000, die Startmeldung nennt immer `localhost`.

**Entscheidung:** Ein Webserver nimmt die Anfragen an (HTTPS mit Let's Encrypt) und leitet sie an Node
weiter (Reverse Proxy). Am PC kann der vorhandene Apache genutzt werden (Module `proxy`, `proxy_http`,
`ssl`, `headers`); auf dem netcup-Server Apache oder nginx, je nachdem, was dort schon läuft.

**Umsetzung:**
- Port und Adresse über Umgebungsvariablen (`PORT`, `HOST`, Standard 3000 und `127.0.0.1`), damit Node
  nur über den Webserver erreichbar ist.
- Upload-Größe im Webserver passend zu `FileConstants.MAX_UPLOAD_SIZE` einstellen.
- Node als Dienst starten (systemd), Neustart bei Absturz, Log über journald.

## 2. Freie Version ohne Anmeldung, Abgleich mit dem Server nach Anmeldung

**Heute:** Alle Bewerbungen liegen nur im Browser (IndexedDB, `AppDB`/`LocalDB`); auf dem Server liegen
nur hochgeladene Dateien (`documents/`, für alle gemeinsam).

**Entscheidung:**
- Ohne Anmeldung (freie Version): wie heute, Daten nur im Browser. Uploads dann entweder gar nicht auf den
  Server oder mit Ablaufdatum (noch entscheiden).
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
- Kennwort ja/nein: mit Passkey als erstem Faktor ist kein Kennwort nötig (E-Mail + Passkey).
- E-Mail-Versand über SMTP des netcup-Postfachs.
- Datenschutz: Bewerbungsdaten sind personenbezogen (Ansprechpartner) - Datenschutzerklärung,
  Löschen des Kontos samt Daten, Export.

**Aufwand (Schätzung):** groß (Server-Datenbank, Anmeldung, Abgleich, Oberfläche, Tests).

## 3. `/api/fetch-url` auf das Nötigste beschränken

**Heute:** Lädt jede Adresse, die übergeben wird (offene Weiterleitung, Gefahr von Zugriffen auf das
interne Netz des Servers).

**Entscheidung:** Einschränken auf das Nötigste:
- nur `http`/`https`, nur Standard-Ports;
- keine Adressen in `localhost`, privaten Netzen, Link-Local und IPv6-Entsprechungen; die Prüfung nach
  der DNS-Auflösung und bei jeder Weiterleitung wiederholen;
- nur HTML/Text, Größen- und Zeitgrenze, Begrenzung der Anfragen je Nutzer/IP;
- auf dem Server nur für angemeldete Nutzer (oder mit Begrenzung für die freie Version).
Dasselbe gilt für `/api/browser-fetch` (heute schon auf LinkedIn beschränkt).

## 4. Auslieferung auf die App beschränken, Projektdaten nur für den Admin

**Heute:** `StaticFileHandler` liefert den ganzen Projektordner aus (auch `AI/`, `testdata/`, `patch/`,
`server/`, `server.js`, `package.json`).

**Entscheidung:** Öffentlich nur, was die App braucht (`index.html`, `css/`, `js/`, `shared/`, `assets/`,
Icon). Projektdaten (`AI/`, `dok/`, `testdata/`, `patch/`, Server-Code) und `admin/` nur für den Admin
(Anmeldung mit Admin-Rolle), am besten gar nicht über den Webserver, sondern per SSH/Git.
`documents/` nur für den angemeldeten Besitzer der Datei (siehe 2).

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
