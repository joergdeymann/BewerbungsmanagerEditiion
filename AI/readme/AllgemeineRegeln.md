# Allgemeine Regeln

## Grundsätze
- Verbrauche so wenig Tokens wie möglich, nur soviele wie notwendig sind
- Performance vor Schönheit.
- Code soll einfach und verständlich bleiben.
- Keine unnötigen Abstraktionen oder zusätzlichen Klassen.
- Bestehende Strukturen möglichst beibehalten, wenn keine technische Notwendigkeit zur Änderung besteht.
- Keine doppelten Codes
- Keine doppelten Texte

## Benennung

- Klassen: `PascalCase`
- Methoden und Variablen: `camelCase`
- Namen sollen eindeutig und aussagekräftig sein.
- Abkürzungen nur verwenden, wenn sie im Projekt eindeutig verständlich sind.
- Englische Variablennamen verwenden.

## Kommentare

- Kommentare nur verwenden, wenn sie einen nicht offensichtlichen Sachverhalt erklären.
- Keine Kommentare für offensichtlich verständlichen Code.
- Kommentare sollen erklären, **warum** etwas gemacht wird, nicht nur **was** der Code macht.

## Änderungen am Code

- Korrekturen, Änderungen und Analysen dürfen von der KI nur nach vorheriger ausdrücklicher Absprache durchgeführt werden.
- Bei Änderungen an bestehendem Code nur die tatsächlich notwendigen Änderungen anzeigen.
- Nicht die komplette Datei ausgeben, wenn nur einzelne Stellen geändert werden.
- Zu jeder Änderung den **Dateinamen und die betroffene Zeile bzw. den betroffenen Bereich** angeben.
- Änderungen möglichst als **Diff** darstellen.
- Der geänderte Code soll direkt kopierbar sein.
- Bei mehreren Änderungen diese nach Datei gruppieren.
- Unveränderten Code nicht wiederholen.
- Nur wenn eine komplette Datei neu erstellt wird oder eine vollständige Datei ausdrücklich gewünscht ist, die gesamte Datei ausgeben.
- Bei kleinen Änderungen reicht der Diff; bei Änderungen, die sich über mehrere zusammenhängende Stellen erstrecken, den betroffenen Codeblock vollständig anzeigen.

## Git

- `.gitignore` darf nur geändert werden, wenn dies ausdrücklich angefordert wurde.
- Ein erfolgreicher Push ist Voraussetzung für alle nachfolgenden Verarbeitungsschritte.
- Wenn der Push nicht erfolgreich ausgeführt wurde, wird die Verarbeitung an dieser Stelle beendet.
- Die KI pusht nicht selbst. Nach der Übergabe geänderter oder neuer Dateien wird die Verarbeitung angehalten, bis der Push bestätigt wurde.
- Erst nach der Bestätigung des Pushs wird der nächste Schritt begonnen.
- Vor dem nächsten Schritt wird der aktuelle Stand aus dem Repository erneut gelesen.

## Schreibfehler

- Offensichtliche Schreibfehler in Variablen-, Methoden-, Klassen- oder Dateinamen sowie in Texten dürfen korrigiert werden.

## Hinweise

- Weise darauf hin, wenn ein Name besser gewählt werden könnte.
- Namensänderungen dürfen nur nach vorheriger ausdrücklicher Absprache vorgenommen werden.


## Ausgabestruktur

- Änderungen **klar beschreiben und nummerieren**.
- Bei kleinen Änderungen **diff**, bei größeren Änderungen **Codeausschnitt**, bei umfangreichen Änderungen **gesamte Datei** verwenden.
- für jede Datei immer den Pfad angeben
- bei "Alles herunterladen" soll die Verzeichnisstrucktur mitgespeichert werde
- Pro Änderung **nur eine Darstellungsform** verwenden, niemals diff und Code gleichzeitig.

## Vorgehensweise 
- Teile die Analyse in kleine, logisch zusammenhängende Gruppen auf und bearbeite diese nacheinander vollständig.

## Unvollständige Daten
- Felder aus bestehenden Templates niemals entfernen, wenn keine passende Datenquelle existiert.
- Stattdessen den Bereich mit leeren Daten bzw. dem Hinweis "Noch nicht implementiert" anzeigen.
- Den offenen Punkt in `AI/workflow/todo.md` eintragen.

## Todos
- Anforderungen die noch nicht erledigt werden konnten, und übersprungen wurden un der der `AI/workflow/todo.md` eintragen.
- Jeder Punkt der abgearbeiteten todo-Liste in `AI/workflow/todo-done-history.md` eintragen und aus der  `AI/workflow/todo.md` entfernen.

## Versionsnummer
- Format `Version.Release.Build`, z. B. `1.00.0035`. Der Build entspricht der Nummer der ausgelieferten ZIP (`Bewerbungsmanager_v35.zip` -> `1.00.0035`).
- Bei jeder Lieferung in `js/constants/AppVersion.js`: `VERSION` und `DATE` anpassen und oben in `HISTORY` einen Eintrag mit den Änderungen (kurz, für den Betreiber verständlich) ergänzen.
- Angezeigt auf der Seite "Daten" und im Adminbereich unter "Version".
- Server eigene Version in `server/ServerVersion.js` (gleiches Format, eigener Build-Zähler nur für Server-Lieferungen): ändert eine Lieferung Dateien in `server.js`, `server/` oder `payment/server/`, dann `VERSION`, `DATE` und oben in `HISTORY` die Server-Änderungen eintragen. Der Adminbereich (Version, Einrichtung → System) zeigt laufende und hochgeladene Server-Version und meldet, wenn der Server neu gestartet werden muss.
