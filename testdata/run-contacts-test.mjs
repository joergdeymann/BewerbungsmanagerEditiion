import fs from "fs";
import { Analyzer } from "../js/analysis/Analyzer.js";
import { ContactExtractor } from "../js/analysis/extractors/ContactExtractor.js";
import { AnalysisController } from "../js/controllers/edit/AnalysisController.js";
import { AppModel } from "../js/models/AppModel.js";
import { ContactModel } from "../js/models/ContactModel.js";

// Prüft Ansprechpartner ohne Anrede ("Ihr Ansprechpartner: Max Mustermann"): Es werden nur eindeutige Namen
// übernommen (keine falschen Daten), und vorhandene Ansprechpartner werden nur um fehlende Angaben ergänzt.
const quiet = fn => {
    const original = console.log;
    console.log = () => {};
    try { return fn(); } finally { console.log = original; }
};
const extract = text => new ContactExtractor(text.split("\n")).extractContacts();
const names = contacts => contacts.map(contact => `${contact.name.firstname} ${contact.name.lastname}`);
const one = text => extract(text)[0];

// ---------- Erkannt ----------
const colon = one("Ihr Ansprechpartner: Max Mustermann");
const noColon = one("Ihre Ansprechpartnerin Erika Beispiel");
const withIst = one("Ihre Ansprechpartnerin ist Erika Beispiel.");
const titled = one("Ansprechpartner: Dr. Erika Beispiel");
const contactPerson = one("Kontaktperson: Anne-Marie Müller-Lüdenscheidt, Personalleitung");
const verb = one("Ansprechpartner: Max Mustermann steht Ihnen gerne zur Verfügung.");
const nextLine = one("Kontakt:\nErika Beispiel\nVertrieb\nTelefon: +49 5461 123457\nE-Mail: erika.beispiel@firma.de");
const block = one("Ihr Ansprechpartner:\nMax Mustermann\nTelefon: +49 5461 123456\nE-Mail: max@firma.de");
const bare = one("Kontakt\nErika Beispiel\nVertrieb");
const withSalutation = extract("Ansprechpartner: Frau Erika Beispiel");
const sentenceEnd = one("Ihre Ansprechpartnerin ist Erika Beispiel. Bitte melden Sie sich bei ihr.");
const parenthesis = one("Ansprechpartner: Max Mustermann (Personalleitung)");

// ---------- Nicht erkannt ----------
const rejected = {
    department: "Ansprechpartner: Personalabteilung",
    team: "Ihr Kontakt: HR Team",
    company: "Kontakt: Max Mustermann GmbH",
    threeNames: "Ansprechpartner: Anna Maria Schmidt",
    companyName: "Kontakt: Inside M2M GmbH",
    address: "Kontakt: Musterstraße 5, 49565 Bramsche",
    verbPhrase: "Kontakt aufnehmen: Bitte senden Sie Ihre Unterlagen",
    glued: "Kontaktformular Erika Beispiel",
    label: "Kontakt\nTelefon: 0541 123",
    caps: "Ansprechpartner: MAX MUSTERMANN",
    oneName: "Ansprechpartner: Herr Mustermann",
    lowercase: "ansprechpartner: max mustermann",
    stopWord: "Ihr Ansprechpartner: Service Team",
    followedByRole: "Kontakt Erika Beispiel Vertrieb",
    followedByLegalForm: "Kontakt Erika Beispiel Inc",
    heading: "Kontakt\nInside M2M",
    phone: "Ansprechpartner: Tel. 0541 123456",
    empty: "Ansprechpartner:"
};
const rejectedResults = Object.fromEntries(Object.entries(rejected).map(([key, text]) => [key, extract(text)]));

// ---------- Mit Anrede zuerst, keine Doppelten ----------
const mixed = extract("Ansprechpartner: Max Mustermann\nFrau Erika Beispiel\nVertrieb\nKontakt: Max Mustermann");

// ---------- Beispieltexte unverändert ----------
const analyse = file => quiet(() => new Analyzer().analyze(fs.readFileSync(new URL(`../dok/${file}`, import.meta.url), "utf8")));
const ferchau = analyse("Beispiel_Ferchau.txt").contacts;
const inside = analyse("Beispiel_LinkedIn_InsideM2M.txt").contacts;
const ad = quiet(() => new Analyzer().analyze(`Frontend Developer (m/w/d)\nINSIDE M2M\nOsnabrück\n\nÜber das Unternehmen\nWir entwickeln Software für das Internet der Dinge.\n\nIhr Ansprechpartner:\nMax Mustermann\nTelefon: +49 5461 123456\nE-Mail: max.mustermann@inside-m2m.de\n`)).contacts;

