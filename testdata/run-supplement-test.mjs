// testdata/run-supplement-test.mjs - Firmenseiten: Impressum vor Karriereseite vor übriger Website, Kontakt der
// Karriereseite aktiv, Remote aus "Remote, Paderborn", Branche aus Fachbegriffen statt Werbespruch
import { AnalysisController } from "../js/controllers/edit/AnalysisController.js";
import { AppModel } from "../js/models/AppModel.js";
import { Analyzer } from "../js/analysis/Analyzer.js";
import { ImportEditTab } from "../js/views/edit/ImportEditTab.js";

let ok = 0;
let fails = 0;
const check = (name, condition) => {
    if (condition) ok++;
    else {
        fails++;
        console.log(`FEHLER: ${name}`);
    }
};

const main = ["Produktspezialist MA Lighting (m/w/d)", "Standort: Paderborn", "Remote, Paderborn", "Vollzeit", "Festanstellung",
    "Deine Aufgaben", "Du repräsentierst MA Lighting in Deutschland und Österreich.", "Dein Profil", "Erfahrung in der Veranstaltungstechnik",
    "Warum wir?", "Intensive Einarbeitung"].join("\n");
const home = ["Wenn Architektur und Licht verschmelzen", "Lightpower ist ein familiengeführter Distributor für professionelle Bühnenbeleuchtung.",
    "Kontakt", "Vertrieb Österreich", "Lightpower GmbH", "Zweigniederlassung Österreich", "Industriestraße 5", "4210 Gallneukirchen", "Österreich", "Telefon: +43 7229 69263", "E-Mail: sales@lightpower.at",
    "Vertrieb Deutschland", "Telefon: +49 5251 1432-0", "E-Mail: sales@lightpower.de"].join("\n");
const career = ["Karriere bei Lightpower", "Bewerbungs-FAQ", "Wie lange dauert der Bewerbungsprozess?", "In der Regel zwei Wochen.",
    "Daniela Lawrenz", "Wenn du noch offene Fragen hast oder dir vorab ein genaueres Bild machen möchtest,", "kannst du dich jederzeit gerne direkt bei mir melden.", "Kontakt aufnehmen (personal@lightpower.de)"].join("\n");
const imprint = ["Impressum", "Lightpower GmbH", "Barkhauser Straße 14", "33106 Paderborn", "Telefon: +49 5251 1432-0", "Telefax: +49 5251 1432-80", "E-Mail: info@lightpower.de", "Geschäftsführer: Herbert Marx, Michael Rickers und Udo Heggemann", "Handelsregister: HRB 1608, Amtsgericht Paderborn"].join("\n");

const app = new AppModel();
const tab = new ImportEditTab({ querySelector: () => null });
const controller = new AnalysisController();
tab.application = app;
tab.analyzer = new Analyzer();
tab.applyAnalysisToAllTabs = (analysis, mode, options) => (mode === "supplement" ? controller.supplement(app, analysis, options)
    : mode === "undo-supplement" ? controller.undoSupplement(app, options?.record) : controller.apply(app, analysis));
const add = (content, url, supplement, facts = null) => {
    app.importedRawData.push({ id: crypto.randomUUID(), content, url, supplement, facts });
    tab.runCombinedAnalysis();
};

// Reihenfolge wie beim Import: Anzeige, Website, Karriereseite, zuletzt Impressum
add(main, "https://lightpower.jobs.personio.de/job/2793950", false, { company: "Lightpower GmbH" });
add(home, "https://www.lightpower.de/", true);
const phoneBeforeImprint = app.company.phone;
add(career, "https://karriere.lightpower.de/", true);
add(imprint, "https://www.lightpower.de/impressum/", true);

const address = app.company.address.data;
check("Rang der Seiten: Impressum, Karriereseite, Rest", ImportEditTab.pageRank("https://karriere.lightpower.de/impressum/") === 0 && ImportEditTab.pageRank("https://karriere.lightpower.de/") === 1
    && ImportEditTab.pageRank("https://www.firma.de/karriere/") === 1 && ImportEditTab.pageRank("https://lightpower.jobs.personio.de/") === 1 && ImportEditTab.pageRank("https://www.lightpower.de/") === 2);
