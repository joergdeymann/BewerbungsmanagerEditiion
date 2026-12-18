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

console.log("\n" + (failed === 0 ? "=== ALLE TESTS OK ===" : `=== ${failed} FEHLER ===`));
process.exit(failed === 0 ? 0 : 1);