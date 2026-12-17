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
    static VERSION = "1.00.0005";
    static DATE = "2026-12-17";

    /**
     * Verlauf, neueste zuerst.
     * @type {{version: string, date: string, changes: string[]}[]}
     */
    static HISTORY = [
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
