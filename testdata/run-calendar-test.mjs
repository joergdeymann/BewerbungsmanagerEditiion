// testdata/run-calendar-test.mjs
// Prüft die Datenlogik des Kalenders: Aktionen je Tag (Status, Kontakte, Bewerbungsdatum), Farben (Status am Tag),
// Wochen eines Monats (Montag zuerst) und Kalenderwochen.
// Aufruf: node testdata/run-calendar-test.mjs
import { CalendarData } from "../js/ui/calendar/CalendarData.js";

let passed = 0;
let failed = 0;
const check = (name, ok) => { if (ok) passed++; else { failed++; console.log(`FEHLER: ${name}`); } };

const records = [
    {
        id: 1, company: { name: "Muster GmbH" }, job: { title: "Entwickler" },
        application: {
            status: "RUECKRUF", appliedAt: "2026-11-04",
            statusHistory: [
                { date: "2026-11-04T09:00:00", status: "BEWORBEN" },
                { date: "2026-11-09T10:00:00", status: "EINGANG" },
                { date: "2026-12-02T11:00:00", status: "RUECKRUF", reason: "Termin" }
            ],
            history: [
                { channel: "phone", entry: { date: "2026-12-02T08:00:00", subject: "Anruf" } },
                { channel: "email", entry: { date: "05.11.2026", subject: "Nachfrage" } }
            ]
        }
    },
    { id: 2, company: { name: "" }, job: {}, application: { status: "BEWORBEN", appliedAt: "2026-11-24", statusHistory: [], history: [] } },
    { id: 3, company: { name: "Leer AG" }, application: {} }
];
const days = CalendarData.collect(records);

check("Bewerbungsdatum ohne eigenen Statuseintrag zählt als 'Beworben'", days.get("2026-11-24")?.[0]?.status === "BEWORBEN" && days.get("2026-11-24")[0].company === "Unbenannte Firma");
check("Bewerbungsdatum nicht doppelt, wenn es schon einen Statuseintrag 'Beworben' gibt", days.get("2026-11-04").length === 1);
check("Deutsches Datum im Kontakt wird erkannt, Farbe = Status an dem Tag (Beworben)", days.get("2026-11-05")?.[0]?.status === "BEWORBEN" && days.get("2026-11-05")[0].label === "E-Mail");
check("Mehrere Aktionen an einem Tag, nach Uhrzeit sortiert (Anruf vor Statuswechsel)", days.get("2026-12-02").length === 2 && days.get("2026-12-02")[0].label === "Telefonat" && days.get("2026-12-02")[1].status === "RUECKRUF");
check("Kontakt am Tag des Statuswechsels hat schon den neuen Status", days.get("2026-12-02")[0].status === "RUECKRUF");
check("Grund des Statuswechsels steht in den Einzelheiten", days.get("2026-12-02")[1].detail === "Termin");
check("Bewerbung ohne Daten erzeugt keine Einträge", ![...days.values()].flat().some(event => event.appId === 3));
check("Tagesschlüssel aus ISO, Datum und deutschem Datum", CalendarData.dayKey("2026-03-01") === "2026-03-01" && CalendarData.dayKey("1.3.2026") === "2026-03-01" && CalendarData.dayKey("kein Datum") === "");

const december = CalendarData.weeks(2026, 11);
check("Dezember 2026: 1. ist Dienstag (Montag leer), 5 Wochen à 7 Tage", december[0][0] === null && december[0][1].getDate() === 1 && december.length === 5 && december.every(week => week.length === 7));
check("Kalenderwochen nach ISO (1.1.2027 = KW 53, 4.1.2027 = KW 1)", CalendarData.isoWeek(new Date(2027, 0, 1)) === 53 && CalendarData.isoWeek(new Date(2027, 0, 4)) === 1);

console.log(`Kalender: ${passed} bestanden, ${failed} fehlgeschlagen`);
process.exit(failed ? 1 : 0);
