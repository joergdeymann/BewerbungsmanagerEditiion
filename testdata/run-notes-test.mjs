import { ApplicationModel } from "../js/models/ApplicationModel.js";
import { AppModel } from "../js/models/AppModel.js";
import { NotesSectionController } from "../js/controllers/detail/NotesSectionController.js";
import { NotesSectionEvent } from "../js/events/detail/NotesSectionEvent.js";
import { ApplicationTemplate } from "../js/templates/detail/ApplicationTemplate.js";

// Prüft die Notizen der Bewerbung (ApplicationModel.notes): Model, Anzeige im Abschnitt Bewerbung und Speichern.
// Der Teil mit dem echten Textfeld braucht jsdom (npm install --no-save jsdom), sonst wird er übersprungen.
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---------- Model ----------
const model = new ApplicationModel();
const empty = model.data.notes;
model.notes = "Rückruf am Montag\nGehalt verhandeln";
const roundTrip = new ApplicationModel();
roundTrip.data = JSON.parse(JSON.stringify(model.data));
const legacy = new ApplicationModel();
legacy.data = { status: "beworben", appliedAt: "2026-10-01" };
const full = new AppModel();
full.application.notes = "Notiz";
const reloaded = new AppModel();
reloaded.data = JSON.parse(JSON.stringify(full.data));

// ---------- Anzeige ----------
const app = new AppModel();
app.application.notes = 'Zeile 1\nZeile 2 & "Test" </textarea><script>alert(1)</script>';
const html = new ApplicationTemplate().render(app);
const blank = new ApplicationTemplate().render(new AppModel());

// ---------- Speichern ----------
const saved = [];
const repository = { save: async application => { saved.push(application.application.notes); } };
const controller = new NotesSectionController(repository);
const target = new AppModel();
const first = await controller.save(target, "Erste Notiz");
const afterFirst = target.application.notes;
const same = await controller.save(target, "Erste Notiz");
const cleared = await controller.save(target, "");
const nullish = await controller.save(target, undefined);

// ---------- Textfeld binden ----------
const field = { value: "", oninput: null, onchange: null };
const root = { querySelector: selector => (selector === "#notes" ? field : null) };
const bound = new AppModel();
const savedBound = [];
const event = new NotesSectionEvent({ save: async application => { savedBound.push(application.application.notes); } }, 30);
event.bind(root, bound);
event.bind(root, bound);

field.value = "a";
field.oninput();
field.value = "ab";
field.oninput();
field.value = "abc";
field.oninput();
const immediately = savedBound.length;
await sleep(80);
const afterDelay = [...savedBound];

field.value = "abc!";
field.oninput();
field.onchange();
await sleep(80);
const afterChange = [...savedBound];

const noField = new NotesSectionEvent({ save: async () => {} }, 10);
let noFieldOk = true;
try { noField.bind({ querySelector: () => null }, bound); } catch { noFieldOk = false; }

// ---------- Echtes Textfeld (jsdom) ----------
let jsdomChecks = [];
try {
    const { JSDOM } = await import("jsdom");
    const withNewline = new AppModel();
    withNewline.application.notes = "\nBeginnt mit Leerzeile\n  und Einrückung";
    const page = new JSDOM(`<body>${new ApplicationTemplate().render(withNewline)}</body>`).window.document;
    const plain = new JSDOM(`<body>${new ApplicationTemplate().render(app)}</body>`).window.document;
    jsdomChecks = [
        ["Textfeld: Text mit führender Leerzeile und Einrückung bleibt erhalten", page.querySelector("#notes").value === withNewline.application.notes],
        ["Textfeld: Sonderzeichen und </textarea> brechen das Feld nicht auf", plain.querySelector("#notes").value === app.application.notes && !plain.querySelector("script")]
    ];
} catch { /* ohne jsdom übersprungen */ }

const checks = [
    ["Model: Notizen sind standardmäßig leer", empty === ""],
    ["Model: Notizen speichern und laden (Rundlauf, mehrere Zeilen)", roundTrip.notes === "Rückruf am Montag\nGehalt verhandeln"],
    ["Model: ältere Datensätze ohne Notizen laden, Notizen leer", legacy.notes === "" && legacy.status === "beworben"],
    ["Model: Notizen stecken in AppModel.data.application", full.data.application.notes === "Notiz" && reloaded.application.notes === "Notiz"],

    ["Anzeige: Notizen im Textfeld, Mehrzeiler", html.includes("Zeile 1\nZeile 2")],
    ["Anzeige: Sonderzeichen werden maskiert (kein eingeschleustes Markup)", !html.includes("<script>alert(1)</script>") && html.includes("&lt;/textarea&gt;&lt;script&gt;") && html.includes("&amp;")],
    ["Anzeige: ohne Notizen ein leeres Textfeld mit Platzhalter", /<textarea id="notes"[^>]*placeholder="Weitere Notizen \.\.\.">\s*<\/textarea>/.test(blank)],

    ["Speichern: Text kommt ins Model und die Bewerbung wird gespeichert", first === true && saved[0] === "Erste Notiz" && afterFirst === "Erste Notiz"],
    ["Speichern: unveränderter Text speichert nicht erneut", same === false && saved.length === 2],
    ["Speichern: Notizen leeren ist möglich", cleared === true && saved[1] === ""],
    ["Speichern: undefined wird zu leerem Text, ohne Änderung kein Speichern", nullish === false],

    ["Textfeld: Eingabe speichert nicht sofort", immediately === 0],
    ["Textfeld: nach der Wartezeit genau einmal mit dem letzten Text", afterDelay.length === 1 && afterDelay[0] === "abc"],
    ["Textfeld: Verlassen (change) speichert sofort, die Wartezeit speichert nicht noch einmal", afterChange.length === 2 && afterChange[1] === "abc!"],
    ["Textfeld: zweimal binden ergibt weiter nur einen Handler", typeof field.oninput === "function" && afterDelay.length === 1],
    ["Abschnitt ohne Notizfeld: kein Fehler", noFieldOk],
    ...jsdomChecks
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}

if (!jsdomChecks.length) console.log("HINWEIS: jsdom fehlt - Prüfungen zum echten Textfeld übersprungen.");
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