check("Impressum hat Vorrang: deutsche Adresse und +49 statt der Zweigniederlassung Österreich, auch wenn die Website vorher geladen war",
    phoneBeforeImprint.startsWith("+49") && app.company.phone.startsWith("+49") && address.city === "Paderborn" && address.zip === "33106" && /Barkhauser/.test(address.street ?? "") && address.country === "Deutschland");
check("Allgemeine E-Mail aus dem Impressum", app.company.email === "info@lightpower.de");
const primary = app.primaryContact;
check("Ansprechpartnerin der Karriereseite ist aktiv, allgemeiner Firmenkontakt bleibt zusätzlich",
    primary?.name?.firstname === "Daniela" && primary.email === "personal@lightpower.de" && app.contacts.length === 2 && app.contacts.some(contact => contact.name.lastname === "Lightpower GmbH"));
check("Remote aus \"Remote, Paderborn\", Arbeitsort Paderborn", (app.job.workModel.data?.workDays ?? []).some(day => day.type === "Remote") && (app.job.workLocation.data ?? app.job.workLocation).city === "Paderborn");
check("Branche aus Fachbegriff statt Werbespruch", app.company.industry === "Veranstaltungstechnik");

// Kontakt aus der Anzeige bleibt aktiv
const app2 = new AppModel();
tab.application = app2;
tab.supplied = null;
tab.applyAnalysisToAllTabs = (analysis, mode, options) => (mode === "supplement" ? controller.supplement(app2, analysis, options)
    : mode === "undo-supplement" ? controller.undoSupplement(app2, options?.record) : controller.apply(app2, analysis));
app2.importedRawData.push({ id: "a", content: `${main}\nIhre Ansprechpartnerin: Frau Maria Beispiel\nE-Mail: maria.beispiel@lightpower.de`, url: "https://lightpower.jobs.personio.de/job/1", supplement: false, facts: { company: "Lightpower GmbH" } });
app2.importedRawData.push({ id: "b", content: career, url: "https://karriere.lightpower.de/", supplement: true });
tab.runCombinedAnalysis();
check("Ansprechpartner der Anzeige bleibt aktiv (vor der Karriereseite)", app2.primaryContact?.name?.lastname === "Beispiel" && app2.contacts.some(contact => contact.name.lastname === "Lawrenz"));

// Von Hand geänderte Werte bleiben bei einer neuen Auswertung
app.company.phone = "+49 5251 999";
tab.application = app;
tab.applyAnalysisToAllTabs = (analysis, mode, options) => (mode === "supplement" ? controller.supplement(app, analysis, options)
    : mode === "undo-supplement" ? controller.undoSupplement(app, options?.record) : controller.apply(app, analysis));
tab.runCombinedAnalysis();
check("Geänderte Telefonnummer bleibt bei erneuter Auswertung", app.company.phone === "+49 5251 999");

