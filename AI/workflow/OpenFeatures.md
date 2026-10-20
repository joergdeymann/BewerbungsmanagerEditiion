# Offene Funktionen (Ideen und größere Vorhaben)

Hier stehen größere Funktionen, die noch nicht umgesetzt sind und bei denen erst entschieden wird, ob und
wann. Kleine, klar beschriebene Aufgaben gehören in `todo.md`. Eine Funktion wandert aus dieser Datei in
`todo.md`, sobald sie beschlossen ist, und wird hier gestrichen, wenn sie umgesetzt ist (Eintrag im Log).

Stand: 2026-10-14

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
