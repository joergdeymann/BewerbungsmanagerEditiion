import { AppModel } from "../js/models/AppModel.js";
import { ApplicationHistoryModel } from "../js/models/ApplicationHistoryModel.js";
import { UploadFileModel } from "../js/models/UploadFileModel.js";
import { CommunicationTemplate } from "../js/templates/detail/CommunicationTemplate.js";
import { SourcesTemplate } from "../js/templates/detail/SourcesTemplate.js";
import { ApplicationTemplate } from "../js/templates/detail/ApplicationTemplate.js";
import { CommunicationSectionEvent } from "../js/events/detail/CommunicationSectionEvent.js";
import { DocumentsSectionController } from "../js/controllers/detail/DocumentsSectionController.js";
import { DocumentsSectionEvent } from "../js/events/detail/DocumentsSectionEvent.js";
import { NotesSectionEvent } from "../js/events/detail/NotesSectionEvent.js";
import { PageLeave } from "../js/core/PageLeave.js";

// Prüft Telefonate (Aktivieren, sofortige Anzeige, Anlegen beim Tippen, Speichern beim Verlassen, "Neues Telefonat"),
// Speichern beim Schließen des Tabs, die gekürzte Anzeige der Quellen-Adressen und das Umbenennen der Dokumente.
// Der Teil mit den Telefonaten braucht jsdom (npm install --no-save jsdom), sonst wird er übersprungen.
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function phoneEntry(content, date) {
    const entry = new ApplicationHistoryModel();
    entry.data = { channel: "phone", entry: { date, phoneTo: "", phoneFrom: "", content } };
    return entry;
}

// ---------- Quellen ----------
const sourcesApp = new AppModel();
sourcesApp.job.url = "https://www.stepstone.de/stellenangebote--Entwickler-12345-inline.html?rltr=2_2_25_seorl_m_0_0_0_0_1_0&cid=abc";
sourcesApp.company.website = "https://firma.de/";
const sourcesHtml = new SourcesTemplate().render(sourcesApp);

// ---------- Dokumente ----------
const file = new UploadFileModel();
file.data = { id: "f1", originalName: "C:\\Daten\\Lebenslauf_v2.pdf", link: "/documents/l.pdf" };
const legacyName = file.displayName;
const legacyDownload = file.downloadName;
const renamed = file.rename("Lebenslauf Entwickler");
const renamedDisplay = file.displayName;
const renamedDownload = file.downloadName;
const roundTrip = new UploadFileModel();
roundTrip.data = JSON.parse(JSON.stringify(file.data));
const sameAgain = file.rename("Lebenslauf Entwickler.pdf");
const reset = file.rename("");
const resetName = file.name;

const docApp = new AppModel();
const resume = new UploadFileModel();
resume.data = { id: "r1", originalName: "Lebenslauf.pdf", link: "/documents/r.pdf" };
docApp.id = "app-1";
docApp.application.resume.push(resume);
const docSaved = [];
const docController = new DocumentsSectionController({ save: async app => { docSaved.push(app.application.resume[0].name); } });
const docResult = await docController.renameFile(docApp, "resume", "r1", "CV 2026");
const docUnchanged = await docController.renameFile(docApp, "resume", "r1", "CV 2026");
const docHtml = new ApplicationTemplate().render(docApp);

