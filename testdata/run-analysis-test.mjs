import fs from "fs";
import { Analyzer } from "../js/analysis/Analyzer.js";
import { ParseText } from "../js/analysis/parser/ParseText.js";
import { FormatUtils } from "../js/utils/FormatUtils.js";
import { CompanyTemplate } from "../js/templates/detail/CompanyTemplate.js";
import { ContactTemplate } from "../js/templates/detail/ContactTemplate.js";
import { ContactEditTab } from "../js/views/edit/ContactEditTab.js";
import { CompanyEditTab } from "../js/views/edit/CompanyEditTab.js";
import { JobEditTab } from "../js/views/edit/JobEditTab.js";
import { JobTemplate } from "../js/templates/detail/JobTemplate.js";
import { BenefitsTemplate } from "../js/templates/detail/BenefitsTemplate.js";
import { BenefitConstants } from "../js/constants/BenefitConstants.js";
import { AnalysisController } from "../js/controllers/edit/AnalysisController.js";
import { ContactPromptTemplate } from "../js/templates/windows/ContactPromptTemplate.js";
import { UiContact } from "../js/ui/detail/UiContact.js";
import { AppModel } from "../js/models/AppModel.js";
import { SkillAliasConstants } from "../js/constants/SkillAliasConstants.js";
import { ProfessionConstants } from "../js/constants/ProfessionConstants.js";
import { CompanyExtractor } from "../js/analysis/extractors/CompanyExtractor.js";
import { BranchExtractor } from "../js/analysis/extractors/BranchExtractor.js";
import { TextMerge } from "../js/utils/TextMerge.js";
import { ImportConstants } from "../js/constants/ImportConstants.js";
import { ImportSource } from "../js/utils/ImportSource.js";
import { LocationExtractor } from "../js/analysis/extractors/LocationExtractor.js";

// Verifiziert die Sprint-Punkte aus AI/workflow/WORKFLOW.md am Ferchau-Beispieltext.
const samplePath = new URL("../dok/Beispiel_Ferchau.txt", import.meta.url);
const text = fs.readFileSync(samplePath, "utf8");

const result = new Analyzer().analyze(text);
const company = result.company;

console.log("=== Firmendaten (Ferchau-Beispiel) ===");
console.log(JSON.stringify(company, null, 2));
console.log("");

const sections = new ParseText(text).parse().sections;
const benefitsLines = sections.benefits?.lines ?? [];
const companyInfoLines = sections.companyInformation?.lines ?? [];

