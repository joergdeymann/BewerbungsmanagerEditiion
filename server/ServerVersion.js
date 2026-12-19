// server/ServerVersion.js
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Version des Servers (Node: server.js, server/, payment/server/) im Format Version.Release.Build ("1.00.0002"),
 * unabhängig von der Version der App im Browser (js/constants/AppVersion.js).
 * Bei jeder Lieferung, die Server-Dateien ändert: VERSION und DATE anpassen und oben in HISTORY die Änderungen
 * eintragen (kurz, für den Betreiber verständlich). Der Build zählt nur Server-Lieferungen.
 *
 * Der laufende Server merkt sich beim Start seine Version (RUNNING). Liegen auf dem Webspace neuere Dateien
 * (fileVersion), wurde der Server nach dem Hochladen noch nicht neu gestartet - der Adminbereich zeigt das an.
 */
export class ServerVersion {
    static VERSION = "1.00.0034";
    static DATE = "2026-12-18";

    /**
     * Verlauf, neueste zuerst.
     * @type {{version: string, date: string, changes: string[]}[]}
     */
    static HISTORY = [
        {
            version: "1.00.0034", date: "2026-12-19", changes: [
                "Schlüssel der vertraulichen Werte: GET /api/admin/secrets (Stand, Prüfwert), GET /api/admin/secrets/key (Sicherung), POST /api/admin/secrets/restore (nur mit passendem Schlüssel, alter als .bak), POST /api/admin/secrets/drop-unreadable; andere Prozesse lesen eine ersetzte Schlüsseldatei neu"
            ]
        },
        {
            version: "1.00.0033", date: "2026-12-19", changes: [
                "Vertrauliche Werte verschlüsselt gespeichert (server/SecretBox.js, AES-256-GCM, Schlüssel data/secrets-key.txt oder SECRETS_KEY): alle Geheimnisse in data/settings.json (ältere beim Start verschlüsselt, nicht lesbare gemeldet) und das Geheimnis der Code-App am Konto (ältere beim nächsten Anmelden)"
            ]
        },
        {
            version: "1.00.0032", date: "2026-12-19", changes: [
                "Claude-Fehler verständlich (AiHandler.claudeError: kein Guthaben, unbekanntes Modell, sonst Meldung von Anthropic; Protokoll ohne Inhalte); POST /api/admin/ai/fill-test prüft Schlüssel, Guthaben und Modell"
            ]
        },
        {
            version: "1.00.0031", date: "2026-12-19", changes: [
                "Claude-Schlüssel (sk-ant-) wird nur für \"Fehlende Felder ergänzen\" genutzt: im Feld AI_API_KEY abgelehnt (SettingsStore.validate) bzw. ignoriert (AiHandler.serviceKey/serviceFromEnv); Warnung am Feld (SettingsStore.wrongKey) und in /api/admin/ai/fill (claudeKeyInMistral)"
            ]
        },
        {
            version: "1.00.0030", date: "2026-12-18", changes: [
                "Mail-Art \"support\" (AccountConstants.MAIL_TOPICS): Antwort-Mails mit Abbestell-Link und List-Unsubscribe; ohne Konto eigener Schlüssel je Anfrage (SupportStore.mailKey, AccountHandler.extraUnsubscribe)",
                "Moderatoren (server/support/SupportModerators.js, data/support-moderators.json): Routen /api/moderator (me, accept, leave, notify, support/...), Admin: /api/admin/support/moderators (Liste, add, remove), Einladungs-Mail; Zugriff nur nach Zustimmung und mit Passkey/Code-App; ohne Kunden-E-Mail, ohne Löschen",
                "Support-Anwesenheit für Admin und Moderatoren mit gerade geöffneter Anfrage; Benachrichtigungs-Mails auch an Moderatoren (abschaltbar), nicht wenn jemand vom Support online ist"
            ]
        },
        {
            version: "1.00.0029", date: "2026-12-18", changes: [
                "Support: Online-Anzeige (server/support/SupportPresence.js, data/support-presence.json - nur letzter Zeitpunkt je Benutzer bzw. Admin); Live-Sitzung (beide online): keine Grenze für Nachrichten (Obergrenze 2000 je Anfrage), keine Benachrichtigungs-Mails; Admin-Antworten ohne Grenze"
            ]
        },
        {
            version: "1.00.0028", date: "2026-12-18", changes: [
                "Support (server/support/SupportHandler.js, SupportStore.js, data/support.json): Anfragen je Konto bzw. Browser-Kennung, nur eigene sichtbar; Admin-Routen /api/admin/support (Liste, Anzahl, Antwort, Einstufung, Löschen); Mail an den Betreiber bei neuer Anfrage/Nachricht (ohne Inhalt, an SUPPORT_NOTIFY_EMAIL, MAIL_REPLY_TO oder LEGAL_EMAIL) und an den Benutzer bei Antwort; höchstens 5 neue Anfragen je Stunde, 10 offene je Benutzer; Löschung 12 Monate nach der letzten Nachricht"
            ]
        },
        {
            version: "1.00.0027", date: "2026-12-18", changes: [
                "Startseite: eigene CSS- und JS-Dateien mit ?v=<App-Version> (StaticFileHandler.versioned), damit auch ein Zwischenspeicher vor dem Server nach einem Update die neuen Dateien liefert"
            ]
        },
        {
            version: "1.00.0026", date: "2026-12-18", changes: [
                "Missbrauchsschutz der KI-Ergänzung (server/ai/AiFillGuard.js): sofortige Sperre mit Begründung bei Anweisungen an die KI im Text, mehr als 6 Anfragen in 2 Minuten, derselben Anzeige 3-mal mit neuer Kennung oder 5 abgelehnten Anfragen in einer Stunde; Admin ausgenommen; Sperre im Adminbereich als \"automatisch\" markiert, Begründung auch beim Benutzer"
            ]
        },
        {
            version: "1.00.0025", date: "2026-12-18", changes: [
                "Adminbereich → KI → \"KI-Ergänzung beim Import\": ein/aus für Benutzer, Grenze je Konto und Tag, Grenze aller zusammen je Tag, heute genutzt, Konten sperren/entsperren (data/ai-fill-settings.json, server/ai/AiFillSettings.js)",
                "POST /api/ai/fill-fields: je Bewerbung nur einmal (appId, am Konto gemerkt), Admin ohne Grenzen und auch bei abgeschalteter Ergänzung; Fehler der KI zählen nicht"
            ]
        },
        {
            version: "1.00.0024", date: "2026-12-18", changes: [
                "POST /api/ai/fill-fields: fehlende Felder mit Claude (ANTHROPIC_API_KEY, ANTHROPIC_MODEL, Standard claude-haiku-5-5) über ein Werkzeug mit fester Antwortform; Prüfung der Antwort (shared/AiFieldConstants.js); nur angemeldet, AI_FILL_DAILY_LIMIT je Konto und Tag; Verbrauch im KI-Protokoll (ohne Inhalt)",
                "server/ai/AiFillSamples.js: Beispiele ohne Konto (data/ai-fill-samples, 90 Tage, höchstens 500; Testdaten-Repository ki/<portal>/); Adminbereich → Verbesserungen zeigt sie (GET /api/admin/ai-fill-samples)",
                "Einstellungen → KI: Claude-Schlüssel, Modell, Tagesgrenze, Preise"
            ]
        },
        {
            version: "1.00.0023", date: "2026-12-18", changes: [
                "GET /api/geo/city?zip= (Orte zur PLZ) und /api/geo/check?zip=&city=&street= (passen Ort und Straße?) über OpenPLZ API"
            ]
        },
        {
            version: "1.00.0022", date: "2026-12-18", changes: [
                "GET /api/geo/zip?city=&street= (server/ZipLookupHandler.js): Postleitzahl über OpenPLZ API (openplzapi.org, feste Adresse, Open Data), nur eindeutige Treffer, gleiche Herkunft, Grenze je Nutzer, Ergebnisse im Speicher"
            ]
        },
        {
            version: "1.00.0021", date: "2026-12-18", changes: [
                "/api/notice liefert zusätzlich app (Version der App-Dateien auf dem Server), damit offene Tabs nach einem Push \"Jetzt neu laden\" anbieten"
            ]
        },
        {
            version: "1.00.0020", date: "2026-12-18", changes: [
                "Testmodus für Bewerbungs-Mails: POST /api/account/mail-test/start (Test-Adresse eintragen; eigene Konto-Adresse sofort, sonst 6-stelliger Code per Mail, 30 Minuten, höchstens 5 Versuche, Mail-Grenzen wie beim Anmeldelink), /mail-test/verify, /mail-test (an/aus/entfernen); /api/account/me liefert mailTest"
            ]
        },
        {
            version: "1.00.0019", date: "2026-12-18", changes: [
                "Beispielseiten: die gelesenen Zeilen (ohne Profil-Hinweise) stehen mit in der .json (text), damit sich die Erkennung ohne die Seite nachstellen lässt",
                "Dieselbe Anzeige erneut importiert (LinkedIn currentJobId, Indeed jk): alte Fassung wird ersetzt, auch im Testdaten-Repository; \"Löschen\" im Adminbereich löscht auch dort (TestdataUploader.remove)"
            ]
        },
        {
            version: "1.00.0018", date: "2026-12-18", changes: [
                "Beispielseiten aus Suchergebnissen mit geöffneter Anzeige (LinkedIn currentJobId, Indeed jk) heißen nach der Anzeige (job-<nummer>) statt \"search-results\""
            ]
        },
        {
            version: "1.00.0017", date: "2026-12-18", changes: [
                "Prüfung der Verbindung zum Testdaten-Repository (POST /api/admin/check, Ziel testdata): Repository privat und erreichbar, Schreibrecht, Branch vorhanden - liest nur, schreibt nichts"
            ]
        },
        {
            version: "1.00.0016", date: "2026-12-18", changes: [
                "Beispielseiten ins private Testdaten-Repository (server/admin/TestdataUploader.js): GitHub-Schnittstelle Contents, Schlüssel nur aus TESTDATA_GITHUB_TOKEN (fine-grained, nur Testdaten-Repository), Repository TESTDATA_GITHUB_REPO (Standard joergdeymann/BewerbungsmanagerTestdata), Branch TESTDATA_GITHUB_BRANCH (main)",
                "SampleStore: Übertragung im Hintergrund nach dem Speichern, Ergebnis in der .json, POST /api/admin/jobboard-samples/upload-pending, Schalter uploadEnabled; Dateinamen aus dem letzten Teil der Adresse"
            ]
        },
        {
            version: "1.00.0015", date: "2026-12-18", changes: [
                "Beispielseiten der Jobbörsen beim Import des Admins sammeln (server/admin/SampleStore.js, data/jobboard-samples/<portal>/): GET/POST /api/admin/jobboard-samples(/state|/file|/zip|/delete), je Portal höchstens 30, ZIP ohne Fremdpaket (server/admin/ZipWriter.js)"
            ]
        },
        {
            version: "1.00.0014", date: "2026-12-18", changes: [
                "Übergabe vom Lesezeichen an ein neues App-Fenster über den Server (server/ImportInboxHandler.js): POST /api/import-inbox (Formular aus dem Tab der Anzeige) legt die Seite höchstens 10 Minuten in data/import-inbox/ ab, GET /api/import-inbox?token= (nur eigene Seite) liefert sie einmal aus und löscht sie"
            ]
        },
        {
            version: "1.00.0013", date: "2026-12-18", changes: [
                "Server-Chrome für LinkedIn entfernt (BrowserSession, BrowserHandler, BrowserCheck, BrowserScripts, CdpClient; Routen /api/browser-fetch und /api/browser-status; npm run browser:check) - LinkedIn nur noch über das Lesezeichen, /api/fetch-url lehnt LinkedIn ab"
            ]
        },
        {
            version: "1.00.0012", date: "2026-12-18", changes: [
                "Adminbereich → Verbesserungen: GET /api/admin/improvements (server/admin/Improvements.js) - Beispielseiten je Jobbörse (testdata/jobboards), Stand der Arbeitsagentur-Schnittstelle, offene Entscheidungen",
                "Arbeitsagentur-Schnittstelle merkt sich den Stand in data/jobboard-status.json (Zeitpunkte, Feldnamen der Antwort, fehlende Felder, Fehlertext - keine Inhalte)"
            ]
        },
        {
            version: "1.00.0011", date: "2026-12-18", changes: [
                "Jobbörsen (shared/JobBoardConstants.js): /api/fetch-url lehnt Portale ab, deren Nutzungsbedingungen automatisches Auslesen untersagen (StepStone, Indeed, XING, Monster u. a.) - nur über das Lesezeichen",
                "Arbeitsagentur: GET /api/jobboard/arbeitsagentur?refnr=... (server/JobBoardHandler.js) über die öffentliche Schnittstelle der Jobsuche, nur diese feste Adresse, gleiche Herkunft, begrenzte Anzahl, Antwort auf die nötigen Felder reduziert"
            ]
        },
        {
            version: "1.00.0010", date: "2026-12-18", changes: [
                "Mails (MailLayout): Aufbau mit Tabellen über die volle Breite für schmale Bildschirme (iPhone), lange Adressen brechen um; beschriftete Links \"[Abbestellen](url)\" (im HTML nur das Wort, im Text mit Adresse); Fußzeile bricht nur an den Punkten um, Impressum als Link; Aufzählungen je auf eigener Zeile"
            ]
        },
        {
            version: "1.00.0009", date: "2026-12-18", changes: [
                "Nach einem Push: Plesk-Bereitstellungsaktion \"touch tmp/deployed.txt\"; der Server prüft alle 15 Sekunden und startet je nach Einstellung sofort, mit Hinweis nach dem Vorlauf oder gar nicht neu (RestartPlanner.checkDeploy/watchDeploy)",
                "Adminbereich: POST /api/admin/restart-deploy { mode: now | warn | off, leadMinutes }; restart-plan.json mit deploy und lastDeployAt"
            ]
        },
        {
            version: "1.00.0008", date: "2026-12-18", changes: [
                "Abbestellbare E-Mails (server/account/MailPreferences.js): am Konto mailOptOut und mailKey; POST /api/account/mail-settings (angemeldet), POST /api/account/mail/unsubscribe (Schlüssel aus dem Link), /api/mail/unsubscribe (One-Click nach RFC 8058, GET leitet nur zur Seite)",
                "Mailer: Kopfzeilen List-Unsubscribe und List-Unsubscribe-Post für abbestellbare Mails",
                "Wartungs-Mail nur an Konten, die sie nicht abbestellt haben, mit eigenem Abbestell-Link",
                "Sofort neu starten mit Hinweis: Neustart erst nach dem Vorlauf (RestartPlanner.soon); Vorlauf bis 30 Tage"
            ]
        },
        {
            version: "1.00.0007", date: "2026-12-18", changes: [
                "Geplanter Neustart (server/RestartPlanner.js, data/restart-plan.json): Zeitpunkt bis 30 Tage voraus, übersteht einen Neustart dazwischen; der Server startet zum Zeitpunkt selbst neu",
                "Hinweis für alle, die die App offen haben: GET /api/notice (öffentlich, nur Zeitpunkt und Text) ab dem eingestellten Vorlauf",
                "E-Mail an alle bestätigten Konten beim Planen: Zeitpunkt (deutsche Zeit), Bitte um Speichern, Neuerungen; die zuletzt angekündigte Version wird gemerkt",
                "Adminbereich: GET /api/admin/restart-plan, POST /api/admin/restart { mode: now | plan }, POST /api/admin/restart-cancel"
            ]
        },
        {
            version: "1.00.0006", date: "2026-12-17", changes: [
                "Aufladungen bei Mistral: optionaler Link je Aufladung (z.B. zur Rechnung bei Mistral, nur https)"
            ]
        },
        {
            version: "1.00.0005", date: "2026-12-17", changes: [
                "Neustart aus dem Adminbereich (POST /api/admin/restart, nur Admin): auf Plesk wird tmp/restart.txt berührt und der Prozess nach laufenden Anfragen beendet - Passenger startet beim nächsten Aufruf mit den neuen Dateien; lokal nur ein Hinweis"
            ]
        },
        {
            version: "1.00.0004", date: "2026-12-17", changes: [
                "Preise von Mistral automatisch: monatlich (beim stündlichen Aufräumen, wenn fällig) aus der öffentlichen Preisliste von LiteLLM, umgerechnet mit dem EZB-Kurs, gespeichert in data/ai-prices.json; bei Fehler gelten die letzten Preise, neuer Versuch am nächsten Tag",
                "Eigene Preise in den Einstellungen (AI_COST_INPUT/AI_COST_OUTPUT) haben Vorrang; Route POST /api/admin/ai/prices-update zum sofortigen Aktualisieren",
                "Konten: Anlegedatum nutzt dieselbe Uhr wie der übrige Server (behebt einen vom Datum abhängigen Testfehler beim Aufräumen, keine Änderung im Betrieb)"
            ]
        },
        {
            version: "1.00.0003", date: "2026-12-16", changes: [
                "KI-Kosten je Anfrage: bei der KI des Bewerbungsmanagers werden Tokens, echte Kosten (Preis je 1 Mio. Tokens, AI_COST_INPUT/AI_COST_OUTPUT) und die Abbuchung beim Kunden in data/ai-usage.json mitgeschrieben - ohne Inhalte",
                "Adminbereich → KI: Routen /api/admin/ai (Überblick je Monat und je Anfrage, Aufladungen bei Mistral eintragen/löschen, Käufe von KI-Guthaben) und /api/admin/ai/mistral (Budget/Guthaben bei Mistral abfragen, keine Tokens)",
                "Einstellungen: Mistral-Preise für Eingabe und Ausgabe"
            ]
        },
        {
            version: "1.00.0002", date: "2026-12-15", changes: [
                "Eigene Server-Version mit Verlauf; der Adminbereich zeigt laufende und hochgeladene Version und meldet, wenn der Server neu gestartet werden muss",
                "Rechtschreibprüfung (/api/spellcheck): gibt die Art der Fundstelle mit (Rechtschreibung oder Grammatik), damit Namen nicht als Fehler gelten",
                "Neue Route PUT /api/document: ersetzt den Inhalt einer eigenen Textdatei (gespeicherte KI-Texte und Entwurf des Anschreibens) verschlüsselt unter demselben GUID-Namen - nur eigene .txt-Dateien, eigenes Limit 300 je Stunde"
            ]
        },
        {
            version: "1.00.0001", date: "2026-12-14", changes: [
                "Stand vor der eigenen Server-Version (App 1.00.0001 bis 1.00.0068): Konten mit Passkey/Anmeldelink, Abgleich zwischen Geräten, Dokumente verschlüsselt (AES-256-GCM, eigener Schlüssel je Benutzer), Zahlungen und Rechnungen (PayPal/Stripe), KI-Anschreiben (eigener Schlüssel, OpenRouter, KI-Guthaben), Rechtschreibprüfung, Aufräumen per geplanter Aufgabe, Adminbereich"
            ]
        }
    ];