// ---------- Ergänzen ohne Überschreiben ----------
const controller = new AnalysisController();
const contact = (first, last, extra = {}) => {
    const model = new ContactModel();
    model.name.firstname = first;
    model.name.lastname = last;
    Object.assign(model, extra);
    return model;
};
const app = new AppModel();
app.contacts.push(contact("Max", "Mustermann", { role: "Leiter Technik", img: "https://a.de/m.jpg" }), contact("Erika", "Beispiel"));
const idBefore = app.contacts[0].id;
controller.applyContacts(app, [
    { name: { salutation: "Herr", title: "Dr.", firstname: "Max", lastname: "Mustermann" }, role: "Vertrieb", email: "max@firma.de", phone: "+49 1" },
    { name: { salutation: "Frau", title: "", firstname: "Erika", lastname: "Beispiel" }, role: "Marketing", email: "erika@firma.de", phone: "" },
    { name: { salutation: "", title: "", firstname: "Hans", lastname: "Muster" }, role: "", email: "", phone: "" }
]);
const maxAfter = app.contacts[0];
const erikaAfter = app.contacts[1];
controller.applyContacts(app, [{ name: { salutation: "", title: "", firstname: "Max", lastname: "Mustermann" }, role: "Anderes", email: "anders@firma.de", phone: "999" }]);

const checks = [
    // Erkannt
    ["Ohne Anrede: \"Ihr Ansprechpartner: Max Mustermann\"", colon?.name.firstname === "Max" && colon.name.lastname === "Mustermann" && colon.name.salutation === ""],
    ["Ohne Anrede: Ansprechpartnerin ohne Doppelpunkt", noColon?.name.lastname === "Beispiel"],
    ["Ohne Anrede: \"Ansprechpartnerin ist Erika Beispiel.\" (Punkt am Ende)", withIst?.name.firstname === "Erika" && withIst.name.lastname === "Beispiel"],
    ["Ohne Anrede: Titel Dr wird getrennt erkannt (wie bei der Anrede ohne Punkt)", titled?.name.title === "Dr" && titled.name.firstname === "Erika"],
    ["Ohne Anrede: Bindestrich-Namen und Komma dahinter", contactPerson?.name.firstname === "Anne-Marie" && contactPerson.name.lastname === "Müller-Lüdenscheidt"],
    ["Ohne Anrede: kleingeschriebene Fortsetzung stört nicht", verb?.name.lastname === "Mustermann"],
    ["Ohne Anrede: Name in der Zeile nach \"Kontakt:\"", nextLine?.name.firstname === "Erika" && nextLine.role === "Vertrieb"],
    ["Ohne Anrede: Telefon und E-Mail aus dem Kontaktblock, keine Position aus der Beschriftung", block?.phone === "+49 5461 123456" && block.email === "max@firma.de" && block.role === ""],
    ["Ohne Anrede: Überschrift \"Kontakt\" allein, Name darunter, Position darunter", bare?.name.lastname === "Beispiel" && bare.role === "Vertrieb"],
    ["Ohne Anrede: Satzende oder Klammer hinter dem Namen", sentenceEnd?.name.lastname === "Beispiel" && parenthesis?.name.lastname === "Mustermann"],
    ["Mit Anrede bleibt die Anrede, kein zweiter Eintrag", withSalutation.length === 1 && withSalutation[0].name.salutation === "Frau"],

    // Nicht erkannt
    ...Object.entries(rejectedResults).map(([key, found]) => [`Nicht erkannt (${key}): ${JSON.stringify(rejected[key]).slice(0, 60)}`, found.length === 0]),

    // Reihenfolge und Doppelte
    ["Mit Anrede zuerst, dann ohne Anrede, jeder Name einmal", names(mixed).join() === "Erika Beispiel,Max Mustermann"],

    // Beispieltexte
    ["Beispiel Ferchau: weiter genau ein Ansprechpartner mit Anrede", ferchau.length === 1 && ferchau[0].name.salutation !== ""],
    ["Beispiel INSIDE M2M: weiter kein Ansprechpartner erfunden", inside.length === 0],
    ["Anzeige mit Ansprechpartner ohne Anrede: Name, Telefon, E-Mail", ad.length === 1 && ad[0].name.firstname === "Max" && ad[0].phone === "+49 5461 123456" && ad[0].email === "max.mustermann@inside-m2m.de"],

    // Ergänzen ohne Überschreiben
    ["Ergänzen: vorhandener Kontakt bleibt derselbe (keine Kopie)", app.contacts.length === 3 && maxAfter.id === idBefore],
    ["Ergänzen: gefüllte Felder bleiben (Position, Bild)", maxAfter.role === "Leiter Technik" && maxAfter.img === "https://a.de/m.jpg"],
    ["Ergänzen: leere Felder werden gefüllt (E-Mail, Telefon, Anrede, Titel)", maxAfter.email === "max@firma.de" && maxAfter.phone === "+49 1" && maxAfter.name.salutation === "Herr" && maxAfter.name.title === "Dr."],
    ["Ergänzen: zweiter Kontakt bekommt Position und E-Mail, leeres Telefon bleibt leer", erikaAfter.role === "Marketing" && erikaAfter.email === "erika@firma.de" && erikaAfter.phone === ""],
    ["Ergänzen: neuer Kontakt wird hinten angefügt", app.contacts[2].name.lastname === "Muster"],
    ["Ergänzen: weiterer Lauf überschreibt nichts", app.contacts[0].role === "Leiter Technik" && app.contacts[0].email === "max@firma.de" && app.contacts[0].phone === "+49 1" && app.contacts.length === 3]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}

console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
