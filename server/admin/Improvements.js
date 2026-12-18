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
    constructor({ rootDir, jobBoardStatus = async () => ({}), samples = null }) {
        this.samplesDir = path.join(path.resolve(rootDir), "testdata", "jobboards");
        this.jobBoardStatus = jobBoardStatus;
        // Beim eigenen Import gesammelte Seiten (server/admin/SampleStore.js)
        this.collected = samples;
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
            const collected = this.collected ? await this.collected.count(board.id) : 0;
            const tests = await this.samples(board.id);
            boards.push({ id: board.id, name: board.name, kind: board.kind, access: Improvements.ACCESS[String(board.serverFetch)], samples: tests + collected, tests, collected });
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
                    "Automatisch: Jede Anzeige einer Jobbörse, die du selbst importierst (Lesezeichen oder Webadresse), wird bereinigt als Beispielseite gespeichert - nur deine eigenen Importe, solange du im Adminbereich angemeldet bist und das Sammeln an ist (unten).",
                    "Ist das private Testdaten-Repository eingerichtet (TESTDATA_GITHUB_TOKEN), landet jede neue Seite automatisch dort - Claude liest sie von da und stimmt die Erkennung darauf ab (Einrichtung und Lesezugriff für Claude: Einrichtung → Testdaten-Repository).",
                    "Darunter siehst du je Seite, was die App erkannt hat (Titel, Firma, Ort). Fehlt etwas, ist die Seite ein guter Testfall.",
                    "\"Alle als ZIP herunterladen\" und in den Ordner testdata/ des Projekts entpacken (ergibt testdata/jobboards/<portal>/...) - npm run test:jobboard prüft dann jede Seite: Titel erkannt, nicht gesperrt, genug Text.",
                    "Oder die ZIP an Claude schicken - die Erkennung wird darauf abgestimmt und die Seiten bleiben als Tests.",
                    "Von Hand geht es auch: Anzeige im Browser speichern (\"Webseite, nur HTML\") und unter testdata/jobboards/<portal>/ ablegen."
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