    /** Version, mit der dieser Prozess gestartet wurde. */
    static RUNNING = ServerVersion.VERSION;
    static STARTED_AT = new Date().toISOString();

    static FILE = fileURLToPath(import.meta.url);

    /**
     * Version aus einer Datei lesen (ohne sie zu laden): server/ServerVersion.js bzw. js/constants/AppVersion.js.
     * @returns {Promise<string>} Version oder "".
     */
    static async fileVersion(file = ServerVersion.FILE) {
        try {
            const text = await fs.readFile(file, "utf8");
            return text.match(/static VERSION = "([^"]+)"/)?.[1] ?? "";
        } catch {
            return "";
        }
    }

    /**
     * Überblick für den Adminbereich.
     * @param {string} appRunning Version der App, mit der der Server gestartet wurde.
     * @param {string} root Wurzelverzeichnis der App.
     */
    static async status(appRunning, root = path.resolve(path.dirname(ServerVersion.FILE), "..")) {
        const serverFiles = await ServerVersion.fileVersion();
        const appFiles = await ServerVersion.fileVersion(path.join(root, "js", "constants", "AppVersion.js"));
        return {
            running: ServerVersion.RUNNING,
            files: serverFiles || ServerVersion.RUNNING,
            date: ServerVersion.DATE,
            startedAt: ServerVersion.STARTED_AT,
            appRunning,
            appFiles: appFiles || appRunning,
            // Neue Server-Dateien hochgeladen, aber der Prozess läuft noch mit dem alten Stand
            restartNeeded: Boolean(serverFiles && serverFiles !== ServerVersion.RUNNING),
            history: ServerVersion.HISTORY
        };
    }

    static formatDate(date = ServerVersion.DATE) {
        const [year, month, day] = String(date).split("-");
        return year && month && day ? `${day}.${month}.${year}` : "";
    }
}