const checks = [
    ["Land ist ausgeschrieben (Deutschland)", company.location?.country === "Deutschland"],
    ["Webseite ist eine URL (kein [object Object])", /^https?:\/\//.test(company.website ?? "")],
    ["Branche gefüllt", !!company.industry],
    ["Mitarbeiter/Groesse gefüllt", !!company.size],
    ["Gegruendet gefüllt", !!company.founded],
    ["Verifiziert gesetzt (ISO-Datum)", /^\d{4}-\d{2}-\d{2}$/.test(company.verifiedAt ?? "")],
    ["Spezialgebiete als Liste", Array.isArray(company.specialties) && company.specialties.length > 0],
    ["Firmenbeschreibung gefüllt", !!company.description],
    ["Rechtsform = GMBH", company.legalForm === "GMBH"],
    ["Datum '15. Juni 2023' -> 15.06.2023", FormatUtils.toGermanDate("15. Juni 2023") === "15.06.2023"],
    ["Beschreibung ohne Stellenbezeichnung '(m/w/d)'", !/\(m\/w\/d\)/.test(company.description ?? "")],
    ["'Im Fokus' als Benefits eingeordnet", benefitsLines.some(line => line.includes("Berufliche Weiterbildung"))],
    ["Weiterbildungs-Prosa nicht mehr in companyInformation", !companyInfoLines.some(line => line.includes("Berufliche Weiterbildung"))]
];

let failed = 0;
for (const [label, ok] of checks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Render-Smoke-Test: Analyseergebnis in ein Model überführen und die Detailansicht rendern.
const app = new AppModel();
app.company.name = company.name;
app.company.legalForm = company.legalForm;
app.company.industry = company.industry;
app.company.size = company.size;
app.company.founded = company.founded;
app.company.website = company.website;
app.company.verifiedAt = company.verifiedAt;
app.company.description = company.description;
app.company.specialties = company.specialties;
app.company.address.data = {
    street: company.street?.name,
    houseNumber: company.street?.houseNumber,
    zip: company.location?.zip,
    city: company.location?.city,
    country: company.location?.country
};

const html = new CompanyTemplate().render(app);
const renderChecks = [
    ["Detail zeigt Rechtsform mit 'GmbH'", html.includes("Rechtsform") && html.includes("GmbH")],
    ["Detail zeigt Verifiziert als 15.06.2023", html.includes("15.06.2023")],
    ["Detail zeigt Land Deutschland", html.includes("Deutschland")],
    ["Detail zeigt Branche", html.includes("Ingenieurdienstleistungen")]
];

for (const [label, ok] of renderChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Kontakt-Test: Analyseergebnis in das Model und in den Editor-Kontakt-Reiter übernehmen.
const container = { innerHTML: "" };
const fakeRoot = {
    querySelector: selector => selector === "#contactSection" ? container : null,
    querySelectorAll: () => []
};

const analysisController = new AnalysisController();

const editTab = new ContactEditTab(fakeRoot, { save: async () => {} });
editTab.init(app);
analysisController.apply(app, result);
analysisController.apply(app, result); // erneuter Lauf darf nicht duplizieren

const contactHtml = new ContactTemplate().render(app);
const emptyApp = new AppModel();
emptyApp.company.name = "Muster GmbH";

const contactChecks = [
    ["Kontakt extrahiert (Anzahl)", result.contacts?.length === 1],
    ["Kontakt-Salutation 'Herr'", result.contacts?.[0]?.name?.salutation === "Herr"],
    ["Kontaktname 'Luca Derjung'", result.contacts?.[0]?.name?.firstname === "Luca" && result.contacts?.[0]?.name?.lastname === "Derjung"],
    ["Kontakt-Rolle 'Talent Acquisition Specialist'", result.contacts?.[0]?.role === "Talent Acquisition Specialist"],
    ["Editor-Transfer: Kontakt im Model", app.contacts.length === 1],
    ["Editor-Transfer: kein Duplikat bei erneutem Lauf", app.contacts.length === 1],
    ["Kontaktliste zeigt den Ansprechpartner", contactHtml.includes("Luca Derjung") && contactHtml.includes("contact-row")],
    ["UiContact nutzt Firmendaten ohne Ansprechpartner", new UiContact(emptyApp).name === "Muster GmbH"]
];

for (const [label, ok] of contactChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Kontakt-Vollständigkeit: Titel, Position, E-Mail und Telefon aus dem Kontaktblock.
const contactText = [
    "Herr Prof. Dr. Hans-Jorg Beispiel",
    "Geschaeftsfuehrer",
    "Frau Dr. Anna Mustermann",
    "Leiterin Recruiting",
    "Telefon: +49 89 1234567",
    "E-Mail: anna.mustermann@beispiel.de"
].join("\n");
const contactResult = new Analyzer().analyze(contactText);
const [firstContact, secondContact] = contactResult.contacts;

const contactDataChecks = [
    ["Zweiter Ansprechpartner erkannt", firstContact?.name?.lastname === "Beispiel"],
    ["Titel erkannt", secondContact?.name?.title === "Dr"],
    ["Titel, Vor- und Nachname getrennt", secondContact?.name?.firstname === "Anna" && secondContact?.name?.lastname === "Mustermann"],
    ["Position aus der Folgezeile", secondContact?.role === "Leiterin Recruiting"],
    ["E-Mail aus dem Kontaktblock", secondContact?.email === "anna.mustermann@beispiel.de"],
    ["Telefon aus dem Kontaktblock", secondContact?.phone === "+49 89 1234567"],
    ["Kontakt ohne eigene Nummer erbt den Wert aus dem Anzeigentext",
        firstContact?.phone === "+49 89 1234567" || firstContact?.email === "anna.mustermann@beispiel.de"],
];

for (const [label, ok] of contactDataChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Ersatzkontakt aus den Firmendaten, wenn die Analyse keinen Ansprechpartner liefert.
const fallbackApp = new AppModel();
fallbackApp.company.name = "Muster GmbH";
fallbackApp.company.email = "kontakt@muster.de";
fallbackApp.company.phone = "089 9876543";
fallbackApp.job.title = "Softwareentwickler";

analysisController.apply(fallbackApp, { contacts: [] });

const fallbackContact = fallbackApp.contacts[0];

const fallbackChecks = [
    ["Ersatzkontakt wird im Model gespeichert", fallbackApp.contacts.length === 1],
    ["Ersatzkontakt: Firmenname als Name", fallbackContact?.name?.lastname === "Muster GmbH"],
    ["Ersatzkontakt: Firmen-E-Mail übernommen", fallbackContact?.email === "kontakt@muster.de"],
    ["Ersatzkontakt: Firmen-Telefon übernommen", fallbackContact?.phone === "089 9876543"],
    ["Ersatzkontakt: keine Position (die Stellenbezeichnung gehört nicht dorthin)", fallbackContact?.role === ""],
    ["Erneuter Lauf dupliziert den Ersatzkontakt nicht", (() => {
        analysisController.apply(fallbackApp, { contacts: [] });
        return fallbackApp.contacts.length === 1;
    })()]
];

for (const [label, ok] of fallbackChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Firmendaten aus der Analyse landen sofort im Model und im Kontakt-Reiter.
const fields = {};
const imageContainer = {
    innerHTML: "",
    querySelectorAll: () => [],
    querySelector: () => ({ onclick: null })
};
const companyRoot = {
    querySelector: selector => {
        if (selector === "#companyImages") return imageContainer;
        if (!fields[selector]) fields[selector] = { value: "" };
        return fields[selector];
    },
    querySelectorAll: () => []
};

const companyApp = new AppModel();
const companyTab = new CompanyEditTab(companyRoot);
companyTab.init(companyApp);

analysisController.apply(companyApp, {
    company: {
        name: "Analyse GmbH",
        email: "kontakt@analyse.de",
        phone: "089 1112223",
        website: "https://analyse.de",
        legalForm: "GMBH",
        specialties: ["IT"]
    }
});

// Reiter lesen nur noch aus dem Model: init() statt applyAnalysis().
companyTab.init(companyApp);

const contactSection = { innerHTML: "" };
const contactRoot = {
    querySelector: selector => selector === "#contactSection" ? contactSection : null,
    querySelectorAll: () => []
};

const companyContactTab = new ContactEditTab(contactRoot, { save: async () => {} });
companyContactTab.init(companyApp);

const companyContactHtml = new ContactTemplate().render(companyApp);

const modelSyncChecks = [
    ["Analyse-Firmenname im Model", companyApp.company.name === "Analyse GmbH"],
    ["Analyse-Firmen-E-Mail im Model", companyApp.company.email === "kontakt@analyse.de"],
    ["Analyse-Firmen-Telefon im Model", companyApp.company.phone === "089 1112223"],
    ["E-Mail steht im Firmen-Reiter-Feld", fields["#companyEmail"]?.value === "kontakt@analyse.de"],
    ["Ersatzkontakt aus Firmendaten erzeugt", companyApp.contacts.length === 1],
    ["Kontakt-Reiter zeigt die Firmen-E-Mail", companyContactHtml.includes("kontakt@analyse.de")],
    ["Kontakt-Reiter zeigt das Firmen-Telefon", companyContactHtml.includes("089 1112223")],
    ["Kontakt-Reiter zeigt den Firmennamen", companyContactHtml.includes("Analyse GmbH")]
];

for (const [label, ok] of modelSyncChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Kontakt-Popup: alle Model-Werte werden in das Fenster übernommen.
const promptModel = fallbackApp.contacts[0];
promptModel.name.title = "Dr";
promptModel.role = "Leiter Recruiting";
promptModel.email = "anna.mustermann@beispiel.de";
promptModel.phone = "+49 89 1234567";
promptModel.img = "https://beispiel.de/anna.png";

const promptHtml = new ContactPromptTemplate().create(promptModel, "Ansprechpartner ändern");

const promptChecks = [
    ["Popup zeigt Nachname aus dem Model", promptHtml.includes('id="contact-lastname" value="Muster GmbH"')],
    ["Popup zeigt Titel aus dem Model", promptHtml.includes('id="contact-title" value="Dr"')],
    ["Popup zeigt Position aus dem Model", promptHtml.includes('id="contact-role" value="Leiter Recruiting"')],
    ["Popup zeigt E-Mail aus dem Model", promptHtml.includes('id="contact-email" type="email" value="anna.mustermann@beispiel.de"')],
    ["Popup zeigt Telefon aus dem Model", promptHtml.includes('id="contact-phone" value="+49 89 1234567"')],
    ["Popup zeigt Bild aus dem Model", promptHtml.includes('id="contact-img" type="url" value="https://beispiel.de/anna.png"')]
];

for (const [label, ok] of promptChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

const primaryApp = new AppModel();
primaryApp.company.name = "Primär GmbH";
primaryApp.company.email = "office@primaer.de";
primaryApp.company.phone = "030 5551212";
analysisController.apply(primaryApp, { company: {}, contacts: [] });

const primaryContact = primaryApp.primaryContact;

const primaryChecks = [
    ["Ersatzkontakt liegt in der Kontaktliste", primaryApp.contacts.length === 1],
    ["Ersatzkontakt hat eine eigene ID", !!primaryContact?.id],
    ["job.contactId zeigt auf den Ersatzkontakt", primaryApp.job.contactId === primaryContact?.id],
    ["AppModel.primaryContact liefert den Ersatzkontakt", primaryContact?.name?.lastname === "Primär GmbH"],
    ["UiContact nutzt denselben Primärkontakt", new UiContact(primaryApp).email === "office@primaer.de"],
    ["Kontaktliste markiert den Primärkontakt als aktiv",
        new ContactTemplate().render(primaryApp).includes("contact-row active")],
    ["Anzeige und Popup nutzen dieselbe ID",
        new ContactTemplate().render(primaryApp)
            .includes(`data-edit-contact="${primaryContact?.id}"`) &&
        new ContactPromptTemplate().create(new UiContact(primaryApp).contact)
            .includes('id="contact-email" type="email" value="office@primaer.de"')]
];

for (const [label, ok] of primaryChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Ersatzkontakt wird bei späteren Firmenaenderungen aktualisiert.
const refreshApp = new AppModel();
refreshApp.company.name = "Refresh GmbH";
analysisController.apply(refreshApp, { company: {}, contacts: [] });
refreshApp.company.email = "neu@refresh.de";
refreshApp.company.phone = "030 9998887";
analysisController.ensureCompanyContact(refreshApp);

const refreshContact = refreshApp.primaryContact;
const refreshHtml = new ContactPromptTemplate().create(refreshContact, "Ansprechpartner ändern");

const refreshChecks = [
    ["E-Mail des Ersatzkontakts wird aktualisiert", refreshContact?.email === "neu@refresh.de"],
    ["Telefon des Ersatzkontakts wird aktualisiert", refreshContact?.phone === "030 9998887"],
    ["Kein zweiter Kontakt entstanden", refreshApp.contacts.length === 1],
    ["Popup zeigt die aktualisierte E-Mail", refreshHtml.includes('value="neu@refresh.de"')],
    ["Popup zeigt das aktualisierte Telefon", refreshHtml.includes('value="030 9998887"')]
];

for (const [label, ok] of refreshChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Kontaktblock ueber Adress- und Firmenzeilen hinweg (Leerzeilen, Stop-Marker).
const blockText = [
    "Ihr Ansprechpartner",
    "Herr Dr. Max Mustermann",
    "Leiter Personal recruiting",
    "Muster GmbH",
    "Sophie-Scholl-Straße 6",
    "10469 Berlin",
    "",
    "Durchwahl: 030 1234567",
    "E-Mail: max.mustermann@muster.de",
    "",
    "Über uns",
    "Wir sind seit 1998 am Markt und wachsen stark.",
    "Zentrale: 030 9999999",
    "kontakt@muster.de"
].join("\n");

const blockContacts = new Analyzer().analyze(blockText).contacts;
const blockContact = blockContacts[0];

const blockChecks = [
    ["Ansprechpartner trotz Adressblock erkannt", blockContact?.name?.lastname === "Mustermann"],
    ["Position vor der Adresse erkannt", blockContact?.role === "Leiter Personal recruiting"],
    ["Telefon nach Adressblock und Leerzeile erkannt", blockContact?.phone === "030 1234567"],
    ["E-Mail nach Adressblock und Leerzeile erkannt", blockContact?.email === "max.mustermann@muster.de"],
    ["Stop-Marker 'Über uns' begrenzt den Kontaktblock",
        blockContact?.phone === "030 1234567" && blockContact?.email === "max.mustermann@muster.de"]
];

for (const [label, ok] of blockChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Kontakt ohne eigene Nummer: Fallback auf Zentrale bzw. Firmenadresse.
const fallbackText = [
    "Ihr Ansprechpartner",
    "Herr Dr. Max Mustermann",
    "Leiter Personal recruiting",
    "",
    "Über uns",
    "Zentrale: 030 9999999",
    "kontakt@muster.de"
].join("\n");

const fallbackExtracted = new Analyzer().analyze(fallbackText).contacts[0];

const fallbackValueChecks = [
    ["Telefon aus der Zentrale übernommen", fallbackExtracted?.phone === "030 9999999"],
    ["E-Mail der Firma übernommen", fallbackExtracted?.email === "kontakt@muster.de"],
    ["Eigene Kontaktnummer hat Vorrang", blockContact?.phone === "030 1234567"]
];

for (const [label, ok] of fallbackValueChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

const imageApp = new AppModel();
imageApp.company.name = "Bild GmbH";
analysisController.apply(imageApp, { company: {}, contacts: [] });
imageApp.primaryContact.img = "https://bild.de/portrait.png";

const noImageApp = new AppModel();
noImageApp.company.name = "Ohne Bild GmbH";
analysisController.apply(noImageApp, { company: {}, contacts: [] });

const imageChecks = [
    ["Bild aus dem Model wird angezeigt",
        new ContactTemplate().render(imageApp)
            .includes('src="https://bild.de/portrait.png"')],
    ["Bild erbt die Icon-Klasse",
        new ContactTemplate().render(imageApp).includes('class="section-icon section-icon--image"')],
    ["Bild bekommt den Namen als Alternativtext",
        new ContactTemplate().render(imageApp).includes('alt="Bild GmbH"')],
    ["Ohne Bild bleibt das Emoji",
        new ContactTemplate().render(noImageApp).includes('<span class="section-icon">👤</span>')],
    ["Ohne Bild wird kein img gerendert",
        !new ContactTemplate().render(noImageApp).includes("<img")]
];

for (const [label, ok] of imageChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// TAB Stelle: Parser -> Model -> Eingabefelder (Sprint aus AI/workflow/WORKFLOW.md).
const jobApp = new AppModel();
analysisController.apply(jobApp, result);

const jobFields = {};
const jobCheckboxes = [];
const jobRoot = {
    querySelector: selector => {
        if (!jobFields[selector]) jobFields[selector] = { value: "" };
        return jobFields[selector];
    },
    querySelectorAll: selector => selector === ".work-model-option" ? jobCheckboxes : []
};

new JobEditTab(jobRoot).init(jobApp);

const jobChecks = [
    ["Jobtitel im Model", jobApp.job.title === "Full-Stack-Entwickler (m/w/d)"],
    ["Jobtitel im Eingabefeld", jobFields["#jobTitle"].value === "Full-Stack-Entwickler (m/w/d)"],
    ["Kennziffer im Model", jobApp.job.referenceNumber === "LI50-20192-K"],
    ["Kennziffer im Eingabefeld", jobFields["#referenceNumber"].value === "LI50-20192-K"],
    ["Beschäftigungsart im Model", jobApp.job.workModel.type.includes("Vollzeit")],
    ["Arbeitsmodell im Model", jobApp.job.workModel.workDays[0]?.type === "Hybrid"],
    ["Arbeitsmodell nicht doppelt als Badge", !(jobApp.job.tags ?? []).includes("Hybrid")],
    ["Gehaltsspanne von im Model", jobApp.job.wage.yearly?.min === 50000],
    ["Gehaltsspanne bis im Model", jobApp.job.wage.yearly?.max === 65000],
    ["Gehalt von im Eingabefeld", String(jobFields["#salaryFrom"].value) === "50000"],
    ["Gehalt bis im Eingabefeld", String(jobFields["#salaryTo"].value) === "65000"],
    ["Währung im Model", jobApp.job.wage.currency === "EUR"],
    ["Währung im Eingabefeld", jobFields["#salaryCurrency"].value === "EUR"],
    ["Gehaltsart ist Brutto, wenn nichts genannt ist", jobApp.job.wage.gross === true],
    ["Gehaltsart brutto im Eingabefeld", jobFields["#salaryGross"].value === "brutto"],
    ["Urlaubsgeld aus 'halbem Gehalt' berechnet (50000/12*0,5)", jobApp.job.wage.holiday === 2083],
    ["Urlaubsgeld im Eingabefeld", String(jobFields["#vacationPay"].value) === "2083"],
    ["Urlaubs-Originaltext im Model",
        jobApp.job.wage.holidayText === "Die nächste Reise kann kommen - mit einem halben Gehalt Urlaubsgeld im Gepäck"],
    ["Urlaubs-Originaltext im Eingabefeld",
        jobFields["#holidayText"].value === "Die nächste Reise kann kommen - mit einem halben Gehalt Urlaubsgeld im Gepäck"],
    ["Urlaubs-Anteil als Faktor gespeichert", jobApp.job.wage.holidayFraction === 0.5],
    ["Hinweistext nennt den Mindestwert", jobApp.job.wage.holidayNote.includes("Minimum auf Basis des Mindestwerts der Gehaltsspanne")],
    ["Detailanzeige zeigt Originaltext und Hinweis", (() => {
        const html = new JobTemplate().render(jobApp);
        return html.includes("mit einem halben Gehalt Urlaubsgeld im Gepäck")
            && html.includes("Der angezeigte Betrag ist das Minimum");
    })()],
    ["Arbeitsort PLZ im Model", jobApp.job.workLocation.city.zip === "50829"],
    ["Arbeitsort Stadt im Model", jobApp.job.workLocation.city.city === "Köln"],
    ["Arbeitsort Straße im Model", jobApp.job.workLocation.street.name === "Am Coloneum"],
    ["Arbeitsort PLZ im Eingabefeld", jobFields["#jobZip"].value === "50829"],
    ["Aufgaben im Model", jobApp.job.tasks.length === 8]
];

for (const [label, ok] of jobChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Benefits: Rubriken, Tags und Farben (Sprint aus AI/workflow/WORKFLOW.md).
const benefitTags = new Analyzer().analyze(text).benefits.tags;
const benefitsApp = new AppModel();
benefitsApp.benefits.tags = benefitTags;
const benefitsHtml = new BenefitsTemplate().render(benefitsApp);

const benefitChecks = [
    ["Benefit-Tags im Model gespeichert", benefitsApp.benefits.tags.length > 0],
    ["Tags behalten ihre Schreibweise", benefitTags.includes("Urlaubsgeld") && benefitTags.includes("Weiterbildung")],
    ["Tag 'Fitness First' korrekt geschrieben", benefitTags.includes("Fitness First")],
    ["Rubrik Vergütung -> gold", BenefitConstants.colorFor("Urlaubsgeld") === "gold"],
    ["Rubrik Gesundheit & Sport -> red", BenefitConstants.colorFor("Fitness First") === "red"],
    ["Rubrik Weiterbildung -> cyan", BenefitConstants.colorFor("Weiterbildung") === "cyan"],
    ["Rubrik Familie & Kinder -> pink", BenefitConstants.colorFor("Kinderbetreuung") === "pink"],
    ["Unbekannter Tag -> Standardfarbe", BenefitConstants.colorFor("Unbekannt") === "neutral"],
    ["Detailanzeige nutzt die Rubrik-Farbe", benefitsHtml.includes("tag-badge--gold") && benefitsHtml.includes("tag-badge--cyan")],
    ["Alle Rubriken haben Label und Farbe",
        BenefitConstants.BENEFIT_TAGS.every(rubric => rubric.label && rubric.color && rubric.tags.length)]
];

for (const [label, ok] of benefitChecks) {
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
    if (!ok) failed++;
}

// Adresse "Straße Nr, Ort, PLZ, Land" (Selbstbeschreibung der Firma)
{
    const location = new LocationExtractor(["Dieselstraße 6, Osnabrück, 49076, DE"]).extractLocation();
    const vienna = new LocationExtractor(["Bahnhofstr. 3, Wien, 1010, AT"]).extractLocation();
    const normal = new LocationExtractor(["Hauptstr. 1, 12345 Berlin"]).extractLocation();
    const addressChecks = [
        ["Ort vor PLZ, Land dahinter: Osnabrück/49076/Deutschland", location?.city === "Osnabrück" && location?.zip === "49076" && location?.country === "Deutschland"],
        ["ISO-Kürzel AT -> Österreich", vienna?.city === "Wien" && vienna?.country === "Österreich"],
        ["PLZ Ort wie bisher", normal?.city === "Berlin" && normal?.zip === "12345"]
    ];
    for (const [label, ok] of addressChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

// Berufsfelder: Stellenbezeichnung, Kenntnisse und Zuordnung auch außerhalb der IT
{
    const ads = [
        ["Pflege", "Pflegefachkraft (m/w/d) Vollzeit\nSeniorenzentrum Am Park GmbH\nIhre Aufgaben\nDurchführung der Grundpflege und Behandlungspflege\nPflegedokumentation mit Vivendi\nIhr Profil\nAbgeschlossene Ausbildung als Pflegefachkraft (Examen)\nFührerschein Klasse B wünschenswert\nWir bieten\n30 Tage Urlaub",
            "Pflegefachkraft (m/w/d)", "HEALTH", ["examen"]],
        ["Elektro", "Elektroniker für Betriebstechnik (m/w/d)\nMuster Industrie AG\nDas erwartet Sie\nFehlersuche an SPS-Steuerungen (Siemens S7, TIA Portal)\nWas Sie mitbringen\nKenntnisse in Pneumatik und Hydraulik\nBereitschaft zur Schichtarbeit\nUnser Angebot\nBetriebliche Altersvorsorge",
            "Elektroniker für Betriebstechnik (m/w/d)", "ELECTRICAL", ["pneumatik", "hydraulik"]],
        ["Lager", "Fachkraft für Lagerlogistik (w/m/d)\nSpedition Nord GmbH\nIhre Tätigkeiten\nWareneingang und Warenausgang\nAnforderungsprofil\nStaplerschein zwingend erforderlich\nErfahrung mit Lagerverwaltungssystem",
            "Fachkraft für Lagerlogistik (w/m/d)", "LOGISTICS", ["staplerschein", "lagerverwaltungssystem"]],
        ["Buchhaltung", "Finanzbuchhalter (m/w/d)\nSteuerkanzlei Meier\nIhr Aufgabengebiet\nKreditorenbuchhaltung und Debitorenbuchhaltung\nIhre Qualifikation\nSicherer Umgang mit DATEV und MS Office\nKenntnisse im HGB",
            "Finanzbuchhalter (m/w/d)", "FINANCE", ["datev", "hgb"]],
        ["Gastronomie", "Koch / Köchin (m/w/d)\nHotel Seeblick\nWas dich erwartet\nZubereitung von à la carte Gerichten\nDas bringst du mit\nHACCP-Kenntnisse\nGesundheitszeugnis",
            "Koch / Köchin (m/w/d)", "HOSPITALITY", ["haccp", "gesundheitszeugnis"]],
        ["IT", "Frontend Developer (m/w/d)\nMuster GmbH\nDeine Aufgaben\nEntwicklung mit Vue 3 und TypeScript\nDein Profil\nErfahrung mit JavaScript, HTML, CSS und Git",
            "Frontend Developer (m/w/d)", "IT", ["javascript", "git"]]
    ];
    for (const [label, text, title, field, tags] of ads) {
        const parsed = new ParseText(text).parse();
        const found = ["required", "preferred", "personal"].flatMap(key => parsed.qualifications[key].tags);
        const ok = parsed.job.title === title && parsed.job.field === field && tags.every(tag => found.includes(tag));
        console.log(`${ok ? "OK    " : "FEHLER"} | Berufsfeld ${label}: Titel, Feld ${field}, Kenntnisse`);
        if (!ok) {
            console.log("         ", parsed.job.title, parsed.job.field, found);
            failed++;
        }
    }
    const spelling = SkillAliasConstants.resolve("datev") === "DATEV" && SkillAliasConstants.resolve("grundpflege") === "Grundpflege" && SkillAliasConstants.resolve("unbekannt") === "unbekannt";
    console.log(`${spelling ? "OK    " : "FEHLER"} | Kenntnisse in richtiger Schreibweise (DATEV, Grundpflege)`);
    if (!spelling) failed++;
    const noField = ProfessionConstants.detect("Mitarbeiter (m/w/d)", []) === "" && ProfessionConstants.detect("", ["datev", "hgb", "finanzbuchhaltung"]) === "FINANCE";
    console.log(`${noField ? "OK    " : "FEHLER"} | Berufsfeld nur bei genug Hinweisen`);
    if (!noField) failed++;
}

// Firmenbeschreibung: Menü der Website fällt weg, alles andere bleibt
{
    const site = "Wegbeschreibung\nLeistungen\nKarriere\nTie7 Space\nAm 11. November 2026 sind wir wieder auf der Karrieremesse CHANCE an der Hochschule Osnabrück vertreten.\nSubnavi\nFührungsebene\nDein Einfluss\nBei uns kannst Du eigene Projekte voranbringen und selbstständig arbeiten.";
    const merged = TextMerge.supplementText("Vorhandener Text.", site, 10, sentence => !ImportConstants.menuLines(site).has(sentence));
    const info = ["Wir entwickeln Software.", "Impressum: https://www.gs-it-group.com/de/impressum", "Osnabrück", "Hauptbüro", "Dieselstraße 6, Osnabrück, 49076, DE"];
    const description = new CompanyExtractor(info, info).extractDescription();
    const branch = new BranchExtractor(["Standorte", "Osnabrück", "Hauptbüro", "Dieselstraße 6, Osnabrück, 49076, DE"]).extract();
    const descriptionChecks = [
        ["Website-Ergänzung ohne Menü (Wegbeschreibung, Leistungen, Karriere, Tie7 Space)", merged === "Vorhandener Text. Am 11. November 2026 sind wir wieder auf der Karrieremesse CHANCE an der Hochschule Osnabrück vertreten. Subnavi Führungsebene Dein Einfluss Bei uns kannst Du eigene Projekte voranbringen und selbstständig arbeiten."],
        ["Aufzählung am Anfang ist kein Menü", ImportConstants.menuLines("Java\nPython\nCloud\nWir entwickeln Software.").size === 0 && ImportConstants.menuLines("Pflege\nBetreuung\nKarriere\nWir sind da.").size === 0],
        ["Menü nur am Anfang, nicht bei Text ohne Menü", ImportConstants.menuLines("Wir sind ein Team.\nKarriere\nWerte").size === 0 && ImportConstants.menuLines("Navigation überspringen\nÜber uns\nNews\nText.").size === 3],
        ["Beschreibung behält Impressum, Datenschutz und Standortzeilen", description.includes("Impressum: https://www.gs-it-group.com/de/impressum") && description.includes("Hauptbüro") && description.includes("Dieselstraße 6, Osnabrück, 49076, DE")],
        ["Sätze nicht nach \"11.\" oder \"z.B.\" getrennt", TextMerge.sentences("Am 11. November sind wir da. Wir nutzen z.B. Java.").length === 2],
        ["Standort \"Hauptbüro\" mit Adresse \"..., 49076, DE\"", branch.primary?.city === "Osnabrück" && branch.primary?.zip === "49076" && branch.primary?.street === "Dieselstraße" && branch.primary?.country === "Deutschland"]
    ];
    for (const [label, ok] of descriptionChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

// Übernommene Texte: Quelle und Wortsuche; "Wegbeschreibung" (LinkedIn-Link am Standort) nicht in die Beschreibung
{
    const sourceChecks = [
        ["Quelle: LinkedIn Firma/Stelle, Jobbörse, Firmenwebsite, eingefügt",
            ImportSource.label({ url: "https://www.linkedin.com/company/gs-it-group/about/" }) === "LinkedIn · Firma"
            && ImportSource.label({ url: "https://www.linkedin.com/jobs/view/123" }) === "LinkedIn · Stelle"
            && ImportSource.label({ url: "https://www.get-in-it.de/jobsuche/p1" }) === "get in IT · Stelle"
            && ImportSource.label({ url: "https://www.gs-it-group.com/de/karriere", supplement: true }) === "gs-it-group.com · Firmenwebsite"
            && ImportSource.label({ url: "" }) === "eingefügt"],
        ["Wortsuche: Anzahl, Ausschnitt, Groß-/Kleinschreibung egal", (() => {
            const found = ImportSource.find("Hauptbüro\nDieselstraße 6\nWegbeschreibung\nPersonen. Noch eine wegbeschreibung.", "WEGbeschreibung");
            return found.count === 2 && found.snippets[0].match === "Wegbeschreibung" && found.snippets[0].before.includes("Dieselstraße 6") && ImportSource.find("abc", "").count === 0;
        })()],
        ["Beschreibung ohne \"Wegbeschreibung\"", !new CompanyExtractor(["Wir entwickeln Software.", "Wegbeschreibung"], ["Wir entwickeln Software.", "Wegbeschreibung"]).extractDescription().includes("Wegbeschreibung")]
    ];
    for (const [label, ok] of sourceChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

// Statistik der Jobbörse, Benefits in den Anforderungen, REST-APIs als Kenntnis
{
    const parsed = new ParseText([
        "Senior Entwickler (m/w/d)", "Dein Profil", "Erfahrung mit REST-APIs und Docker", "Gute Deutschkenntnisse",
        "Benefits darüber hinaus: Hansefit, die Möglichkeit zum Business-Bike- oder E-Auto-Leasing, Corporate Benefits und weitere Angebote.",
        "26%", "Personalentwicklung", "Chart", "Chart with 25 data points.",
        "The chart has 1 X axis displaying Time. Data ranges from 2024-12-01 00:00:00 to 2026-12-01 00:00:00.",
        "End of interactive chart.", "Ausbildungsstufe von Bewerber:innen", "44%", "haben folgenden Abschluss: Bachelor", "63%"
    ].join("\n")).parse();
    const content = parsed.qualifications.required.content.join("\n");
    const importChecks = [
        ["Anforderungen ohne Prozentzahlen und Diagramm", !/%|Chart|chart|Bewerber:innen|Personalentwicklung|Abschluss/.test(content)],
        ["Benefit-Zeile nicht in den Anforderungen", !content.includes("Hansefit")],
        ["Benefit-Zeile bei den Benefits", parsed.benefits.content.some(line => line.includes("Hansefit")) && parsed.benefits.tags.includes("Hansefit") && parsed.benefits.tags.includes("Corporate Benefits")],
        ["REST-APIs als Kenntnis erkannt", parsed.qualifications.required.tags.includes("rest-apis")]
    ];
    for (const [label, ok] of importChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

// Punktesystem für Firmenname und Adresse über mehrere Seiten (js/analysis/scoring/CompanyScorer.js)
{
    const { Analyzer } = await import("../js/analysis/Analyzer.js");
    const { CompanyScorer } = await import("../js/analysis/scoring/CompanyScorer.js");
    const silent = fn => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
    const job = ["Bankkaufmann (m/w/d)", "Oldenburgische Landesbank AG", "Oldenburg, Niedersachsen, Deutschland", "Vollzeit",
        "Einstellungsanalysen von Oldenburgische Landesbank AG", "Ihre Aufgaben", "Beratung unserer Kundinnen und Kunden",
        "Ihr Profil", "Abgeschlossene Ausbildung zur Bankkauffrau oder zum Bankkaufmann"].join("\n");
    const about = ["Oldenburgische Landesbank AG", "Bankwesen", "Zum Zeitpunkt des Closings zählen TARGOBANK und OLB gemeinsam zu den TOP 10 der Banken",
        "Orte", "Hauptsitz", "Stau 15/17, Oldenburg, Lower Saxony 26122, DE"].join("\n");
    const imprint = ["Impressum", "Oldenburgische Landesbank AG", "Stau 15/17", "26122 Oldenburg", "Telefon 0441 2210"].join("\n");
    const pages = [{ text: job, kind: "main" }, { text: about, kind: "main" }, { text: imprint, url: "https://www.olb.de/impressum", kind: "website" }];
    const olb = silent(() => new Analyzer().analyze(`${job}\n\n----\n\n${about}`, { pages, facts: [] }));
    const olbText = silent(() => new Analyzer().analyze(`${job}\n\n----\n\n${about}`));
    const gasthaus = silent(() => new Analyzer().analyze("Koch (m/w/d)\nGasthaus Muster\nOsnabrück, Deutschland\nWir suchen einen Koch für die Küche.", {
        facts: [{ company: "Gasthaus Muster", street: "Hauptstraße", houseNumber: "5", zip: "49074", city: "Osnabrück", country: "Deutschland" }]
    }));
    const { LocationConstants } = await import("../js/constants/LocationConstants.js");
    const { SectionParser } = await import("../js/analysis/parser/SectionParser.js");
    const { ParserConstants } = await import("../js/constants/ParserConstants.js");
    const headings = new SectionParser(ParserConstants.SECTION_HEADLINES);
    const linkedin = silent(() => new Analyzer().analyze(["Oldenburgische Landesbank AG", "Bankwesen", "Orte", "Hauptsitz",
        "15/17Stau, Oldenburg, Lower Saxony 26122, DE", "Marienstraße 1, Hannover, Lower Saxony 30171, DE"].join("\n")));
    const scoringChecks = [
        ["Firmenname: \"Oldenburgische Landesbank AG\" statt \"Einstellungsanalysen von ...\" (über alle Seiten)", olb.company.name === "Oldenburgische Landesbank AG" && olbText.company.name === "Oldenburgische Landesbank AG"],
        ["Adresse: Stau 15/17, 26122 Oldenburg - kein Satz als Straße, kein Bundesland als Ort", olb.company.street?.name === "Stau" && olb.company.street?.houseNumber === "15/17" && olb.company.location?.zip === "26122" && olb.company.location?.city === "Oldenburg"],
        ["Adresse auch ohne Impressum aus \"Oldenburg, Lower Saxony 26122, DE\"", olbText.company.location?.city === "Oldenburg" && olbText.company.location?.zip === "26122" && !/Zeitpunkt/.test(olbText.company.street?.name ?? "")],
        ["Stellendaten zählen am meisten: Firma ohne Rechtsform und Anschrift übernommen", gasthaus.company.name === "Gasthaus Muster" && gasthaus.company.street?.name === "Hauptstraße" && gasthaus.company.location?.zip === "49074"],
        ["Kandidaten mit Gründen (Punkte nachvollziehbar)", new CompanyScorer(pages).nameScores()[0].reasons.includes("Impressum")],
        ["LinkedIn-Adresse \"15/17Stau, Oldenburg, Lower Saxony 26122, DE\": Stau 15/17, 26122 Oldenburg, nicht die Straße eines anderen Standorts",
            linkedin.company.street?.name === "Stau" && linkedin.company.street?.houseNumber === "15/17" && linkedin.company.location?.zip === "26122" && linkedin.company.location?.city === "Oldenburg"],
        ["Standortliste in deutscher Schreibweise: Hausnummer hinten, PLZ vor dem Ort, ohne Bundesland", linkedin.company.branches.locations[0] === "Stau 15/17, 26122 Oldenburg" && linkedin.company.branches.locations[1] === "Marienstraße 1, 30171 Hannover"],
        ["Firmenvorstellung unter vielen Überschriften (Übersicht, Über OLB, Unternehmensprofil, About us), nicht \"Über dich\"/\"Über die Stelle\"",
            ["Übersicht", "Über OLB", "Über die Oldenburgische Landesbank AG", "Unternehmensprofil", "Wir über uns", "About us", "Das sind wir"].every(line => headings.findSection(line) === "companyInformation")
            && ["Über dich", "Über Sie", "Über die Stelle", "Über 500 Mitarbeitende"].every(line => headings.findSection(line) !== "companyInformation")],
        ["Beschreibung aus \"Über OLB\"", silent(() => new Analyzer().analyze("Bankkaufmann (m/w/d)\nOldenburgische Landesbank AG\nÜber OLB\nDie OLB ist eine der großen privaten Regionalbanken in Deutschland und begleitet ihre Kundinnen und Kunden seit 1869.")).company.description?.includes("Regionalbanken")],
        ["Bewerberzahlen der Jobbörse fliegen raus (\"im Vergleich zu 11 Bewerber:innen\"), \"Bewerber:innen mit Behinderung\" bleibt", (() => {
            const lines = new ParseText(["Koch (m/w/d)", "Sehen Sie, wie Sie im Vergleich zu 11 Bewerber:innen abschneiden, und bewerben Sie sich auf Stellenangebote, bei denen die Wahrscheinlichkeit höher ist, dass Sie eine Rückmeldung erhalten.",
                "Über 100 Bewerbungen", "Bewerber:innen mit Behinderung werden bei gleicher Eignung bevorzugt."].join("\n")).lines.join("\n");
            return !lines.includes("Vergleich zu 11") && !lines.includes("100 Bewerbungen") && lines.includes("Behinderung");
        })()],
        ["Englische Orte deutsch: Munich -> München, Cologne -> Köln", LocationConstants.germanName("Munich") === "München" && LocationConstants.germanName("Cologne") === "Köln" && LocationConstants.germanName("Osnabrück") === "Osnabrück"]
    ];
    for (const [label, ok] of scoringChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

// Einsortieren in Gruppen (SectionSorter): Jobvorstellung, Aufgaben, Firma, Anforderungen, Benefits, Sonstiges
{
    const silent = fn => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
    const ad = ["Softwareentwickler (m/w/d)", "Oldenburgische Landesbank AG", "Oldenburg, Niedersachsen, Deutschland", "Vollzeit",
        "Ihr Profil und Lebenslauf", "erfüllen", "die erforderlichen Qualifikationen.",
        "Heben Sie sich von Ihren Mitbewerber:innen ab",
        "Sehen Sie, wie Sie im Vergleich zu 100 Bewerber:innen abschneiden, und finden Sie Stellenangebote, bei denen die Wahrscheinlichkeit höher ist, dass Sie eine Rückmeldung erhalten.",
        "Seien Sie den Mitbewerber:innen einen Schritt voraus",
        "Dein Profil",
        "Gute Software entsteht durch durchdachte Architektur, sauberen Code und den Mut, neue technische Wege zu gehen. Genau daran arbeiten wir gemeinsam im Bereich Enterprise Information Management (EIM).",
        "Als Softwareentwickler (m/w/d) entwickelst du unsere Softwarelandschaft technologisch weiter. Dabei erwarten dich sowohl die Weiterentwicklung bestehender Anwendungen als auch der Aufbau moderner, cloudbasierter Plattform-Komponenten. Von LLMs und RAG bis hin zu intelligenten Assistenzsystemen entstehen neue Möglichkeiten.",
        "In unserem crossfunktionalen Team hast du den Freiraum, technische Lösungen mitzugestalten, Architekturentscheidungen zu treffen und eigene Ideen in die Entwicklung einzubringen.",
        "Fundierte Erfahrung in der Softwareentwicklung mit C# oder Java",
        "Du hast einen Studienabschluss in Informatik, Wirtschaftsinformatik oder eine vergleichbare Qualifikation.",
        "Du hast gute Kenntnisse in COBOL, Oracle SQL und Unix/Linux-Umgebungen.",
        "Sehr gutes Deutsch (mindestens Niveau C1) in Wort und Schrift ergänzt dein Profil.",
        "Deine Vergütung",
        "Bei uns erwartet dich eine Bank auf Wachstumskurs, die dir eine faire Bezahlung und hervorragende Entwicklungsperspektiven bietet. Deine Vergütung gestaltet sich wie folgt:",
        "Für die ausgeschriebene Stelle liegt die Eingruppierung konkret im Bereich Tarifgruppe 6 bis außertariflich (je nach Erfahrungen und Kenntnissen).",
        "Im Tarifbereich erhältst du 13 Gehälter nach Bankentarif und zusätzliche freiwillige Sonderzahlungen.",
        "Im AT-Bereich erhältst du eine außertarifliche Vergütung und einen erfolgsabhängigen Bonus."].join("\n");
    const sorted = silent(() => new Analyzer().analyze(ad));
    const { SkillAliasConstants } = await import("../js/constants/SkillAliasConstants.js");
    const { LineParser } = await import("../js/analysis/parser/LineParser.js");
    const required = (sorted.qualifications.required?.content ?? []).join("\n");
    const sortChecks = [
        ["LinkedIn-Reste weg: \"erfüllen\", \"Mitbewerber:innen\", \"Ihr Profil und Lebenslauf\"", !/^erfüllen$|Mitbewerber|Lebenslauf|Vergleich zu 100/m.test(required) && !sorted.job.intro.join(" ").includes("Mitbewerber")],
        ["Jobvorstellung: die drei Absätze, nicht bei den Anforderungen", sorted.job.intro.length === 3 && sorted.job.intro[0].startsWith("Gute Software") && sorted.job.intro[1].startsWith("Als Softwareentwickler") && !required.includes("Gute Software") && !required.includes("crossfunktionalen")],
        ["Muss-Anforderungen: nur die Anforderungen", required.includes("C# oder Java") && required.includes("Studienabschluss") && required.includes("Niveau C1") && !required.includes("Vergütung")],
        ["Sonstiges: Vergütung als Text, Tarif als Gehaltsangabe", sorted.job.other.length === 4 && sorted.job.other[0].startsWith("Bei uns erwartet dich eine Bank") && sorted.job.wage?.tariff === "Tarifgruppe 6 bis außertariflich"],
        ["Begriffe der Anforderungen: COBOL, Oracle SQL, Unix, Linux, C#, Java, Informatik", (() => {
            const tags = (sorted.qualifications.required?.tags ?? []).map(tag => SkillAliasConstants.resolve(tag));
            return ["COBOL", "C#", "Java", "Informatik", "Wirtschaftsinformatik"].every(tag => tags.includes(tag));
        })()],
        ["Begriffe der Jobvorstellung als Badges: EIM, LLM, RAG (auch aus \"LLMs\" und \"Enterprise Information Management (EIM)\")", ["EIM", "LLM", "RAG"].every(tag => sorted.job.tags.includes(tag))],
        ["Erklärte Abkürzung wird Begriff: \"Customer Relationship Management (CRM)\" -> CRM, \"Schmidt Muster (XY)\" nicht", (() => {
            const tags = new LineParser("Erfahrung mit Customer Relationship Management (CRM) und Schmidt Muster (XY), Product Lifecycle Management (PLM)").getTags().map(tag => SkillAliasConstants.resolve(tag));
            return tags.includes("CRM") && tags.includes("PLM") && !tags.includes("XY");
        })()],
        ["Benefits aus der Vergütung: 13 Gehälter -> 13. Gehalt, Sonderzahlung, Bonus", ["13. Gehalt", "Sonderzahlung", "Bonus"].every(tag => sorted.benefits.tags.includes(tag))]
    ];
    for (const [label, ok] of sortChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

// Ansprechpartner: Hashtag vor dem Namen, Position in derselben Zeile, Du-Anrede, Name aus der E-Mail
{
    const silent = fn => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
    const { CoverLetterPrompt } = await import("../js/ui/coverletter/CoverLetterPrompt.js");
    const olbContact = silent(() => new Analyzer().analyze("Softwareentwickler (m/w/d)\nOldenburgische Landesbank AG\nDein Profil\nErfahrung mit Java\nAnsprechpartner (#gerneperdu) Jochen Vos, Gruppenleiter Kernbanksysteme, E-Mail: jochen.vos@olb.de")).contacts;
    const fromMail = silent(() => new Analyzer().analyze("Koch (m/w/d)\nGasthaus Muster\nFragen? Schreib uns: jochen.vos@gasthaus.de")).contacts;
    const generic = silent(() => new Analyzer().analyze("Koch (m/w/d)\nGasthaus Muster\nBewerbung an bewerbung@gasthaus.de oder info.team@gasthaus.de")).contacts;
    const app = { job: { contactId: "" }, contacts: [{ id: "c1", name: { firstname: "Jochen", lastname: "Vos", salutation: "" }, addressForm: "du" }] };
    const contactChecks = [
        ["Ansprechpartner hinter \"(#gerneperdu)\": Jochen Vos, Position, E-Mail, Du", olbContact.length === 1 && olbContact[0].name.firstname === "Jochen" && olbContact[0].name.lastname === "Vos"
            && olbContact[0].role === "Gruppenleiter Kernbanksysteme" && olbContact[0].email === "jochen.vos@olb.de" && olbContact[0].addressForm === "du"],
        ["Ohne genannten Namen: Ansprechpartner aus jochen.vos@..., nicht aus bewerbung@/info.team@", fromMail.length === 1 && fromMail[0].name.firstname === "Jochen" && fromMail[0].name.lastname === "Vos" && fromMail[0].email === "jochen.vos@gasthaus.de" && generic.length === 0],
        ["Anschreiben per Du: \"Hallo Jochen,\" und Du-Hinweis an die KI", CoverLetterPrompt.salutation(app.contacts[0]) === "Hallo Jochen," && CoverLetterPrompt.salutation({ name: { salutation: "Herr", lastname: "Vos" } }) === "Sehr geehrter Herr Vos,"]
    ];
    for (const [label, ok] of contactChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

// Testdaten (Testdaten-Repository, LinkedIn VRG/OLB): Firmenkasten am Ende, Premium-Einblicke, Bewerbungsaufforderung
{
    const silent = fn => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
    const fs = await import("node:fs");
    const vrg = silent(() => new Analyzer().analyze(fs.readFileSync(new URL("./linkedin-vrg-sample.txt", import.meta.url), "utf8")));
    const olb = silent(() => new Analyzer().analyze("Softwareentwickler (m/w/d)\nOldenburgische Landesbank AG\nDein Profil\nKenntnisse in Oracle SQL und COBOL\nErfahrung im SEPA-Zahlungsverkehr und KORDOBA Core24\nWas wir bieten\n30 Tage Urlaub\nNeugierig?\nBewirb\ndich und lerne uns kennen!\nNoch mehr Infos findest du ->\nhier\nAnsprechpartner (#gerneperdu) Jochen Vos, Gruppenleiter Kernbanksysteme, E-Mail: jochen.vos@olb.de"));
    const boxWords = ["VRG GmbH", "Folgen", "Website", "Telefon", "Branche", "Hauptsitz", "Gegründet", "Spezialgebiete", "Wegbeschreibung", "Orte", "Primär", "1965"];
    const sampleChecks = [
        ["Firmenkasten (LinkedIn) nicht bei den Benefits, sondern in den Firmendaten (Website, Telefon, Branche, Größe, Gegründet)",
            !vrg.benefits.content.some(line => boxWords.includes(line)) && vrg.benefits.content.length === 3
            && vrg.company.website === "http://www.vrg.de" && vrg.company.phone === "+4944139070" && vrg.company.industry === "IT-Dienstleistungen und IT-Beratung"
            && vrg.company.size === "201-500" && vrg.company.founded === "1965"],
        ["Firmentext vor dem Kasten (mit Impressum-/Datenschutz-Link, \"--\") in die Firmenbeschreibung, Links weg, nicht bei den Benefits",
            vrg.company.description.includes("Ein weiterer Schwerpunkt") && !vrg.company.description.includes("Impressum") && !vrg.company.description.includes("--")
            && !vrg.benefits.content.some(line => /Schwerpunkt|Impressum|Datenschutz|^--$/.test(line))],
        ["OLB: \"Team OLB – bist du dabei?\", \"Neugierig? Besuche uns auf ->\", \"kununu\", \"... was unsere Mitarbeitenden über uns sagen!\" nicht in der Firmenbeschreibung; \"sind ein Plus\" = wünschenswert",
            (() => {
                const olb2 = silent(() => new Analyzer().analyze("Softwareentwickler (m/w/d)\nOldenburgische Landesbank AG\nÜber OLB\nDie OLB ist eine der großen privaten Regionalbanken in Deutschland und begleitet ihre Kundinnen und Kunden seit 1869.\nTeam OLB – bist du dabei?\nNeugierig? Besuche uns auf ->\nkununu\nund schaue dir an, was unsere Mitarbeitenden über uns sagen!\nDein Profil\nErfahrung mit Java\nBankbetriebswirtschaftliche Kenntnisse, insbesondere im Wertpapiergeschäft, sind ein Plus"));
                return olb2.company.description === "Die OLB ist eine der großen privaten Regionalbanken in Deutschland und begleitet ihre Kundinnen und Kunden seit 1869."
                    && olb2.qualifications.preferred.content.some(line => line.includes("sind ein Plus")) && !olb2.qualifications.required.content.some(line => line.includes("ein Plus"));
            })()],
        ["LinkedIn-Aufbau (Testdaten ISO/VRG/OLB): Eignungshinweis keine Anforderung, Satz mit \"Anforderungen ...\" keine Überschrift, Überschrift nach Prozentzahl bleibt, \"Was dich erwartet\" nach dem Profil = Benefits, Branche aus dem Kasten",
            (() => {
                const text = ["PHP Entwickler (m/w/d)", "Muster Software GmbH", "erfüllen manche", "erforderliche Qualifikationen.", "Personen, die Sie kontaktieren können",
                    "Deine Aufgaben", "Anspruchsvolle Software-Lösungen für Kunden aus dem öffentlichen Sektor über den gesamten Entwicklungsprozess hinweg betreuen",
                    "Anforderungen analysieren, technische Konzepte erarbeiten sowie moderne Web-Anwendungen mit PHP und JavaScript entwickeln",
                    "Dein Profil", "Sehr gute Kenntnisse in PHP", "Was dich erwartet:", "Moderner Tech-Stack: Cloud-Technologien und KI-Anwendungen.",
                    "Karrierestufe von Bewerber:innen", "45%", "Bewerber:innen mit Karrierestufe Berufseinsteiger",
                    "Über dieses Unternehmen", "Muster Software GmbH", "Folgen", "Bankwesen", "1001-5000 Mitarbeiter:innen", "Wir entwickeln seit 1990 Software für Banken."].join("\n");
                const r = silent(() => new Analyzer().analyze(text));
                return r.job.tasks.length === 2 && r.job.tasks[1].startsWith("Anforderungen analysieren")
                    && JSON.stringify(r.qualifications.required.content) === '["Sehr gute Kenntnisse in PHP"]'
                    && r.benefits.content[0]?.startsWith("Moderner Tech-Stack") && r.company.industry === "Bankwesen"
                    && r.company.description.startsWith("Wir entwickeln seit 1990");
            })()],
        ["Standortliste (ISO): deutsche Schreibweise, Ort nicht doppelt, ohne Bundesland-Kürzel; Arbeitsort Nürnberg bekommt die PLZ",
            await (async () => {
                const { BranchExtractor } = await import("../js/analysis/extractors/BranchExtractor.js");
                const { WorkLocationResolver } = await import("../js/analysis/extractors/WorkLocationResolver.js");
                const raw = ["Eichendorffstraße 33, Nürnberg, 90491", "Berlin – Stralauer Allee 2a, Berlin, BE 10245", "Nürnberg – Am Goldhammer 4, Nürnberg, 90491",
                    "Karlsruhe – Östliche Rheinbrückenstraße 50, Gebäude 5422, Karlsruhe, 76187", "Eichendorffstraße 33, Nürnberg, 90491", "Kohake Center – Hauptstr. 5, Osnabrück, 49076, DE"];
                const list = [...new Set(raw.map(BranchExtractor.formatGerman))];
                const work = new WorkLocationResolver([]).resolve({ city: "Nürnberg", country: "Deutschland" }, list);
                return JSON.stringify(list) === JSON.stringify(["Eichendorffstraße 33, 90491 Nürnberg", "Stralauer Allee 2a, 10245 Berlin", "Am Goldhammer 4, 90491 Nürnberg",
                    "Östliche Rheinbrückenstraße 50, Gebäude 5422, 76187 Karlsruhe", "Kohake Center – Hauptstr. 5, 49076 Osnabrück"])
                    && work.zip === "90491" && !work.street;
            })()],
        ["Hauptsitz ohne Land (\"Oldenburg, Oldenburg, Lower Saxony\") -> Ort Oldenburg, Deutschland",
            vrg.company.location?.city === "Oldenburg" && vrg.company.location?.country === "Deutschland"],
        ["Spezialgebiete als Spezialisierungen der Firma, letztes \"und\" getrennt",
            vrg.company.specialties.length === 10 && vrg.company.specialties.includes("EDI") && vrg.company.specialties.at(-1) === "EU-Entsenderichtlinie"],
        ["LinkedIn-Einblicke (Einstellungsanalysen, Karrierestufe) nicht bei den Aufgaben",
            !JSON.stringify(vrg).includes("Einstellungsanalysen") && !JSON.stringify(vrg).includes("Karrierestufe") && vrg.job.tasks.length === 2],
        ["Bewerbungsaufforderung (Neugierig? / Bewirb / dich und lerne uns kennen! / Infos -> / hier) nicht bei den Benefits, Ansprechpartner bleibt",
            JSON.stringify(olb.benefits.content) === '["30 Tage Urlaub"]' && olb.contacts[0]?.email === "jochen.vos@olb.de"],
        ["Tags: SEPA-Zahlungsverkehr und KORDOBA Core24, Teilbegriffe nicht doppelt (Oracle SQL statt Oracle + SQL)",
            ["sepa-zahlungsverkehr", "kordoba core24", "oracle sql", "cobol"].every(tag => olb.qualifications.required.tags.includes(tag))
            && !["sepa", "kordoba", "core24", "oracle", "sql"].some(tag => olb.qualifications.required.tags.includes(tag))]
    ];
    for (const [label, ok] of sampleChecks) {
        console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
        if (!ok) failed++;
    }
}

console.log("\n" + (failed === 0 ? "=== ALLE TESTS OK ===" : `=== ${failed} FEHLER ===`));
process.exit(failed === 0 ? 0 : 1);