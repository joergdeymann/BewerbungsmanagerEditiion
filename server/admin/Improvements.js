// server/admin/Improvements.js
import fs from "node:fs/promises";
import path from "node:path";
import { JobBoardConstants } from "../../shared/JobBoardConstants.js";

/**
 * Adminbereich → Verbesserungen: was sich am Import noch verbessern lässt, mit Stand.
 * - Je Jobbörse: wie übernommen wird (Lesezeichen, Schnittstelle, Server) und wie viele Beispielseiten in
 *   testdata/jobboards/<portal>/ liegen (daran wird die Erkennung geprüft und verbessert).
 * - Schnittstelle der Arbeitsagentur: wann zuletzt erfolgreich, welche Felder fehlten (nur Feldnamen).
 * - Offene Entscheidungen.
 */
export class Improvements {
    // Portale, für die Beispielseiten am meisten bringen
    static MAIN = ["stepstone", "indeed", "xing", "arbeitsagentur", "linkedin"];

    static ACCESS = {
        false: "nur Lesezeichen",
        api: "Schnittstelle (Server) oder Lesezeichen",
        true: "Server oder Lesezeichen"
    };

    /**
     * @param {{rootDir: string, jobBoardStatus?: Function}} options
     */
    constructor({ rootDir, jobBoardStatus = async () => ({}) }) {
        this.samplesDir = path.join(path.resolve(rootDir), "testdata", "jobboards");
        this.jobBoardStatus = jobBoardStatus;
    }

    async samples(id) {
        try {
            return (await fs.readdir(path.join(this.samplesDir, id))).filter(name => name.toLowerCase().endsWith(".html")).length;
        } catch {
            return 0;
        }
    }

    async list() {
        const boards = [];
        for (const board of JobBoardConstants.BOARDS) {
            boards.push({ id: board.id, name: board.name, kind: board.kind, access: Improvements.ACCESS[String(board.serverFetch)], samples: await this.samples(board.id) });
        }
        const missing = boards.filter(board => Improvements.MAIN.includes(board.id) && !board.samples).map(board => board.name);
        const aa = await this.jobBoardStatus();
        const aaChecked = Boolean(aa.lastSuccessAt) && !(aa.missing ?? []).length;
        const items = [
            {
                id: "jobboard-samples",
                state: missing.length ? "open" : "done",
                title: "Erkennung der Jobbörsen an echten Anzeigen prüfen",
                text: missing.length
                    ? `Noch keine Beispielseiten für: ${missing.join(", ")}. Die Erkennung arbeitet bisher allgemein (Stellendaten und Text der Seite).`
                    : "Für die wichtigsten Portale liegen Beispielseiten vor. Neue Fehlerfälle einfach dazulegen.",
                steps: [
                    "Stellenanzeige im Browser öffnen (nicht angemeldet, oder eine Anzeige ohne persönliche Angaben).",
                    "Speichern unter → \"Webseite, nur HTML\".",
                    "Datei im Projekt unter testdata/jobboards/<portal>/ ablegen, z. B. testdata/jobboards/stepstone/anzeige1.html (Ordnername = Kennung in der Tabelle).",
                    "npm run test:jobboard prüft jede Datei automatisch: Titel erkannt, nicht gesperrt, genug Text.",
                    "Wird eine Anzeige schlecht erkannt: Datei an Claude schicken - die Erkennung wird darauf abgestimmt und die Datei bleibt als Test."
                ]
            },
            {
                id: "arbeitsagentur-api",
                state: aaChecked ? "done" : "open",
                title: "Schnittstelle der Arbeitsagentur mit echter Anzeige prüfen",
                text: aa.lastSuccessAt
                    ? `Zuletzt erfolgreich: ${aa.lastSuccessAt}. ${(aa.missing ?? []).length ? `Nicht gefunden wurden: ${aa.missing.join(", ")} - die Feldnamen der Antwort stehen unten; bitte an Claude geben.` : "Titel, Firma, Orte und Beschreibung kamen an."}`
                    : aa.lastErrorAt
                        ? `Noch kein erfolgreicher Abruf. Letzter Fehler (${aa.lastErrorAt}): ${aa.lastError}`
                        : "Noch nicht benutzt. Eine Anzeige von arbeitsagentur.de importieren (Webadresse …/jobsuche/jobdetail/… einfügen) - danach steht hier das Ergebnis.",
                fields: aa.fields ?? [],
                steps: []
            }
        ];
        return { boards, items };
    }
}