// ---------- Telefonate (jsdom) ----------
let jsdomChecks = [];
try {
    const { JSDOM } = await import("jsdom");
    const dom = new JSDOM("<body><main id=\"root\"></main></body>", { url: "http://localhost/" });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.sessionStorage = dom.window.sessionStorage;

    const app = new AppModel();
    app.id = "app-tel";
    const older = phoneEntry("Erstes Gespräch", "2026-12-01T10:00:00.000Z");
    const newer = phoneEntry("Zweites Gespräch", "2026-12-05T10:00:00.000Z");
    app.application.history.push(older, newer);

    const saves = [];
    const repository = { save: async application => { saves.push(application.application.history.map(item => item.entry.content)); } };
    const root = document.querySelector("#root");
    const template = new CommunicationTemplate();
    const event = new CommunicationSectionEvent(repository);
    const render = () => {
        root.innerHTML = template.render(app);
        event.bind(root, app, render);
    };
    render();

    const textarea = root.querySelector("#communicationText");
    const item = id => root.querySelector(`[data-communication-id="${id}"]`);
    const type = value => { textarea.value = value; textarea.dispatchEvent(new window.Event("input")); };

    const buttonText = root.querySelector("#newCommunication")?.textContent.trim();
    const noSaveButton = !root.querySelector("#addCommunication");
    const noneActive = !root.querySelector(".communication-item--active") && textarea.value === "";

    // Aktivieren per Klick
    item(older.id).click();
    await sleep(0);
    const activated = item(older.id).classList.contains("communication-item--active")
        && item(older.id).getAttribute("aria-current") === "true"
        && !item(newer.id).classList.contains("communication-item--active")
        && textarea.value === "Erstes Gespräch";

    // Sofortige Anzeige unten
    textarea.focus();
    type("Erstes Gespräch geändert");
    const liveText = item(older.id).querySelector(".text-content").textContent;
    const notSavedYet = saves.length;

    // Speichern beim Verlassen
    textarea.blur();
    await sleep(0);
    const savedOnBlur = saves.length === 1 && saves[0].includes("Erstes Gespräch geändert");
    textarea.dispatchEvent(new window.FocusEvent("blur"));
    await sleep(0);
    const noDoubleSave = saves.length === 1;

    // Andere Auswahl speichert das vorherige
    textarea.focus();
    type("Erstes Gespräch noch einmal");
    item(newer.id).click();
    await sleep(0);
    const savedOnSelect = saves.length === 2 && saves[1].includes("Erstes Gespräch noch einmal")
        && textarea.value === "Zweites Gespräch"
        && item(newer.id).classList.contains("communication-item--active");

    // Aktivierung bleibt beim Neuzeichnen erhalten
    render();
    const keptAfterRender = root.querySelector(".communication-item--active")?.dataset.communicationId === newer.id
        && root.querySelector("#communicationText").value === "Zweites Gespräch";

    // Neues Telefonat: deselektiert
    root.querySelector("#newCommunication").click();
    await sleep(0);
    const ta = root.querySelector("#communicationText");
    const deselected = !root.querySelector(".communication-item--active") && ta.value === "";

    // Tippen ohne Auswahl legt ein Telefonat an und aktiviert es
    const countBefore = app.application.history.length;
    ta.focus();
    ta.value = "Rückruf von Frau Muster";
    ta.dispatchEvent(new window.Event("input"));
    const created = app.application.history.at(-1);
    const createdActive = app.application.history.length === countBefore + 1
        && created.channel === "phone"
        && root.querySelector(".communication-item--active")?.dataset.communicationId === created.id
        && root.querySelector(".communication-item--active .text-content").textContent === "Rückruf von Frau Muster"
        && document.activeElement === ta;
    ta.value = "Rückruf von Frau Muster, Termin Montag";
    ta.dispatchEvent(new window.Event("input"));
    const createdOnce = app.application.history.length === countBefore + 1
        && created.entry.content === "Rückruf von Frau Muster, Termin Montag";
    const savesBeforeBlur = saves.length;
    ta.blur();
    await sleep(0);
    const createdSaved = saves.length === savesBeforeBlur + 1 && saves.at(-1).includes("Rückruf von Frau Muster, Termin Montag");

    // Leeres Telefonat wird beim Verlassen entfernt
    root.querySelector("#newCommunication").click();
    await sleep(0);
    ta.focus();
    ta.value = "x";
    ta.dispatchEvent(new window.Event("input"));
    ta.value = "";
    ta.dispatchEvent(new window.Event("input"));
    ta.blur();
    await sleep(0);
    const emptyRemoved = app.application.history.length === countBefore + 1
        && !root.querySelector(".communication-item--active");

    // Nur Leerzeichen ohne Auswahl legt nichts an
    ta.value = "   ";
    ta.dispatchEvent(new window.Event("input"));
    const blankIgnored = app.application.history.length === countBefore + 1;

    // Tab schließen: ungespeicherte Eingabe wird gespeichert
    root.querySelector("#newCommunication").click();
    await sleep(0);
    ta.focus();
    ta.value = "Kurz vor dem Schließen";
    ta.dispatchEvent(new window.Event("input"));
    const savesBeforeClose = saves.length;
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new window.Event("visibilitychange"));
    await sleep(0);
    const savedOnHide = saves.length === savesBeforeClose + 1 && saves.at(-1).includes("Kurz vor dem Schließen");
    window.dispatchEvent(new window.Event("pagehide"));
    await sleep(0);
    const noDoubleOnPagehide = saves.length === savesBeforeClose + 1;

    // Notizen: Eingabe in der Wartezeit wird beim Schließen sofort gespeichert
    const notesApp = new AppModel();
    const notesSaved = [];
    const notesRoot = document.createElement("div");
    notesRoot.innerHTML = "<textarea id=\"notes\"></textarea>";
    new NotesSectionEvent({ save: async application => { notesSaved.push(application.application.notes); } }, 10000)
        .bind(notesRoot, notesApp);
    const notesField = notesRoot.querySelector("#notes");
    notesField.value = "Notiz vor dem Schließen";
    notesField.dispatchEvent(new window.Event("input"));
    window.dispatchEvent(new window.Event("pagehide"));
    await sleep(0);
    const notesOnClose = notesSaved.length === 1 && notesSaved[0] === "Notiz vor dem Schließen";
    window.dispatchEvent(new window.Event("pagehide"));
    await sleep(0);
    const notesNoDouble = notesSaved.length === 1;
    PageLeave.remove("notes");

    // Dokumente: Name nur über den Knopf ändern
    const docRoot = document.createElement("div");
    document.body.appendChild(docRoot);
    const docApp2 = new AppModel();
    docApp2.id = "app-doc";
    const cv = new UploadFileModel();
    cv.data = { id: "cv1", originalName: "Lebenslauf.pdf", link: "/documents/cv.pdf" };
    docApp2.application.resume.push(cv);
    const docSaves = [];
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ exists: true }) });
    docRoot.innerHTML = new ApplicationTemplate().render(docApp2);
    const docEvent = new DocumentsSectionEvent({ save: async app => { docSaves.push(app.application.resume[0].name); } });
    docEvent.bind(docRoot, docApp2, () => {});
    const nameText = () => docRoot.querySelector('[data-upload-name="cv1"]');
    const nameInput = () => docRoot.querySelector(".upload-name__input");
    const noInputAtStart = !nameInput() && nameText().textContent === "Lebenslauf";

    docRoot.querySelector('[data-rename-upload="cv1"]').click();
    const inputOpen = nameInput() && document.activeElement === nameInput() && nameText().hidden && nameInput().value === "Lebenslauf";
    nameInput().value = "CV Entwickler";
    nameInput().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter" }));
    await sleep(0);
    const enterSaved = !nameInput() && !nameText().hidden && nameText().textContent === "CV Entwickler"
        && docSaves.length === 1 && docRoot.querySelector("[data-download-upload]").dataset.downloadName === "CV Entwickler.pdf";

    docRoot.querySelector('[data-rename-upload="cv1"]').click();
    nameInput().value = "Verworfen";
    nameInput().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    await sleep(0);
    const escapeKept = !nameInput() && nameText().textContent === "CV Entwickler" && docSaves.length === 1;

    docRoot.querySelector('[data-rename-upload="cv1"]').click();
    docRoot.querySelector('[data-rename-upload="cv1"]').click();
    const onlyOneInput = docRoot.querySelectorAll(".upload-name__input").length === 1;
    nameInput().value = "CV per Blur";
    nameInput().blur();
    await sleep(0);
    const blurSaved = !nameInput() && nameText().textContent === "CV per Blur" && docSaves.length === 2;

    // Nach dem Upload öffnet sich das Namensfeld einmal
    docEvent.controller.upload = async () => ({ originalName: "Anschreiben_Firma.pdf", link: "/documents/a.pdf" });
    const rerender = () => {
        docRoot.innerHTML = new ApplicationTemplate().render(docApp2);
        docEvent.bind(docRoot, docApp2, rerender);
    };
    rerender();
    const uploadInput = docRoot.querySelector("#coverLetterUpload");
    Object.defineProperty(uploadInput, "files", { value: [{ name: "Anschreiben_Firma.pdf", size: 10 }], configurable: true });
    await uploadInput.onchange();
    const letter = docApp2.application.coverLetter;
    const openedAfterUpload = letter && nameInput() && document.activeElement === nameInput() && nameInput().value === "Anschreiben_Firma";
    nameInput().value = "Anschreiben Entwickler";
    nameInput().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter" }));
    await sleep(0);
    const uploadNamed = letter?.name === "Anschreiben Entwickler" && !nameInput()
        && docRoot.querySelector(`[data-upload-name="${letter.id}"]`).textContent === "Anschreiben Entwickler";

    jsdomChecks = [
        ["Telefonate: Knopf heißt \"Neues Telefonat\", kein Speichern-Knopf mehr", buttonText === "Neues Telefonat" && noSaveButton],
        ["Telefonate: anfangs nichts aktiviert, Textfeld leer", noneActive],
        ["Telefonate: Klick aktiviert, Kennzeichnung (Klasse, aria-current) und Text im Textfeld", activated],
        ["Telefonate: Eingabe erscheint sofort im aktivierten Telefonat der Liste", liveText === "Erstes Gespräch geändert"],
        ["Telefonate: Eingabe allein speichert nicht", notSavedYet === 0],
        ["Telefonate: Verlassen des Feldes speichert", savedOnBlur],
        ["Telefonate: ohne Änderung kein erneutes Speichern", noDoubleSave],
        ["Telefonate: Auswahl eines anderen Telefonats speichert das vorherige und aktiviert das neue", savedOnSelect],
        ["Telefonate: Aktivierung bleibt beim Neuzeichnen des Abschnitts erhalten", keptAfterRender],
        ["Telefonate: \"Neues Telefonat\" hebt die Auswahl auf und leert das Textfeld", deselected],
        ["Telefonate: Tippen ohne Auswahl legt ein Telefonat an, aktiviert es, Fokus bleibt im Textfeld", createdActive],
        ["Telefonate: weiteres Tippen ändert dasselbe Telefonat (kein zweites)", createdOnce],
        ["Telefonate: neues Telefonat wird beim Verlassen gespeichert", createdSaved],
        ["Telefonate: leer gemachtes Telefonat wird beim Verlassen entfernt", emptyRemoved],
        ["Telefonate: nur Leerzeichen ohne Auswahl legen nichts an", blankIgnored],
        ["Tab schließen/wechseln: ungespeichertes Telefonat wird gespeichert", savedOnHide],
        ["Tab schließen: pagehide danach speichert nicht doppelt", noDoubleOnPagehide],
        ["Tab schließen: Notizen in der Wartezeit werden sofort gespeichert, nur einmal", notesOnClose && notesNoDouble],
        ["Dokumente: anfangs kein Eingabefeld, Name als Text", noInputAtStart],
        ["Dokumente: Knopf öffnet Eingabefeld mit Fokus und Namen", inputOpen],
        ["Dokumente: Enter speichert, Text und Download-Name aktualisiert", enterSaved],
        ["Dokumente: Escape verwirft, nichts gespeichert", escapeKept],
        ["Dokumente: doppelter Klick öffnet nur ein Eingabefeld", onlyOneInput],
        ["Dokumente: Verlassen des Feldes speichert", blurSaved],
        ["Dokumente: nach dem Upload öffnet sich das Namensfeld einmal mit Fokus", openedAfterUpload],
        ["Dokumente: Name beim Upload vergeben, danach wieder Text", uploadNamed]
    ];
} catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
}