// Personio-Anzeige: Aufgaben bleiben zusammen, "Warum wir?" ist Selbstbeschreibung, Benefits-Zeile zu Benefits,
// "Auf diese Stelle bewerben" fällt weg, Weihnachtsgeld ohne Betrag (30 sind Urlaubstage)
{
    const { MoneyExtractor } = await import("../js/analysis/extractors/MoneyExtractor.js");
    const ad = ["Produktspezialist MA Lighting (m/w/d)", "Remote, Paderborn", "Vollzeit", "Auf diese Stelle bewerben", "Deine Aufgaben",
        "Du bist die zentrale Ansprechperson für die Marke MA Lighting im Markt und verantwortest deren Präsenz.",
        "Du repräsentierst MA Lighting in Deutschland und Österreich und transportierst die Kommunikationsstrategie der Marke in den Markt.",
        "Du begeisterst bestehende Anwender für die Lösungen von MA Lighting und gewinnst neue Nutzer für die Marke.",
        "Du nutzt Dein Netzwerk, um weitere Marken aus dem Lightpower-Portfolio erfolgreich zu platzieren.",
        "Dein Profil", "Du verfügst über mehrjährige Berufserfahrung in der Veranstaltungsbranche.", "Du verfügst über sehr gute Deutschkenntnisse.",
        "Warum wir?", "Ein guter Start ist wichtig: Ganz nach diesem Motto gestalten wir deine intensive Einarbeitung",
        "Weitere Benefits: Dich erwarten weitere Vorteile wie Urlaubs- und Weihnachtsgeld, 30 Tage Urlaub, JobRad, betriebliche Altersvorsorge, kostenlose Getränke sowie eine Unfallversicherung",
        "Auf diese Stelle bewerben"].join("\n");
    const result = new Analyzer().analyze(ad, { facts: [{ company: "Lightpower GmbH" }] });
    const required = result.qualifications.required.content.join("\n");
    const all = JSON.stringify(result);
    check("Aufgaben bleiben zusammen (Aufzählung ohne Zeichen), nicht in Jobvorstellung oder Firma", result.job.tasks.length === 4 && !(result.job.intro ?? []).some(line => line.startsWith("Du ")) && !/Du repräsentierst/.test(result.company.description ?? ""));
    check("\"Warum wir?\" ist Überschrift (Selbstbeschreibung), nicht bei den Anforderungen; Benefits-Zeile bei den Benefits",
        !required.includes("Warum wir") && !required.includes("Einarbeitung") && /Einarbeitung/.test(result.company.description ?? "") && result.benefits.tags.includes("JobRad") && result.benefits.tags.includes("30 Tage Urlaub"));
    check("\"Auf diese Stelle bewerben\" fällt weg", !all.includes("Auf diese Stelle bewerben"));
    const money = new MoneyExtractor(["Urlaubs- und Weihnachtsgeld, 30 Tage Urlaub"]);
    check("Weihnachtsgeld: 30 Tage sind kein Betrag; mit Währung erkannt", result.job.wage.christmas === null && money.extractChristmas() === null
        && new MoneyExtractor(["Weihnachtsgeld von 1.200 € brutto"]).extractChristmas() === 1200 && new MoneyExtractor(["Urlaubsgeld: EUR 300"]).extractHoliday().amount === 300);
    const { IndustryExtractor } = await import("../js/analysis/extractors/IndustryExtractor.js");
    check("Branche: Stichwort am Wortanfang (\"Bewerbungs-FAQ\" ist keine Werbung), keine Adressen/Registerzeilen",
        new IndustryExtractor(["Bewerbungs-FAQ"]).extractIndustry() === "" && new IndustryExtractor(["Industriestraße 5"]).extractIndustry() === ""
        && new IndustryExtractor(["Handelsregister: HRB 1608"]).extractIndustry() === "" && new IndustryExtractor(["Werbeagentur"]).extractIndustry() === "Werbeagentur");
}

// Mehrere Möglichkeiten: Land des Browsers, sonst Deutschland
{
    const { RegionPreference } = await import("../js/analysis/RegionPreference.js");
    const phones = ["+43 7229 69263", "+49 5251 1432-0"];
    const emails = ["sales@lightpower.at", "sales@lightpower.de"];
    const de = [RegionPreference.phone(phones), RegionPreference.email(emails)];
    RegionPreference.override = "AT";
    const at = [RegionPreference.phone(phones), RegionPreference.email(emails)];
    RegionPreference.override = null;
    check("Mehrere Telefonnummern/E-Mails: Deutschland als Standard, Österreich bei Browser de-AT; einzelner Treffer bleibt",
        de.join() === "+49 5251 1432-0,sales@lightpower.de" && at.join() === "+43 7229 69263,sales@lightpower.at"
        && RegionPreference.phone(["+43 1 234"]) === "+43 1 234" && RegionPreference.phone(["+43 1 234", "05251 1432"]) === "05251 1432");
}

console.log(`${ok} OK, ${fails} Fehler`);
process.exit(fails ? 1 : 0);
