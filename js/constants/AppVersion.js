// js/constants/AppVersion.js

/**
 * Versionsnummer des Bewerbungsmanagers im Format Version.Release.Build ("1.00.0035").
 * Der Build entspricht der Nummer der ausgelieferten ZIP (Bewerbungsmanager_v35.zip -> 1.00.0035).
 * Bei jeder Lieferung: VERSION und DATE anpassen und oben in HISTORY einen Eintrag ergänzen.
 *
 * Angezeigt auf der Seite "Daten" (Nummer und Datum) und im Adminbereich unter "Version" (mit Verlauf).
 */
export class AppVersion {
    static VERSION = "1.00.0135";
    static DATE = "2026-12-15";

    /**
     * Verlauf, neueste zuerst: je Version Datum und Änderungen.
     * @type {{version: string, date: string, changes: string[]}[]}
     */
    static HISTORY = [
        {
            version: "1.00.0135", date: "2026-12-19", changes: [
                "Moderation: \"Aktualisieren\" so hoch wie die Auswahlfelder Anzeigen/Sortieren; Knöpfe der Einladung linksbündig"
            ]
        },
        {
            version: "1.00.0134", date: "2026-12-19", changes: [
                "Moderation (#/moderation): Aufbau wie die übrigen Seiten - Kopf mit Titel und Aktionen, Inhalt als weiße Karte mit runden Ecken; \"Mail bei neuen Anfragen\" als Knopf (an/aus)",
                "Support-Fenster: Betreff und alle übrigen Eingabefelder im Stil der übrigen Felder der App",
                "Editor: Überschrift \"Import\" statt \"Import / Originaltext\""
            ]
        },
        {
            version: "1.00.0133", date: "2026-12-19", changes: [
                "Import: Knopf \"LinkedIn öffnen\" entfernt (Übernahme wie bisher über das Lesezeichen, die Webadresse oder eingefügten Text)"
            ]
        },
        {
            version: "1.00.0132", date: "2026-12-19", changes: [
                "Laufzeit kaufen: Zahlungsarten als Kacheln mit Symbol oben und Text darunter (kein Text mehr über dem Rand, Auswahlpunkt überdeckt das PayPal-Logo nicht, \"PayPal\" nicht doppelt)"
            ]
        },
        {
            version: "1.00.0131", date: "2026-12-19", changes: [
                "Adminbereich → Support-Anfragen: Auswahl- und Eingabefelder (Anzeigen, Sortieren, E-Mail-Adresse, Anzeigename) und Knöpfe im Stil des übrigen Adminbereichs"
            ]
        },
        {
            version: "1.00.0130", date: "2026-12-19", changes: [
                "Hinweis zum Speichern beim ersten Mal als Warnung (gelb, fett), danach dezent in Blau - bis er weggeklickt wird"
            ]
        },
        {
            version: "1.00.0129", date: "2026-12-19", changes: [
                "Hinweis zum Speichern als Zeile im Kopf der App (statt Einblendung): bleibt stehen, bis er mit ✕ weggeklickt wird, danach kommt er nicht wieder"
            ]
        },
        {
            version: "1.00.0128", date: "2026-12-19", changes: [
                "Einmaliger Hinweis beim Start: alle Eingaben werden sofort gespeichert, nur beim Import nach der Kontrolle \"Speichern\" (ersetzt den Import-Hinweis aus 1.00.0126)",
                "Anschreiben und E-Mail-Text: beim Verlassen des Feldes sofort gespeichert (sonst wie bisher kurz nach dem Tippen)",
                "KI & Anschreiben: eigener KI-Schlüssel ohne \"Speichern\"-Knopf - wird beim Verlassen des Feldes gespeichert"
            ]
        },
        {
            version: "1.00.0127", date: "2026-12-19", changes: [
                "Urlaubs-/Weihnachtsgeld ohne Betrag: Feld zeigt \"vorhanden (Betrag nicht genannt)\"; \"Urlaubs- und Weihnachtsgeld\" ergibt beide Benefits",
                "Mehrere Telefonnummern oder E-Mails für verschiedene Länder: die des Landes aus der Spracheinstellung des Browsers, sonst Deutschland",
                "Adminbereich → Werkzeuge: Schlüssel für vertrauliche Werte sichern (herunterladen), wiederherstellen oder bei Verlust neu beginnen"
            ]
        },
        {
            version: "1.00.0126", date: "2026-12-19", changes: [
                "Import: einmaliger Hinweis \"So geht der Import\" - nur die Seite der Stellenanzeige übernehmen, alles Weitere lädt die App; \"Verstanden\" blendet ihn dauerhaft aus"
            ]
        },
        {
            version: "1.00.0125", date: "2026-12-19", changes: [
                "Firmenseiten nach Verlässlichkeit: Impressum zuerst (Adresse, Telefon, allgemeine E-Mail), dann Karriereseite, dann die übrige Website - auch wenn die Website vorher geladen war (z.B. +49 statt Vertrieb Österreich +43)",
                "Ansprechpartner der Karriereseite wird der aktive Kontakt, der allgemeine Firmenkontakt bleibt zusätzlich; Kontakt aus der Anzeige hat Vorrang. Erkannt auch \"Name\" + \"melde dich gerne bei mir\" + Link \"Kontakt aufnehmen\" (mailto)",
                "Remote auch aus \"Remote, Paderborn\" oder \"Remote | Vollzeit\"",
                "Branche aus Fachbegriffen (z.B. Bühnenbeleuchtung → Veranstaltungstechnik), nicht aus Werbesprüchen, Adressen oder Handelsregister; neue Branche Veranstaltungstechnik",
                "Aufgaben als Aufzählung ohne Zeichen (\"Du ...\") bleiben zusammen; \"Warum wir?\" ist Selbstbeschreibung der Firma; \"Auf diese Stelle bewerben\" fällt weg",
                "Weihnachts-/Urlaubsgeld nur mit Währung als Betrag (\"30 Tage Urlaub\" ist kein Weihnachtsgeld)",
                "Jobvorstellung, Aufgaben und Sonstiges: Höhe nach Inhalt, höchstens 15 Zeilen; Jobvorstellung in den Details als Liste"
            ]
        },
        {
            version: "1.00.0124", date: "2026-12-19", changes: [
                "Personio-Karriereseiten: Firmenname aus dem Stellen-Feed von Personio (z.B. \"Lightpower GmbH\" statt falsch erkannter Firma), Standort als Arbeitsort",
                "Website der Firma wird gesucht, wenn die Karriereseite sie nicht verlinkt (www.<firma>.de/.com, nur übernommen, wenn die Seite den Namen nennt und ein Impressum hat) - danach werden Impressum, Kontakt und Karriere von dort geholt",
                "Impressum und Kontakt werden auch gefunden, wenn sie nur im Fuß der Website verlinkt sind",
                "Adminbereich → KI: Knopf \"Verbindung zu Claude testen\" (Schlüssel, Guthaben, Modell); der Reiter zeigt nach Änderungen in der Einrichtung immer den aktuellen Stand"
            ]
        },
        {
            version: "1.00.0123", date: "2026-12-19", changes: [
                "Einrichtung → KI: Claude- und Mistral-Schlüssel nicht verwechselbar - ein Claude-Schlüssel im Mistral-Feld (Anschreiben) wird abgelehnt bzw. nie genutzt, mit Hinweis direkt am Feld und im Adminbereich → KI"
            ]
        },
        {
            version: "1.00.0122", date: "2026-12-19", changes: [
                "Adminbereich → KI: Hinweis \"Kein Claude-Schlüssel\" ist ein Link direkt zum Feld in der Einrichtung (scrollt hin, setzt den Cursor, hebt es kurz hervor)",
                "Einrichtung → KI: Anleitung für den Claude-Schlüssel (Claude Console, Guthaben, Hinweis: Claude Pro enthält keine API)"
            ]
        },
        {
            version: "1.00.0121", date: "2026-12-18", changes: [
                "Mail bei einer Antwort des Supports ist abbestellbar: neue Art \"Antworten des Supports\" unter Mein Konto → E-Mails, Abbestell-Link in jeder Mail (auch ohne Konto)",
                "Moderation: eingeladene Konten beantworten Support-Anfragen unter #/moderation (Knopf \"Moderation\" im Kopf mit Zahl offener Anfragen); Einladung annehmen mit Hinweis auf Vertraulichkeit, nur mit Passkey oder Code-App, ohne E-Mail-Adressen der Kunden, ohne Löschen; Mail bei neuen Anfragen abschaltbar, Rolle abgeben",
                "Support-Liste für Admin und Moderatoren: wer vom Support online ist, wer eine Anfrage gerade auch offen hat (Hinweis gegen doppelte Antworten), Absender im Verlauf mit Namen (Kunden sehen nur \"Support\")",
                "Adminbereich: Moderatoren einladen und entfernen, mit Stand und Anzahl der Antworten"
            ]
        },
        {
            version: "1.00.0120", date: "2026-12-18", changes: [
                "Support-Fenster: \"Zurück\" statt \"Alle Anfragen\"",
                "Adminbereich: Glocke fragt alle 15 Sekunden (statt jede Minute) und beim Zurückkehren in den Tab; Anzahl auch im Tab-Titel, z.B. \"(1) Admin\""
            ]
        },
        {
            version: "1.00.0119", date: "2026-12-18", changes: [
                "Support live: Admin sieht je Anfrage, ob der Benutzer gerade online ist (und das Support-Fenster offen hat); Benutzer sieht \"Support ist gerade online\"",
                "Neue Nachrichten erscheinen bei offenem Fenster bzw. offener Liste nach wenigen Sekunden, angefangene Antworten bleiben erhalten; Enter sendet in der Live-Sitzung",
                "In einer Live-Sitzung keine Grenze für die Anzahl der Nachrichten und keine Mail bei jedem Hin und Her"
            ]
        },
        {
            version: "1.00.0118", date: "2026-12-18", changes: [
                "Support: Knopf \"Support\" im Footer öffnet ein Fenster für das Anliegen (Betreff, Text, ohne Anmeldung optional E-Mail); eigene Anfragen mit Verlauf, antworten, als erledigt markieren",
                "Glocke im Kopf der App bei Support-Anfragen, mit Zahl neuer Antworten",
                "Adminbereich: Glocke mit Zahl der Anfragen, die auf Antwort warten; Liste mit direkter Antwort, Einstufung Dringend/Unbeantwortet/Offen/Erledigt (farbig), Filter und Sortierung, Löschen"
            ]
        },
        {
            version: "1.00.0117", date: "2026-12-18", changes: [
                "Neue Version wird automatisch geladen (wie STRG+F5), aber nur im sicheren Moment: Übersicht, Details, Kalender, Papierkorb oder Rechtstexte, kein Fenster offen, kein Eingabefeld aktiv. Vorher 5 Sekunden Einblendung mit \"Später\" und \"Jetzt\"; Tab im Hintergrund sofort; höchstens einmal je Version"
            ]
        },
        {
            version: "1.00.0116", date: "2026-12-18", changes: [
                "KI-Ergänzung: Nach Tagesgrenze, \"schon ergänzt\" oder Sperre wird der Knopf gesperrt (mit Begründung), damit kein versehentliches Wiederholen zur Sperre führt"
            ]
        },
        {
            version: "1.00.0115", date: "2026-12-18", changes: [
                "KI-Ergänzung beim Import: je Bewerbung nur einmal (außer für den Admin); Knopf danach gesperrt mit Hinweis",
                "Gesperrte Konten sehen statt des Knopfs einen Hinweis"
            ]
        },
        {
            version: "1.00.0114", date: "2026-12-18", changes: [
                "Import: Knopf \"Fehlende Felder mit KI ergänzen\" (angemeldet, wenn eingerichtet) - Claude liest die übernommenen Texte ohne deine eigenen Angaben und füllt nur leere Felder (Firma, Anschrift, E-Mail, Telefon, Webseite, Karriereportal, Arbeitsort, Ansprechperson ...); Grenze je Tag",
                "Die Anzeige wird dabei ohne Bezug zum Konto zur Verbesserung der Erkennung gespeichert (Text, fehlende Felder, Antwort der KI; höchstens 90 Tage) - abschaltbar unter Einstellungen → KI & Anschreiben",
                "Datenschutzerklärung: Abschnitt zur KI-Ergänzung (Anthropic) und zur Verbesserung der Erkennung"
            ]
        },
        {
            version: "1.00.0113", date: "2026-12-18", changes: [
                "\"Bewerbungen löschen\": Knopf \"Keine auswählen\" hebt die Auswahl auf, \"Abbrechen\" (statt \"Fertig\") beendet den Modus"
            ]
        },
        {
            version: "1.00.0112", date: "2026-12-18", changes: [
                "Neue Bewerbung mit gleicher Firma und Stelle wie eine vorhandene: die vorhandene wird aktualisiert (Status, Verlauf, Dokumente und Anschreiben bleiben; Ansprechpartner, Quellen und Texte werden zusammengeführt)",
                "Papierkorb: Gelöschte Bewerbungen bleiben 30 Tage wiederherstellbar (Übersicht → \"Papierkorb\"), danach werden sie endgültig gelöscht; einzeln endgültig löschen oder Papierkorb leeren",
                "Übersicht → \"Bewerbungen löschen\": Kompaktansicht ohne Knöpfe, Bewerbungen per Klick auswählen (auch \"Alle auswählen\") und gemeinsam in den Papierkorb legen"
            ]
        },
        {
            version: "1.00.0111", date: "2026-12-18", changes: [
                "Postleitzahl in allen Adressformularen (Firma, Arbeitsort, Absender, Rechnungsadresse): Eingabe einer deutschen PLZ setzt den Ort; passen Ort oder Straße nicht zur PLZ, erscheint eine Warnung - Speichern bleibt möglich"
            ]
        },
        {
            version: "1.00.0110", date: "2026-12-18", changes: [
                "Neue Bewerbung: Kopf zeigt nach dem Import Firmenname und Stelle statt \"Neue Bewerbung\"",
                "Während eine Seite geladen wird, sind Speichern, Abbrechen und \"Text löschen\" gesperrt",
                "Karriereportal der Firma: wird beim Import gesucht (Bewerbermanagement-System wie softgarden/Personio oder Karriereseite der Website), steht bei Firma (neues Feld) und unter Bewerbung & Ausgabe → Portal",
                "E-Mail nur aus dem Impressum (letzter Ausweg): Hinweis bei Firma, Portal und Anschreiben, dass eine Bewerbung über das Karriereportal besser ist",
                "Firmenname aus dem LinkedIn-Firmenkasten (\"Über dieses Unternehmen\") - bei der ZSVR stand vorher \"des\"; von Links zerteilte Sätze (\"Die\" / \"Zentrale Stelle ...\") werden wieder zusammengesetzt",
                "Fehlende Postleitzahl von Firma oder Arbeitsort wird über die freie Schnittstelle OpenPLZ nachgeschlagen (nur wenn eindeutig)"
            ]
        },
        {
            version: "1.00.0109", date: "2026-12-18", changes: [
                "Erkennung an echten LinkedIn-Anzeigen (Testdaten ISO-Gruppe, VRG, OLB) verbessert: Sätze, die mit \"Anforderungen ...\" beginnen, sind keine Überschrift mehr (Aufgaben landeten bei den Anforderungen); \"Über dieses Unternehmen\" ging nach einer Prozentzahl verloren (Firmentext landete bei den Anforderungen)",
                "LinkedIn-Hinweise \"erfüllen manche / erforderliche Qualifikationen\", \"Personen, die Sie kontaktieren können\", \"Jobinserent:in\" u.a. werden entfernt; \"Details zum Jobangebot\" ist keine Firmenüberschrift mehr",
                "\"Was dich erwartet\" nach Aufgaben/Profil gilt als Angebot (Benefits) - VRG hat wieder Benefits; \"Dann freuen wir uns ...\" entfällt",
                "Branche aus dem LinkedIn-Kasten (Zeile nach \"Folgen\"), Firmenname nicht mehr am Anfang der Beschreibung, Firmentext (\"betreuen wir\", \"Marken\", \"Kolleg:innen\") zur Firma statt zur Jobvorstellung",
                "Standortliste in deutscher Schreibweise (\"Straße Nr, PLZ Ort\"), ohne doppelten Ort und Bundesland-Kürzel, doppelte Einträge entfernt; Arbeitsort ohne PLZ bekommt sie aus der Standortliste",
                "Lesezeichen \"Stelle importieren\" (Version 5): Info-Seite der Firma wird gleichzeitig gelesen, sobald sie aufgebaut ist (statt fester Wartezeit) - der Bewerbungsmanager-Tab erscheint deutlich schneller; der Abgleich mit dem Server läuft dabei im Hintergrund",
                "Firmenbeschreibung im Bearbeiten-Formular doppelt so hoch"
            ]
        },
        {
            version: "1.00.0108", date: "2026-12-18", changes: [
                "LinkedIn: Firmentext vor dem Firmenkasten (mit Impressum-/Datenschutz-Link und \"--\") gehört zur Firmenbeschreibung statt zu den Benefits; die Links selbst entfallen",
                "Werbezeilen wie \"Team OLB – bist du dabei?\", \"Neugierig? Besuche uns auf ->\", \"kununu\" werden auch aus der Firmenbeschreibung entfernt",
                "\"... sind ein Plus\" (auch \"Pluspunkt\", \"gerne gesehen\") zählt zu den wünschenswerten Kenntnissen",
                "Stelle → Gehalt zeigt Vergütungs-Benefits (13. Gehalt, Bonus, Sonderzahlung ...), Urlaubs-/Weihnachtsgeld ohne Betrag als \"ja\"",
                "\"Anschreiben generieren\" erscheint erst, wenn Unterlagen für die KI hochgeladen sind (oder schon ein Entwurf existiert)"
            ]
        },
        {
            version: "1.00.0107", date: "2026-12-18", changes: [
                "Testmodus: Test-Adresse mit erfundener Beispieladresse als Platzhalter und Knopf \"Eigene E-Mail-Adresse verwenden\" (füllt die Konto-Adresse ein)",
                "Firma: Telefon und E-Mail werden in den Firmendaten angezeigt",
                "LinkedIn: Hauptsitz ohne Land (\"Oldenburg, Oldenburg, Lower Saxony\") ergibt den Ort der Firma",
                "Neue Version auf dem Server (nach einem Push): offene App zeigt oben \"Neue Version ... ist da\" mit \"Jetzt neu laden\" - vorher lief ein offener Tab mit dem alten Stand weiter"
            ]
        },
        {
            version: "1.00.0106", date: "2026-12-18", changes: [
                "Testmodus: Im Hinweis vor dem Versand und beim Anschreiben führt ein Link direkt zu Einstellungen → Konto → E-Mails (schließt den Hinweis)",
                "Testmodus: Adressen im Hinweis werden sicher dargestellt (kein HTML aus Firmendaten)"
            ]
        },
        {
            version: "1.00.0105", date: "2026-12-18", changes: [
                "Testmodus für Bewerbungs-Mails (Einstellungen → Konto → E-Mails): Mails an Firmen und Ansprechpartner gehen an eine bestätigte Test-Adresse, vor jedem Versand erscheint ein Hinweis",
                "Badges der Kenntnisse (Anforderungen und Stelle) sind anklickbar und öffnen die Kenntnis in den Einstellungen zum Einstufen",
                "LinkedIn: Firmenkasten am Ende (Website, Telefon, Branche, Größe, Gegründet, Spezialgebiete) landet in den Firmendaten statt bei den Benefits; Spezialgebiete als Spezialisierungen",
                "LinkedIn-Einblicke (Einstellungsanalysen, Karrierestufe) und Bewerbungsaufforderungen (\"Neugierig? Bewirb dich ...\", \"Infos findest du -> hier\") werden herausgefiltert",
                "Neue Tags: SEPA-Zahlungsverkehr, KORDOBA Core24 u.a.; Teilbegriffe nicht mehr doppelt (Oracle SQL statt Oracle + SQL + Oracle SQL); \"Was wir bieten\" als Benefits-Überschrift"
            ]
        },
        {
            version: "1.00.0104", date: "2026-12-18", changes: [
                "Adminbereich → Einrichtung → Testdaten-Repository: ergänzt um Lesezugriff für Claude (GitHub verbinden), Kontrolle bei GitHub, Löschen und den Hinweis, wann der Knopf zum Übertragen erscheint",
                "Beispielseiten enthalten die gelesenen Zeilen der Anzeige; Löschen im Adminbereich löscht auch im Testdaten-Repository"
            ]
        },
        {
            version: "1.00.0103", date: "2026-12-18", changes: [
                "Fehler behoben: Beim Bereinigen der Beispielseiten ging bei LinkedIn die ganze Anzeige verloren (nur das Menü blieb). Profil-Hinweise werden jetzt nur noch im kleinsten Absatz entfernt, und fehlt danach Text der Anzeige, wird nur schonend bereinigt"
            ]
        },
        {
            version: "1.00.0102", date: "2026-12-18", changes: [
                "Adminbereich → Einrichtung: neuer Schritt \"Testdaten-Repository (optional)\" mit Anleitung für den GitHub-Schlüssel, die Umgebungsvariablen in Plesk (auch die optionalen) und Knopf zum Prüfen der Verbindung",
                "Verweise zwischen den Reitern im Adminbereich (z.B. von Verbesserungen zur Anleitung) öffnen den Reiter direkt"
            ]
        },
        {
            version: "1.00.0101", date: "2026-12-18", changes: [
                "Adminbereich → Verbesserungen: gesammelte Beispielseiten werden automatisch ins private Testdaten-Repository übertragen (wenn in Plesk eingerichtet), mit Stand je Seite und Knopf für noch nicht übertragene",
                "Beispielseiten werden vor dem Speichern bereinigt: nur die Anzeige, ohne Navigation, Seitenleisten, Bilder, Formulare und Hinweise zum eigenen Profil"
            ]
        },
        {
            version: "1.00.0100", date: "2026-12-18", changes: [
                "Mehr Fachbegriffe werden erkannt: EIM, LLM/LLMs, RAG, KI, COBOL, Oracle SQL, PL/SQL, Unix, Mainframe, SAP, Python u.v.m. - in der richtigen Schreibweise",
                "Abkürzungen, die die Anzeige selbst erklärt (\"Enterprise Information Management (EIM)\"), werden automatisch zum Begriff",
                "Fachbegriffe aus Jobvorstellung und Aufgaben erscheinen als Badges der Stelle"
            ]
        },
        {
            version: "1.00.0099", date: "2026-12-18", changes: [
                "Ansprechpartner: \"Ansprechpartner (#gerneperdu) Jochen Vos, Gruppenleiter Kernbanksysteme, E-Mail: ...\" wird erkannt - Name, Position aus derselben Zeile, E-Mail",
                "Ohne genannten Namen wird der Ansprechpartner aus einer persönlichen E-Mail-Adresse gebildet (jochen.vos@... -> Jochen Vos), nicht aus Sammeladressen wie info@ oder bewerbung@",
                "Ansprache Du oder Sie je Ansprechpartner: \"#gerneperdu\" / \"gerne per Du\" wird erkannt, im Ansprechpartner-Fenster wählbar; per Du beginnt das Anschreiben mit \"Hallo Jochen,\" und die KI schreibt in der Du-Form"
            ]
        },
        {
            version: "1.00.0098", date: "2026-12-18", changes: [
                "Anzeige wird in Gruppen einsortiert: Jobvorstellung (neu), Aufgaben, Firmenbeschreibung, Anforderungen (Muss, wünschenswert, persönlich), Benefits und Sonstiges (neu) - Fließtext, der unter einer falschen Überschrift steht, wandert nach Punkten in die passende Gruppe",
                "Vergütung: Text unter Sonstiges, Tarif/Eingruppierung als eigene Gehaltsangabe (z.B. \"Tarifgruppe 6 bis außertariflich\"), \"13 Gehälter\" ergibt den Benefit \"13. Gehalt\", dazu Sonderzahlung und Bonus",
                "LinkedIn-Reste in den Anforderungen entfernt (\"Ihr Profil und Lebenslauf erfüllen ...\", \"Heben Sie sich von Ihren Mitbewerber:innen ab\", \"Seien Sie den Mitbewerber:innen einen Schritt voraus\")"
            ]
        },
        {
            version: "1.00.0097", date: "2026-12-18", changes: [
                "Import: Zeilen mit Bewerberzahlen der Jobbörse (\"Sehen Sie, wie Sie im Vergleich zu 11 Bewerber:innen abschneiden ...\", \"Über 100 Bewerbungen\", \"25 Kandidat*innen\") werden herausgefiltert"
            ]
        },
        {
            version: "1.00.0096", date: "2026-12-18", changes: [
                "Firmenvorstellung wird unter viel mehr Überschriften erkannt: \"Übersicht\", \"Über <Firma>\" (z.B. \"Über OLB\"), \"Unternehmensprofil\", \"Wir über uns\", \"Das sind wir\", \"About us\" u.a. - \"Über dich\", \"Über Sie\" und \"Über die Stelle\" bleiben beim Profil bzw. den Aufgaben"
            ]
        },
        {
            version: "1.00.0095", date: "2026-12-18", changes: [
                "Firmenname und Adresse mit Punktesystem über alle übernommenen Seiten: Stellendaten der Seite zählen am meisten, dann Impressum, Name mit Rechtsform in eigener Zeile, Kopf der Anzeige und wie oft er auf den Seiten vorkommt - z.B. \"Oldenburgische Landesbank AG\" statt \"Einstellungsanalysen von Oldenburgische Landesbank AG\"",
                "Adresse: Sätze werden nicht mehr als Straße erkannt, ein Bundesland (auch englisch, z.B. \"Lower Saxony\") nicht mehr als Ort; Straßen ohne Grundwort im Adressblock (z.B. \"Stau 15/17\") werden erkannt",
                "Firma und Anschrift aus den Stellendaten der Seite werden direkt übernommen (auch ohne GmbH/AG im Namen)",
                "LinkedIn-Adressen wie \"15/17Stau, Oldenburg, Lower Saxony 26122, DE\" werden erkannt und übersetzt: \"Stau 15/17\", Bundesländer und bekannte Orte deutsch (z.B. Niedersachsen, München, Köln) - auch in der Standortliste"
            ]
        },
        {
            version: "1.00.0094", date: "2026-12-18", changes: [
                "Adminbereich → Verbesserungen: Anzeigen von Jobbörsen, die der Admin importiert, werden automatisch als Beispielseiten gesammelt - mit dem, was die App erkannt hat (Titel, Firma, Ort), einzeln oder alle als ZIP zum Herunterladen, Sammeln abschaltbar"
            ]
        },
        {
            version: "1.00.0093", date: "2026-12-18", changes: [
                "Lesezeichen \"Stelle importieren\" (neue Version 4): funktioniert jetzt auch auf Seiten wie LinkedIn, die die Verbindung zu neu geöffneten Fenstern trennen - die Seite wird direkt an das neue App-Fenster übergeben. Bitte das Lesezeichen neu in die Lesezeichen-Leiste ziehen",
                "Kommt vom Lesezeichen nichts an, erscheint bei LinkedIn und anderen Jobbörsen ein klarer Hinweis statt einer Fehlermeldung des Servers"
            ]
        },
        {
            version: "1.00.0092", date: "2026-12-18", changes: [
                "LinkedIn nur noch über das Lesezeichen \"Stelle importieren\" (Anzeige und Info-Seite der Firma); der Abruf über ein ferngesteuertes Chrome ist entfernt. Firmen-Website mit Kontakt und Impressum wird weiter automatisch gelesen"
            ]
        },
        {
            version: "1.00.0091", date: "2026-12-18", changes: [
                "Adminbereich: neuer Reiter \"Verbesserungen\" - offene Punkte mit Stand und Anleitung, je Jobbörse der Weg der Übernahme und die Zahl der Beispielseiten"
            ]
        },
        {
            version: "1.00.0090", date: "2026-12-18", changes: [
                "Import von Jobbörsen und Karriereseiten: Titel, Firma, Ort, Anstellungsart, Remote und Gehalt kommen aus den Stellendaten, die fast alle Portale mitliefern - auch wenn die Seite den Text erst nachlädt",
                "Arbeitsagentur: Anzeigen werden direkt über die Jobsuche der Arbeitsagentur übernommen (Webadresse einfügen oder Lesezeichen)",
                "StepStone, Indeed, XING und andere Jobbörsen, die automatisches Auslesen nicht erlauben: Übernahme über das Lesezeichen \"Stelle importieren\" mit klarem Hinweis",
                "Übernommene Texte zeigen das Portal als Quelle, z.B. \"StepStone · Stelle\" oder \"Personio · Karriereseite\""
            ]
        },
        {
            version: "1.00.0089", date: "2026-12-18", changes: [
                "E-Mails: auf dem Handy über die ganze Breite, Link zum Abbestellen heißt nur \"Abbestellen\", Firmenangaben unten brechen nur zwischen den Abschnitten um"
            ]
        },
        {
            version: "1.00.0088", date: "2026-12-18", changes: [
                "Adminbereich → Version: einstellbar, was nach einem Push passiert - sofort neu starten, mit Hinweis an die Benutzer nach einigen Minuten oder gar nicht"
            ]
        },
        {
            version: "1.00.0087", date: "2026-12-18", changes: [
                "E-Mails abbestellen: der Link in der Mail bestellt sofort ab und zeigt \"Abbestellt\" - ohne weiteren Klick; \"Doch wieder bekommen\" macht es rückgängig"
            ]
        },
        {
            version: "1.00.0086", date: "2026-12-18", changes: [
                "Wartungshinweis: die Meldung kommt nur einmal; danach steht bis zum Neustart eine Zeile im Kopf der App (\"Neustart in 12 Minuten\", in Stunden oder Tagen) - nach dem Neustart verschwindet sie",
                "Mein Konto → E-Mails: E-Mails, die nicht nötig sind (Wartung und Neuerungen), an- und abwählen; dazu die Liste der Mails, die immer kommen",
                "E-Mails abbestellen ohne Anmeldung über den Link am Ende der Mail (oder direkt im Mailprogramm)",
                "Adminbereich: \"Sofort\" neu starten mit Hinweis startet erst nach der eingestellten Zeit; Vorlauf in Minuten, Stunden oder Tagen"
            ]
        },
        {
            version: "1.00.0085", date: "2026-12-18", changes: [
                "Wartungshinweis: vor einem geplanten Neustart erscheint in der App eine Meldung mit Datum und Uhrzeit in deiner Ortszeit - sie bleibt, bis du sie wegklickst",
                "Adminbereich → Version: Server sofort oder zu einem Zeitpunkt neu starten, optional mit Hinweis in der App (Vorlauf einstellbar, Text anpassbar) und E-Mail an alle Kunden mit Zeitpunkt und Neuerungen",
                "Adminbereich: Rückfragen im Stil der Seite statt Browser-Meldung (Neustart, Aufladung löschen)"
            ]
        },
        {
            version: "1.00.0084", date: "2026-12-17", changes: [
                "Adminbereich → KI → Aufladungen bei Mistral: Link \"Mistral → Billing öffnen\" und je Aufladung ein anklickbarer Link (eigener Link zur Rechnung oder die Billing-Seite von Mistral)"
            ]
        },
        {
            version: "1.00.0083", date: "2026-12-17", changes: [
                "Adminbereich → Version: Knopf \"Server neu starten\" (hervorgehoben, wenn neue Server-Dateien hochgeladen sind); die Seite wartet, bis der Server wieder läuft, und zeigt dann die neue Version"
            ]
        },
        {
            version: "1.00.0082", date: "2026-12-17", changes: [
                "Adminbereich → KI: Preise von Mistral werden monatlich automatisch abgefragt (Preisliste von LiteLLM, in Euro umgerechnet mit dem EZB-Kurs) - mit Herkunft, Stand und Knopf \"Preise jetzt aktualisieren\"; eigene Werte unter Einrichtung haben Vorrang"
            ]
        },
        {
            version: "1.00.0081", date: "2026-12-16", changes: [
                "Adminbereich: neuer Reiter KI - Kosten je Monat und je Anfrage (bezahlt von Benutzern neben echten Kosten bei Mistral), Budget/Guthaben direkt bei Mistral abfragen, Aufladungen bei Mistral mit Datum und Betrag, geschätztes Restguthaben, Käufe von KI-Guthaben der Benutzer",
                "Einrichtung → KI für Anschreiben: Mistral-Preise je 1 Mio. Tokens (Eingabe/Ausgabe) für die Kostenrechnung",
                "Datenschutzerklärung: Abrechnungsdaten der KI (ohne Inhalte) ergänzt"
            ]
        },
        {
            version: "1.00.0080", date: "2026-12-16", changes: [
                "Wortsuche: \"… und x weitere Treffer\" ist anklickbar und zeigt alle Treffer des Textes; \"… weniger anzeigen\" kehrt zur kurzen Darstellung zurück"
            ]
        },
        {
            version: "1.00.0079", date: "2026-12-16", changes: [
                "Übernommene Texte: die Suchleiste steht jetzt in der Liste (gleicher Abstand wie die Einträge) und erscheint nur, wenn Texte übernommen wurden",
                "Korrektur: die Stile für Suche, Quelle und Treffer lagen in einer nicht geladenen CSS-Datei - jetzt in css/content/import-history.css"
            ]
        },
        {
            version: "1.00.0078", date: "2026-12-16", changes: [
                "Bearbeiten → Import: das Suchfeld über den übernommenen Texten sieht aus wie die übrigen Eingabefelder und nutzt die volle Breite"
            ]
        },
        {
            version: "1.00.0077", date: "2026-12-16", changes: [
                "Bearbeiten → Import: übernommene Texte zeigen neben dem Datum die Quelle (z.B. \"LinkedIn · Firma\", \"get-in-it.de\", \"gs-it-group.com · Firmenwebsite\", \"eingefügt\")",
                "Wortsuche über alle übernommenen Texte mit Trefferzahl und markierten Fundstellen",
                "\"Wegbeschreibung\" (Link unter der Adresse auf der LinkedIn-Firmenseite) kommt nicht mehr in die Firmenbeschreibung"
            ]
        },
        {
            version: "1.00.0076", date: "2026-12-15", changes: [
                "Firmenbeschreibung: ein Menü wird nur erkannt, wenn mindestens zwei typische Menüpunkte (Leistungen, Karriere, Kontakt ...) darin stehen - Aufzählungen mit ein, zwei Wörtern bleiben erhalten"
            ]
        },
        {
            version: "1.00.0075", date: "2026-12-15", changes: [
                "Firmenbeschreibung: von Websites fällt nur das Menü am Seitenanfang weg (z.B. \"Wegbeschreibung Leistungen Karriere Tie7 Space\"); Impressum, Datenschutz, Standortzeilen, Termine und Zwischenüberschriften bleiben wie gewünscht erhalten (Filter aus 1.00.0074 zurückgenommen)"
            ]
        },
        {
            version: "1.00.0074", date: "2026-12-15", changes: [
                "Firmenbeschreibung: von Websites werden nur ganze Sätze ergänzt - keine Menüpunkte (\"Leistungen\", \"Karriere\"), Überschriften oder Neuigkeiten mit Datum",
                "Firmenbeschreibung ohne \"Impressum: https://...\"/\"Datenschutz: ...\" und ohne Standortzeilen (Ort, \"Hauptbüro\", Adresse)",
                "Standorte: \"Hauptbüro\"/\"Hauptsitz\" und Adressen wie \"Dieselstraße 6, Osnabrück, 49076, DE\" werden erkannt; Sätze werden nicht mehr nach \"11.\" oder \"z.B.\" getrennt"
            ]
        },
        {
            version: "1.00.0073", date: "2026-12-15", changes: [
                "Import für alle Berufe: Stellenbezeichnungen und Kenntnisse aus 18 Berufsfeldern (u.a. Pflege, Elektro, Handwerk, Lager/Logistik, Buchhaltung, Büro, Vertrieb, Gastronomie, Erziehung, Produktion, Kfz, Ingenieurwesen, Recht, Medien, Labor), gruppiert in js/constants/ProfessionConstants.js",
                "Jede importierte Stelle bekommt ein Berufsfeld (Anzeige unter \"Stelle\"); weitere übliche Überschriften (\"Was Sie mitbringen\", \"Anforderungsprofil\", \"Unser Angebot\" ...) werden erkannt",
                "Kenntnisse erscheinen in richtiger Schreibweise (DATEV, Grundpflege ...); Titelzeilen mit \"Vollzeit\" o.ä. dahinter werden erkannt",
                "Server hat eine eigene Version mit Verlauf (Adminbereich → Version)"
            ]
        },
        {
            version: "1.00.0072", date: "2026-12-15", changes: [
                "Rechtschreibprüfung: Namen gelten nicht als Fehler - Firmen vor GmbH, AG, KG usw. (\"Hansaglo GmbH\"), Schreibweisen wie \"G&S\" oder \"SatConnect\", Abkürzungen in Großbuchstaben sowie Firma, Ansprechpartner und dein Name; Grammatik-Hinweise bleiben"
            ]
        },
        {
            version: "1.00.0071", date: "2026-12-15", changes: [
                "Anschreiben: auch der bearbeitbare Entwurf (Brieftext, Betreff, E-Mail, Wunsch, Anlagen) liegt verschlüsselt in der eigenen Datei und ist nach Verlassen und Neuladen wieder da",
                "Beim Verlassen des Bereichs, der Seite oder des Tabs werden ausstehende Änderungen sofort gesichert - auch ohne \"Speichern\"",
                "\"Bestätigen\" legt die E-Mail zusätzlich als Textdatei unter Dokumente → Email-Anschreiben ab; Textdateien haben dort einen Knopf \"Kopieren\""
            ]
        },
        {
            version: "1.00.0070", date: "2026-12-15", changes: [
                "KI-Dokumente anpassen: Unterlagen heißen immer wie ihre Datei unter Dokumente → Lebenslauf; der Name ist dort nicht mehr änderbar (nur selbst eingefügte Texte)"
            ]
        },
        {
            version: "1.00.0069", date: "2026-12-15", changes: [
                "Anschreiben: die aufbereiteten KI-Texte (mit deinen Änderungen) werden als eigene Datei mit GUID-Namen verschlüsselt auf dem Server gespeichert und beim Öffnen wieder geladen - nicht mehr im Datensatz der Bewerbung",
                "Änderungen an diesen Texten ersetzen dieselbe Datei (keine neuen Dateien bei jeder Änderung); ohne Verbindung bleiben die Texte vorerst im Datensatz"
            ]
        },
        {
            version: "1.00.0068", date: "2026-12-15", changes: [
                "KI-Dokumente anpassen: die Bezeichnung einer Unterlage folgt dem Namen der Datei unter Dokumente (nach dem Umbenennen), solange sie im Dialog nicht selbst geändert wurde"
            ]
        },
        {
            version: "1.00.0067", date: "2026-12-15", changes: [
                "Import: Adressen wie \"Dieselstraße 6, Osnabrück, 49076, DE\" werden richtig gelesen (Ort vor der PLZ, Land dahinter)",
                "Anschreiben: Firmenanschrift im Inland ohne \"D-\" vor der PLZ und ohne Land; sie folgt geänderten Firmendaten, solange sie nicht von Hand geändert wurde"
            ]
        },
        {
            version: "1.00.0066", date: "2026-12-15", changes: [
                "Anschreiben: deine bewerteten Kenntnisse gehen mit an die KI (zur Stelle passende zuerst); in den KI-Einstellungen abwählbar",
                "Anschreiben: der Schluss bittet immer um ein Vorstellungsgespräch bzw. freut sich auf ein Kennenlernen",
                "Firmenanschrift im Anschreiben ohne doppelten Firmennamen",
                "Hinweis auf fehlende Angaben mit Knopf \"⚙ Einstellungen\"; Änderungen an den Texten werden beim Schließen des Dialogs sofort gespeichert",
                "Import: REST-APIs als Kenntnis, Benefit-Zeilen in den Anforderungen (z.B. \"Benefits darüber hinaus: Hansefit ...\") wandern zu den Benefits, Statistik und Diagramm-Texte der Jobbörse (26%, Chart ...) entfallen",
                "Übersicht: die Liste der Kenntnisse erscheint nicht mehr als leere Bewerbung"
            ]
        },
        {
            version: "1.00.0065", date: "2026-12-15", changes: [
                "Absenderangaben aus dem Lebenslauf werden ohne eigene Meldung übernommen; der Hinweis auf noch offene Angaben passt sich an"
            ]
        },
        {
            version: "1.00.0064", date: "2026-12-15", changes: [
                "Name aus dem Lebenslauf besser erkannt: auch in Großbuchstaben oder untereinander, bestätigt durch die E-Mail-Adresse, häufigstes Vorkommen (z.B. Fußzeilen), Zahlungsangaben (Kontoinhaber), Name nach der Unterschrift am Ende (unter Ort und Datum oder als letzte Zeile)",
                "Fehlen noch Absenderangaben, liest die App bereits hochgeladene Lebensläufe einmal erneut und filtert ihre Texte für die KI neu"
            ]
        },
        {
            version: "1.00.0063", date: "2026-12-15", changes: [
                "Lebenslauf hochgeladen: leere Absenderangaben (Name, Anschrift, Telefon, E-Mail) werden daraus übernommen und für die KI herausgefiltert",
                "Anschreiben generieren: Hinweis auf noch nicht ausgefüllte Angaben (auch die Unterschrift) mit Link zum Ergänzen; vor dem Erstellen fragt die App einmal nach"
            ]
        },
        {
            version: "1.00.0062", date: "2026-12-15", changes: [
                "Neue Navigation: oben nur noch Suche & Übersicht, Kalender, + Neue Bewerbung und ⚙ Einstellungen; darin Kenntnisse, KI & Anschreiben, Daten und Konto mit eigener Menüzeile",
                "KI & Anschreiben (auch ohne Anmeldung): Absender und Unterschrift, Vorlagen, KI-Weg und Schlüssel, und welche Bereiche die KI lesen darf",
                "Anschreiben generieren: die Texte kommen aus Firma, Stelle, Anforderungen, Benefits und den hochgeladenen PDFs - persönliche Angaben werden vorher herausgefiltert",
                "Neue Knöpfe \"KI-Dokumente anpassen\" (Texte an/aus, hinzufügen, neu einlesen) und \"Generierte Texte ansehen/anpassen\" (Texte vor der KI-Anfrage ändern)",
                "Die KI schreibt keine Anrede mehr - Ansprechpartner und Firmenanschrift setzt die App selbst ein"
            ]
        },
        {
            version: "1.00.0061", date: "2026-12-15", changes: [
                "Anleitung \"KI für Anschreiben\" und Hinweise mit den deutschen Menüpunkten von Mistral (Abrechnung → Abonnement, API → Datenschutz, API → API-Schlüssel)"
            ]
        },
        {
            version: "1.00.0060", date: "2026-12-15", changes: [
                "KI-Guthaben: Reiter, Aufladen und die Option \"KI des Bewerbungsmanagers\" erscheinen nur, wenn die KI im Adminbereich eingerichtet ist",
                "Beim Aufladen steht unter jedem Betrag die Anzahl der Anschreiben (z.B. 5,00 € - 500 Anschreiben)",
                "Admin-Anleitung \"KI für Anschreiben\" an die neuen Mistral-Tarife angepasst (Pay-as-you-go statt Scale); verständliche Meldung, wenn bei Mistral Guthaben fehlt"
            ]
        },
        {
            version: "1.00.0059", date: "2026-12-14", changes: [
                "Anschreiben: Knopf \"Text prüfen\" - Rechtschreibung und Grammatik von Betreff, Brief und E-Mail mit LanguageTool (kostenlos); Fundstellen mit Ausschnitt, Vorschlag anklicken übernimmt ihn",
                "Nach dem Bearbeiten wird der Knopf hervorgehoben (\"geändert\"); mit eigenem LanguageTool-Server (Admin) prüft die App automatisch",
                "Rote Wellenlinien des Browsers jetzt auch in Betreff und E-Mail-Text"
            ]
        },
        {
            version: "1.00.0058", date: "2026-12-14", changes: [
                "Anschreiben generieren: in derselben KI-Anfrage zusätzlich ein kurzes E-Mail-Anschreiben (abschaltbar) - Betreff und Text bearbeiten, Grußformel, Name und Kontakt werden angehängt, kopieren oder im E-Mail-Programm öffnen (an Ansprechpartner bzw. Firma)"
            ]
        },
        {
            version: "1.00.0057", date: "2026-12-14", changes: [
                "Admin, Einrichtung → KI für Anschreiben: Rechner unter \"Preis je Anschreiben\" zeigt beim Tippen je Aufladung (5, 10, 20 €) Anzahl Anschreiben, Umsatzsteuer, Mistral-Kosten und was nach PayPal-, Karten- bzw. ohne Gebühr bleibt"
            ]
        },
        {
            version: "1.00.0056", date: "2026-12-14", changes: [
                "Anschreiben: Vorlagen - mehrere anlegen, kopieren, ändern und eine aktiv wählen; jede mit eigenen KI-Regeln, Gestaltung (Klassisch, Modern mit Farbe, Kompakt), Schriftgröße und Grußformel",
                "Neuer kostenloser Weg: OpenRouter mit eigenem Schlüssel (ohne Kreditkarte, bis 50 Anschreiben am Tag), mit Anleitung",
                "KI des Bewerbungsmanagers wird jetzt aus einem KI-Guthaben bezahlt: unter Konto → KI-Guthaben mit 5, 10 oder 20 € aufladen (PayPal, Karte, Überweisung, mit Rechnung); je Anschreiben wird ein fester Betrag abgebucht, bei einem Fehler zurückgebucht",
                "Admin: KI-Guthaben je Konto mit Buchungen, Korrektur mit Freigabe des Benutzers; AGB und Datenschutz ergänzt"
            ]
        },
        {
            version: "1.00.0055", date: "2026-12-14", changes: [
                "Neu unter \"Bewerbung & Ausgabe\": Anschreiben generieren - eine KI schreibt aus deinen Unterlagen und den Anforderungen der Firma einen Entwurf",
                "Meine Angaben (Briefkopf, Unterschrift als Bild), eigene Unterlagen und Regeln für die KI gelten für alle Bewerbungen; PDFs werden im Browser in Text umgewandelt",
                "Drei Wege: kostenlos über einen KI-Chat (kopieren und einfügen), mit eigenem Mistral-Schlüssel (mit Anleitung) oder mit der KI des Bewerbungsmanagers für Konten mit bezahlter Laufzeit",
                "Entwurf in der Briefansicht bearbeiten (fett, kursiv, Liste), danach bestätigen: PDF nach DIN 5008 mit Anschrift, Datum und Unterschrift wird als Anschreiben gespeichert",
                "Datenschutzerklärung: neuer Abschnitt 11 \"Anschreiben mit KI\""
            ]
        },
        {
            version: "1.00.0054", date: "2026-12-14", changes: [
                "Rechnung und Rechnungskorrektur (PDF): keine Überlappungen mehr im Kopf - lange Angaben (z.B. \"Zur Rechnung\") rücken in die nächste Zeile, lange Firmennamen und Leistungstexte werden umgebrochen, Tabelle rückt bei Bedarf nach unten"
            ]
        },
        {
            version: "1.00.0053", date: "2026-12-14", changes: [
                "Neuer Bereich \"Kalender\": Monatskacheln (jede Zeile eine Woche, mit KW), Tage mit Aktionen in den Statusfarben",
                "1, 3 oder 12 Monate, monatsweise vor und zurück, \"Heute\"; Darüberfahren zeigt Firma und Status, Klick zeigt alle Aktionen des Tages mit Link zur Bewerbung"
            ]
        },
        {
            version: "1.00.0052", date: "2026-12-14", changes: [
                "Aktiver Bereich in der Navigation dezenter: etwas hellerer Knopf mit lila Unterkante"
            ]
        },
        {
            version: "1.00.0051", date: "2026-12-14", changes: [
                "Hauptnavigation zeigt den aktuellen Bereich (heller Knopf mit farbiger Unterkante; Detail- und Bearbeiten-Seiten gehören zu Suche & Übersicht)",
                "Daten → Version: unter \"Was ist neu?\" der Verlauf aller Versionen mit Datum und Änderungen"
            ]
        },
        {
            version: "1.00.0050", date: "2026-12-14", changes: [
                "Admin → Konten: \"Löschung am\" folgt immer \"Bezahlt bis\" (+60 Tage, auch bei laufender Laufzeit; leer, wenn Bezahlt bis leer ist); fett, wenn die Laufzeit schon abgelaufen ist"
            ]
        },
        {
            version: "1.00.0049", date: "2026-12-14", changes: [
                "Zugang wiederherstellen: der Link nach der Schutzfrist gilt 24 Stunden (statt 2)"
            ]
        },
        {
            version: "1.00.0048", date: "2026-12-14", changes: [
                "Mein Konto → Persönliche Daten: \"Freigabe für den Support\" - der Benutzer erlaubt befristet (höchstens 30 Tage), was der Admin ändern darf; zurückziehen jederzeit, Verlauf der Änderungen",
                "Admin → Konten: Zeile anklicken zeigt alle Daten; ändern (Bezahlt bis setzen oder leeren, E-Mail, Anmeldung zurücksetzen, Kündigung aufheben) nur mit Freigabe, Mail an den Benutzer",
                "Zugang verloren: nach der Schutzfrist von 72 Stunden kommt automatisch eine Mail mit Einmal-Link (2 Stunden gültig) zum Neu-Einrichten"
            ]
        },
        {
            version: "1.00.0047", date: "2026-12-14", changes: [
                "Adminbereich moderner und leserlicher: Karten auf hellgrauem Grund, Reiterleiste bleibt oben, flache einheitliche Knöpfe, kompakte Tabellen mit kleinem Spaltenkopf",
                "Einrichtung: Schrittliste und Inhalt als Karten; Werkzeuge in Abschnitte gegliedert",
                "Erstattungsstand in der Zahlungsliste auf Deutsch (z.B. \"wird wiederholt\")"
            ]
        },
        {
            version: "1.00.0046", date: "2026-12-14", changes: [
                "Erstattung bei Störung von PayPal/Stripe (z.B. 503): bis zu 5 Versuche im Abstand von 30 Sekunden, danach stündlich",
                "Kündigungsmail geht erst raus, wenn alle Erstattungen erledigt oder die 5 Versuche ausgereizt sind; spätere Erfolge kommen als eigene Bestätigung",
                "Admin zeigt den Stand der Versuche (z.B. \"Versuch 2 von 5\", nächster Versuch)"
            ]
        },
        {
            version: "1.00.0045", date: "2026-12-14", changes: [
                "Kündigungsmail: Eingang, Vertrag und Erstattungen je Zahlung als übersichtliche Tabelle (liefen vorher in einer Zeile zusammen)"
            ]
        },
        {
            version: "1.00.0044", date: "2026-12-14", changes: [
                "Adminbereich Werkzeuge: Mail-Protokoll (Zeit, Empfänger, Betreff, Anhänge mit Größe, Ergebnis und Antwort des Mailservers)"
            ]
        },
        {
            version: "1.00.0043", date: "2026-12-14", changes: [
                "Kündigen/Widerruf: eine einzige Mail an den Kunden (Bestätigung, Eingang des Widerrufs, Erstattung je Zahlung mit Summe, alle Rechnungskorrekturen im Anhang) statt einer Mail je Vorgang",
                "Betreiber bekommt ebenfalls eine Sammelmail mit dem, was noch zu tun ist"
            ]
        },
        {
            version: "1.00.0042", date: "2026-12-14", changes: [
                "Admin \"Widerrufe\": alle betroffenen Zahlungen mit Stand der Erstattung (nicht nur die erste)",
                "Fehlgeschlagene Erstattung bei PayPal/Stripe: Knopf \"Erneut versuchen\" im Adminbereich",
                "Kunde bekommt auch bei fehlgeschlagener Erstattung eine Mail (wird von Hand erledigt)"
            ]
        },
        {
            version: "1.00.0041", date: "2026-12-14", changes: [
                "Kündigen: Bestätigung zeigt die Erstattung je Zahlung (Kennung, Betrag, Stand)",
                "Test: zwei Käufe (3 + 9 Monate) am selben Tag gekündigt werden beide voll erstattet"
            ]
        },
        {
            version: "1.00.0040", date: "2026-12-14", changes: [
                "Karten auf der Kontoseite stärker durchscheinend (Weiß mit 50 % Deckkraft)",
                "Kaufen und Laufzeit verlängern stehen allein: nur \"Zurück\" und das Formular, ohne Vertragskarte, Testhinweis, Zahlungen und Kündigen",
                "\"Kündigung ansehen\" holt den ganzen Bereich ins Bild; \"Vertrag kündigen\" geht erst mit gesetztem Haken"
            ]
        },
        {
            version: "1.00.0039", date: "2026-12-14", changes: [
                "Kontoseite heißt \"Mein Konto\"; die angemeldete E-Mail-Adresse steht rechts im Kopf (schmal darunter)"
            ]
        },
        {
            version: "1.00.0038", date: "2026-12-14", changes: [
                "Konto: Reiter Login, Persönliche Daten und Löschen im gleichen Kartendesign wie \"Zahlung\" (Titel mit Zustand, Text, Knöpfe rechts)",
                "Karten leicht durchscheinend (Weiß mit 90 % Deckkraft), der Hintergrund schimmert durch"
            ]
        },
        {
            version: "1.00.0037", date: "2026-12-14", changes: [
                "Konto \"Zahlung\" nach Browser-Prüfung nachgebessert: Links als Textlinks statt Kästchen, Datum zweistellig (14.03.2027)",
                "Vertragskarte zeigt \"Letzte Zahlung\" (Betrag und Zahlungsart) wie im Entwurf",
                "Klappbereiche mit einheitlichem Pfeil, Rechnungsadresse zweispaltig, ruhigere Texte im Kündigen-Bereich"
            ]
        },
        {
            version: "1.00.0036", date: "2026-12-13", changes: [
                "Konto \"Zahlung\" aufgeräumt: Vertragskarte mit Zustand (Kostenlos, Aktiv, Gekündigt, Abgelaufen), bezahlt bis und Restlaufzeit",
                "Vor dem ersten Kauf zwei Karten: \"Konto mit Laufzeit\" mit Vorteilen und \"Kostenlos\" mit dem, was ohne Kauf geht",
                "Kaufen als Formular mit Zusammenfassung daneben; danach nur noch \"Laufzeit verlängern\" mit vorbelegten, aufklappbaren Angaben",
                "\"Deine Zahlungen\" und \"Vertrag kündigen\" als Klappbereiche"
            ]
        },
        {
            version: "1.00.0035", date: "2026-12-13", changes: [
                "Versionsnummer (Version.Release.Build = Nummer der Lieferung) auf der Seite \"Daten\" und im Adminbereich unter \"Version\" mit Verlauf"
            ]
        },
        {
            version: "1.00.0034", date: "2026-12-13", changes: [
                "PayPal und Stripe mit je einem Satz Zugangsdaten für Test (Sandbox) und Live; der Modus schaltet sofort um",
                "Begonnene Zahlungen laufen nach dem Umschalten mit ihren Zugangsdaten zu Ende",
                "Testzahlungen mit eigenen Rechnungsnummern TEST-..., Hinweis \"Testbetrieb\" für Kunden, Kennzeichen TEST in den Listen",
                "Verbindung prüfen zeigt beide Sätze; ältere Einstellungen werden automatisch umgezogen"
            ]
        },
        {
            version: "1.00.0033", date: "2026-12-13", changes: [
                "Anfragen an PayPal/Stripe mit Zeitgrenze (20 s), damit niemand auf der Anbieterseite hängen bleibt",
                "Rückkehr vom Zahlungsanbieter im Server-Protokoll; Adminbereich zeigt, ob der Käufer zurückkam, und den Stand bei PayPal"
            ]
        },
        {
            version: "1.00.0032", date: "2026-12-13", changes: [
                "Konto in Bereiche aufgeteilt: Zahlung, Login, Persönliche Daten, Löschen",
                "Nach der Zahlung: Bestätigung mit Betrag und Rechnung, dauerhafter Zahlungsstatus",
                "Zahlungen ohne Rückkehr werden beim Anbieter nachgefragt (Konto öffnen, stündlich, Knopf im Adminbereich)",
                "Anmeldetext umgebrochen, Wiederherstellungscodes im Rahmen, Haken-Zeilen ganz klickbar"
            ]
        },
        {
            version: "1.00.0031", date: "2026-12-13", changes: [
                "Klare Meldung, wenn Passkeys am fehlenden SSL-Zertifikat scheitern; Anleitung HTTPS/Let's Encrypt ausführlich"
            ]
        },
        {
            version: "1.00.0030", date: "2026-12-13", changes: [
                "Adminbereich: Knöpfe im Kopf gleich groß"
            ]
        },
        {
            version: "1.00.0029", date: "2026-12-12", changes: [
                "netcup-Anleitung: Erklärung der DMARC-Berichtsadresse"
            ]
        },
        {
            version: "1.00.0028", date: "2026-12-12", changes: [
                "Genauere Fehlermeldungen beim Passkey (mit technischem Grund)",
                "Meldungen farbig: Fehler rot, Erfolg grün"
            ]
        },
        {
            version: "1.00.0027", date: "2026-12-12", changes: [
                "Mails professionell: Anrede \"Sie\", Grußformel, Unterschrift, Anbieterangaben, HTML-Fassung",
                "Adminbereich: \"Spam-Schutz prüfen\" (SPF, DKIM, DMARC)"
            ]
        },
        {
            version: "1.00.0026", date: "2026-12-12", changes: [
                "Adminbereich: Anmeldung per Passkey; Admin-Schlüssel im Passwort-Manager speicherbar"
            ]
        },
        {
            version: "1.00.0025", date: "2026-12-12", changes: [
                "Aufräumen löscht Dateien, die sich nicht mehr entschlüsseln lassen (mit Schutz bei falschem Hauptschlüssel)"
            ]
        },
        {
            version: "1.00.0024", date: "2026-12-12", changes: [
                "Hochgeladene Dateien mit eigenem Schlüssel je Benutzer verschlüsselt; Hinweise in AGB, Datenschutz und App"
            ]
        },
        {
            version: "1.00.0023", date: "2026-12-12", changes: [
                "Hochgeladene Dateien AES-256 verschlüsselt",
                "Adminbereich: Links im Kopf lesbar"
            ]
        },
        {
            version: "1.00.0022", date: "2026-12-12", changes: [
                "Adminbereich: Erklärung \"Was passiert beim stündlichen Aufräumen?\""
            ]
        },
        {
            version: "1.00.0021", date: "2026-12-12", changes: [
                "Kündigen ohne Kontoangaben: Hinweis auf die nicht erfüllbare Rückzahlungspflicht"
            ]
        },
        {
            version: "1.00.0020", date: "2026-12-12", changes: [
                "IBAN-Prüfung beim Kündigen, Erstattung per GiroCode im Adminbereich"
            ]
        },
        {
            version: "1.00.0019", date: "2026-12-12", changes: [
                "\"Vertrag kündigen und Konto löschen\" gekoppelt; Verlängern mit den Daten der letzten Bestellung"
            ]
        },
        {
            version: "1.00.0018", date: "2026-12-12", changes: [
                "Kündigen mit anteiliger Erstattung und Rechnungskorrektur"
            ]
        },
        {
            version: "1.00.0001 - 1.00.0017", date: "", changes: [
                "Frühere Lieferungen: Bewerbungen, Import, Konten mit Anmeldung, Zahlung, Rechnungen, Webhosting (Plesk) - Einzelheiten in AI/log/log.md"
            ]
        }
    ];

    /** Datum deutsch (13.12.2026). */
    static formatDate(date = AppVersion.DATE) {
        const [year, month, day] = String(date).split("-");
        return year && month && day ? `${day}.${month}.${year}` : "";
    }
}