const checks = [
    ["Quellen: Anzeige der Stellenanzeige ohne den Teil ab \"?\"", sourcesHtml.includes(">\n                https://www.stepstone.de/stellenangebote--Entwickler-12345-inline.html\n")],
    ["Quellen: Link ruft die vollständige Adresse auf", sourcesHtml.includes('href="https://www.stepstone.de/stellenangebote--Entwickler-12345-inline.html?rltr=2_2_25_seorl_m_0_0_0_0_1_0&amp;cid=abc"')],
    ["Quellen: Adresse ohne \"?\" bleibt unverändert", sourcesHtml.includes(">\n                https://firma.de/\n")],
    ["Quellen: Abschnitt hat die Klasse für Umbruch langer Adressen", sourcesHtml.includes("sources-body")],

    ["Dokumente: ohne eigenen Namen Originalname ohne Endung, Download mit Originalnamen", legacyName === "Lebenslauf_v2" && legacyDownload === "Lebenslauf_v2.pdf"],
    ["Dokumente: Umbenennen ändert Anzeige, Download behält die Endung", renamed && renamedDisplay === "Lebenslauf Entwickler" && renamedDownload === "Lebenslauf Entwickler.pdf"],
    ["Dokumente: Name wird gespeichert und geladen (Rundlauf)", roundTrip.name === "Lebenslauf Entwickler" && roundTrip.originalName === file.originalName],
    ["Dokumente: mitgetippte Endung zählt nicht als Änderung", sameAgain === false],
    ["Dokumente: leerer Name setzt auf den Originalnamen zurück", reset === true && resetName === "" && file.displayName === "Lebenslauf_v2"],
    ["Dokumente: Controller speichert nur bei Änderung", docResult?.name === "CV 2026" && docUnchanged === null && docSaved.length === 1],
    ["Dokumente: Name als Text (kein Eingabefeld), Knopf zum Ändern, Download-Name mit Endung", />CV 2026<\/span>/.test(docHtml) && !docHtml.includes("<input\n                    type=\"text\"") && docHtml.includes('data-rename-upload="r1"') && docHtml.includes('data-download-name="CV 2026.pdf"')],
    ...jsdomChecks
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}

if (!jsdomChecks.length) console.log("HINWEIS: jsdom fehlt - Prüfungen zu den Telefonaten übersprungen.");
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
