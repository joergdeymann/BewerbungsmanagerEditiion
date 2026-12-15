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
    static VERSION = "1.00.0002";
    static DATE = "2026-12-15";

    /**
     * Verlauf, neueste zuerst.
     * @type {{version: string, date: string, changes: string[]}[]}
     */
    static HISTORY = [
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
