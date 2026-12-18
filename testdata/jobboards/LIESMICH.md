# Beispielseiten von Jobbörsen

Je Portal ein Ordner (z. B. `stepstone/`, `indeed/`, `xing/`, `arbeitsagentur/`) mit gespeicherten Stellenanzeigen
(im Browser: Seite speichern unter → "Webseite, nur HTML"). `npm run test:jobboard` prüft jede Datei: Die Seite darf
nicht als gesperrt gelten, die Analyse muss einen Titel finden, mindestens 10 Zeilen.

Die Dateien enthalten nur öffentliche Stellenanzeigen. Keine Seiten speichern, auf denen man angemeldet ist und
persönliche Angaben stehen.
