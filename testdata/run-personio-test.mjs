// testdata/run-personio-test.mjs - Personio: Firmenname aus dem XML-Feed, Website der Firma gesucht und geprüft
import { PersonioFeed } from "../js/io/PersonioFeed.js";

let ok = 0;
let fails = 0;
const check = (name, condition) => {
    if (condition) ok++;
    else {
        fails++;
        console.log(`FEHLER: ${name}`);
    }
};

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<workzag-jobs>
<position><id>1468100</id><subcompany>Lightpower GmbH</subcompany><office>Paderborn</office><name>Initiativbewerbung</name></position>
<position>
    <id>2793950</id>
    <subcompany>Lightpower GmbH</subcompany>
    <office>Remote</office>
    <additionalOffices><office>Paderborn</office></additionalOffices>
    <department>Vertrieb national</department>
    <name>Produktspezialist MA Lighting (m/w/d)</name>
    <jobDescriptions><jobDescription><name>Deine Aufgaben</name><value><![CDATA[<ul><li>Beratung</li></ul>]]></value></jobDescription></jobDescriptions>
    <employmentType>permanent</employmentType>
    <seniority>experienced</seniority>
    <schedule>full-time</schedule>
    <keywords>MA Lighting,Business Development</keywords>
</position>
</workzag-jobs>`;

const url = "https://lightpower.jobs.personio.de/job/2793950/apply?language=de&display=de";
const job = PersonioFeed.parse(xml, PersonioFeed.jobId(url));
check("Feed: richtige Stelle per Id, Firma, Standorte, Abteilung, Stichwörter",
    PersonioFeed.isPersonio(url) && PersonioFeed.jobId(url) === "2793950" && PersonioFeed.feedUrl(url) === "https://lightpower.jobs.personio.de/xml?language=de"
    && job.company === "Lightpower GmbH" && job.offices.join() === "Remote,Paderborn" && job.department === "Vertrieb national"
    && job.keywords.join() === "MA Lighting,Business Development" && job.title.startsWith("Produktspezialist")
    && PersonioFeed.parse(xml, "999") === null && !PersonioFeed.isPersonio("https://www.lightpower.de/"));

check("Website-Kandidaten aus Subdomain und Firmenname (Rechtsform entfernt, Umlaute)",
    PersonioFeed.websiteCandidates(url, "Lightpower GmbH").join() === "https://www.lightpower.de/,https://www.lightpower.com/"
    && PersonioFeed.core("Müller & Söhne GmbH & Co. KG") === "muellersoehne"
    && PersonioFeed.websiteCandidates("https://acme-gmbh.jobs.personio.com/job/1", "ACME Systems AG").join() === "https://www.acme.de/,https://www.acme.com/,https://www.acmesystems.de/,https://www.acmesystems.com/");

const fetched = [];
const importer = {
    getHtml: async target => {
        fetched.push(target);
        if (target.includes("/xml")) return xml;
        throw new Error("unbekannt");
    },
    fetch: async target => {
        fetched.push(target);
        if (target === "https://www.lightpower.de/") return { url: target, text: "Licht für Shows", links: [], html: `<title>Lightpower – Bühnenlicht</title><footer>© Lightpower GmbH <a href="https://www.lightpower.de/impressum/">Impressum</a></footer>` };
        throw new Error("nicht erreichbar");
    }
};
const result = await PersonioFeed.enrich({ lines: ["Produktspezialist MA Lighting (m/w/d)", "Remote, Paderborn"], text: "Produktspezialist MA Lighting (m/w/d)\nRemote, Paderborn", facts: null }, url, importer);
check("enrich: Firma als Stellendaten (zählt stark in der Erkennung), Website geprüft (Name + Impressum), keine weiteren Abrufe danach",
    result.facts.company === "Lightpower GmbH" && result.personio.offices.length === 2 && result.lines[1] === "Standort: Paderborn" && result.text.includes("\nStandort: Paderborn\n") && result.companyWebsite === "https://www.lightpower.de/"
    && fetched.join() === "https://lightpower.jobs.personio.de/xml?language=de,https://www.lightpower.de/");

const parking = { getHtml: async () => xml, fetch: async target => ({ url: target, text: "Diese Domain kaufen", links: [], html: "<p>Domain zu verkaufen</p>" }) };
const noSite = await PersonioFeed.enrich({ text: "x" }, url, parking);
const other = await PersonioFeed.enrich({ text: "x" }, "https://www.example.de/job/1", importer);
const brokenFeed = await PersonioFeed.enrich({ text: "x" }, url, { getHtml: async () => { throw new Error("weg"); }, fetch: async () => { throw new Error("weg"); } });
check("Fremde Seite (ohne Firmenname/Impressum) nicht übernommen; andere Seiten unverändert; Feed nicht erreichbar: kein Fehler",
    noSite.facts.company === "Lightpower GmbH" && !noSite.companyWebsite && !other.facts && !other.companyWebsite && !brokenFeed.facts && !brokenFeed.companyWebsite);

// Erkennung mit Feed: Firma und Arbeitsort
{
    const { Analyzer } = await import("../js/analysis/Analyzer.js");
    const text = ["Produktspezialist MA Lighting (m/w/d)", "Standort: Paderborn", "Remote, Paderborn", "Deine Aufgaben", "Du berätst Kunden zu MA Lighting und weiteren Marken aus dem Lightpower-Portfolio", "Dein Profil", "Erfahrung in der Veranstaltungstechnik", "Warum wir?", "Intensive Einarbeitung", "Jobs bei", "Impressum"].join("\n");
    const analysed = new Analyzer().analyze(text, { pages: [{ text, url, kind: "main" }], facts: [{ company: "Lightpower GmbH" }] });
    check("Erkennung: Firma aus dem Feed, Arbeitsort Paderborn", analysed.company?.name === "Lightpower GmbH" && analysed.job?.workLocation?.city === "Paderborn");
}

console.log(`${ok} OK, ${fails} Fehler`);
process.exit(fails ? 1 : 0);
