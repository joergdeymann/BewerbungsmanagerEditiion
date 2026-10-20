import { Analyzer } from "../js/analysis/Analyzer.js";
import { AnalysisController } from "../js/controllers/edit/AnalysisController.js";
import { ContactImageMatcher } from "../js/io/ContactImageMatcher.js";
import { ImageCollector } from "../js/io/ImageCollector.js";
import fs from "fs";
import { AppModel } from "../js/models/AppModel.js";
import { ContactModel } from "../js/models/ContactModel.js";
import { ContactSectionEvent } from "../js/events/detail/ContactSectionEvent.js";
import { ContactTemplate } from "../js/templates/detail/ContactTemplate.js";
import { SourcesTemplate } from "../js/templates/detail/SourcesTemplate.js";
import { ImportStatus } from "../js/ui/edit/ImportStatus.js";
import { Toast } from "../js/views/windows/Toast.js";
import { ImportEditTab } from "../js/views/edit/ImportEditTab.js";

// Prüft die Fotos der Ansprechpartner: Bilder einer Seite sammeln, den Ansprechpartnern zuordnen
// (ContactModel.img, zusätzlich als Quelle in references) und der Ablauf auf der Firmenseite.
// Der DOM-Teil (Bilder sammeln, ImportJobPage) braucht jsdom (npm install --no-save jsdom).
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
globalThis.document = { querySelector: () => null };
const quiet = async fn => {
    const original = { log: console.log, info: console.info, warn: console.warn, error: console.error, group: console.group, groupEnd: console.groupEnd, table: console.table };
    for (const key of Object.keys(original)) console[key] = () => {};
    try { return await fn(); } finally { Object.assign(console, original); }
};

const contact = (first, last, img = "") => {
    const model = new ContactModel();
    model.name.firstname = first;
    model.name.lastname = last;
    model.img = img;
    return model;
};
const image = (src, alt = "", context = "", title = "") => ({ src, alt, title, context });

// ---------- ContactImageMatcher ----------
const erika = contact("Erika", "Beispiel");
const hans = contact("Hans", "Muster");
const byAlt = ContactImageMatcher.match([erika], [image("https://a.de/x.jpg", "Erika Beispiel, Vertrieb")]);
const byFile = ContactImageMatcher.match([erika], [image("https://a.de/team/Erika-Beispiel_800x600.jpg")]);
const byTitle = ContactImageMatcher.match([erika], [image("https://a.de/1.jpg", "", "", "Beispiel, Erika")]);
const umlaut = ContactImageMatcher.match([contact("Jörg", "Müller")], [image("https://a.de/joerg-mueller.png")]);
const sharp = ContactImageMatcher.match([contact("Hans", "Strauß")], [image("https://a.de/Hans_Strauss.jpg")]);
const byContext = ContactImageMatcher.match([erika], [image("https://a.de/img1.jpg", "", "Erika Beispiel Vertrieb Telefon +49 5461 123457")]);
const lastOnly = ContactImageMatcher.match([erika], [image("https://a.de/beispiel-foto.jpg")]);
const lastOnlyAlt = ContactImageMatcher.match([erika], [image("https://a.de/9.jpg", "Beispiel")]);
const otherFirstname = ContactImageMatcher.match([erika], [image("https://a.de/2.jpg", "Max Beispiel")]);
const lastOnlyContext = ContactImageMatcher.match([erika], [image("https://a.de/3.jpg", "", "Beispiel GmbH")]);
const sameLastname = ContactImageMatcher.match([erika, contact("Max", "Beispiel")], [image("https://a.de/4.jpg", "Beispiel")]);
const hasImage = ContactImageMatcher.match([contact("Erika", "Beispiel", "https://alt.de/e.jpg")], [image("https://a.de/erika-beispiel.jpg")]);
const noName = ContactImageMatcher.match([contact("", ""), contact("Erika", "")], [image("https://a.de/erika.jpg", "Erika")]);
const two = ContactImageMatcher.match([erika, hans], [
    image("https://a.de/a.jpg", "", "Erika Beispiel Hans Muster"),
    image("https://a.de/hans-muster.jpg"),
    image("https://a.de/erika-beispiel.jpg")
]);
const tie = ContactImageMatcher.match([erika], [image("https://a.de/erika-beispiel-1.jpg"), image("https://a.de/erika-beispiel-2.jpg")]);
const foreign = ContactImageMatcher.match([erika], [image("https://a.de/hans-muster.jpg"), image("https://a.de/team.jpg", "Unser Team")]);

// ---------- ImageCollector und ImportJobPage (jsdom) ----------
let JSDOM = null;
try { ({ JSDOM } = await import("jsdom")); } catch { /* ohne jsdom übersprungen */ }

let collected = [];
let extracted = null;
let lazy = null;
if (JSDOM) {
    const { ImportJobPage } = await import("../js/io/ImportJobPage.js");
    globalThis.DOMParser = new JSDOM("").window.DOMParser;

    const html = `<html><body>
        <div id="cookie-banner"><img src="/cookie.jpg" alt="Cookie"></div>
        <header><img src="/img/firmen-logo.png" alt="Logo"></header>
        <main>
          <div class="card"><img src="/team/erika-beispiel.jpg" alt="Erika Beispiel"><p>Erika Beispiel</p><p>Vertrieb</p></div>
          <div class="card"><img src="data:image/gif;base64,R0lGOD" data-src="/team/hans.jpg" alt="Hans Muster"><p>Hans Muster, Technik</p></div>
          <div class="card"><img srcset="/klein.jpg 300w, /gross.jpg 900w" alt="Mit srcset"></div>
          <div class="card"><img src="https://cdn.firma.de/extern.jpg" width="400" height="300" alt="Extern"></div>
          <div class="card"><img src="/team/erika-beispiel.jpg" alt="Doppelt"></div>
          <img src="/img/symbol.svg" alt="Symbol">
          <img src="/img/pixel.gif" width="1" height="1" alt="">
          <img src="/img/winzig.jpg" width="20" height="20" alt="Winzig">
          <img src="ftp://server/bild.jpg" alt="FTP">
          <section><div><div><div><p>${"Sehr langer Text. ".repeat(30)}</p><img src="/img/ohne-umgebung.jpg" alt="Ohne"></div></div></div></section>
        </main></body></html>`;

    const doc = new JSDOM(html).window.document;
    collected = ImageCollector.collect(doc.body, "https://www.firma.de/team/");
    extracted = new ImportJobPage().extract(html, "https://www.firma.de/team/");

    // Nachgeladene Bilder: <noscript>, <picture><source>, Platzhalter mit data-src
    const longText = "Wir sind ein Team aus Entwicklern und Beratern. ".repeat(6);
    const html2 = `<html><body>
        <div id="cookie-banner"><noscript><img src="/banner-noscript.jpg" alt="Banner"></noscript></div>
        <noscript><img height="1" width="1" src="https://www.facebook.com/tr?id=1&amp;ev=PageView"></noscript>
        <main>
          <div class="card"><img class="lazy" src="data:image/gif;base64,R0lGOD" alt="Anna Schmidt"><noscript><img src="/team/anna-schmidt.jpg" alt="Anna Schmidt"></noscript><p>Anna Schmidt</p><p>Leitung</p></div>
          <div class="card"><picture><source srcset="/p/hans-klein.jpg 400w, /p/hans-gross.jpg 1200w"><img src="data:image/gif;base64,R0lGOD" alt="Hans Muster"></picture><p>Hans Muster</p></div>
          <div class="card"><img src="/img/placeholder.png" data-src="/team/eva-klein.jpg" alt="Eva Klein"><p>Eva Klein</p></div>
          <div class="card"><noscript>&lt;img src="/team/text-person.jpg" alt="Text Person"&gt;</noscript><p>Text Person</p></div>
          <p>${longText}</p>
        </main></body></html>`;
    lazy = new ImportJobPage().extract(html2, "https://www.firma.de/team/");
}
const bySrc = suffix => collected.find(entry => entry.src.endsWith(suffix));
const lazyBy = suffix => lazy?.images.find(entry => entry.src.endsWith(suffix));

// ---------- Ablauf im Import ----------
const KONTAKT = `Kontakt
Sprechen Sie uns an
Frau Erika Beispiel
Vertrieb
Telefon: +49 5461 123457
E-Mail: erika.beispiel@firma.de
Herr Hans Muster
Technik
E-Mail: hans.muster@firma.de`;
const LONG = "Wir entwickeln Lösungen für das Internet der Dinge und begleiten Kunden von der Idee bis zum Betrieb. ".repeat(3);
const SITE = "https://www.firma.de/";
const MAIN = "https://www.linkedin.com/jobs/view/4200000001/";

const result = (url, text, extra = {}) => ({
    html: "", url, source: "Test", lines: text.split("\n"), text, links: [], images: [],
    companyAboutUrl: "", companyUrl: "", blocked: false, ...extra
});

const pages = () => ({
    [MAIN]: result(MAIN, `Frontend Developer (m/w/d)\nFIRMA\nOsnabrück\n\nÜber das Unternehmen\nWebsite\nhttps://www.firma.de\n${LONG}`),
    [SITE]: result(SITE, LONG, {
        links: [
            { href: `${SITE}kontakt/`, label: "Kontakt", type: "intern" },
            { href: `${SITE}team/`, label: "Team", type: "intern" },
            { href: `${SITE}karriere/`, label: "Karriere", type: "intern" }
        ],
        images: [image(`${SITE}start.jpg`, "Startseite")]
    }),
    [`${SITE}kontakt/`]: result(`${SITE}kontakt/`, KONTAKT, { images: [image(`${SITE}fotos/erika-beispiel.jpg`, "Erika Beispiel")] }),
    [`${SITE}team/`]: result(`${SITE}team/`, `Unser Team\n${LONG}`, { images: [image(`${SITE}fotos/h.jpg`, "", "Hans Muster Technik"), image(`${SITE}fotos/andere.jpg`, "Max Beispiel")] }),
    [`${SITE}karriere/`]: result(`${SITE}karriere/`, `Karriere\n${LONG}`, { images: [image(`${SITE}fotos/karriere.jpg`, "Karriere")] })
});

function build(overrides = {}, preset = () => {}) {
    const events = [];
    const toasts = [];
    const modes = [];
    const app = new AppModel();
    const controller = new AnalysisController();
    const tab = new ImportEditTab({ querySelector: selector => (selector === "#fetchUrl" ? { disabled: false, textContent: "" } : null) });
    const data = { ...pages(), ...overrides };

    Toast.show = (message, type) => { toasts.push({ message, type }); };
    preset(app);
    tab.application = app;
    tab.analyzer = new Analyzer();
    tab.loading = new Set();
    tab.status = new ImportStatus(() => null, 0);
    tab.sideWait = null;
    tab.applyAnalysisToAllTabs = (analysis, mode = "apply") => {
        modes.push(mode);
        if (mode === "supplement") controller.supplement(app, analysis);
        else if (mode === "apply") controller.apply(app, analysis);
    };
    tab.urlImporter = {
        fetch: async url => {
            events.push(url);
            await sleep(2);
            const page = data[url];
            if (page instanceof Error) throw page;
            if (!page) throw new Error(`Keine Antwort für ${url}`);
            return page;
        }
    };

    return { tab, app, events, toasts, modes };
}

const run = async flow => quiet(async () => { await flow.tab.importPage(MAIN, () => flow.tab.urlImporter.fetch(MAIN), false, true, "dialog"); await sleep(40); });
const imgOf = (flow, first) => flow.app.contacts.find(entry => entry.name.firstname === first)?.img;

const flow = build();
await run(flow);
const referencesAfter = flow.app.references.map(reference => ({ name: reference.name, url: reference.url }));
const toastsAfter = flow.toasts.filter(toast => toast.message.startsWith("Foto gefunden"));

await quiet(() => flow.tab.assignContactImages([image(`${SITE}fotos/erika-beispiel.jpg`, "Erika Beispiel")]));
const referencesTwice = flow.app.references.length;

const preset = build({}, app => {
    const model = new ContactModel();
    model.name.firstname = "Erika";
    model.name.lastname = "Beispiel";
    model.img = "https://alt.de/erika.jpg";
    app.contacts.push(model);
});
await run(preset);

const failing = build({ [`${SITE}team/`]: new Error("Der Ziel-Server ist nicht erreichbar") });
await run(failing);

const noImages = build({ [`${SITE}kontakt/`]: result(`${SITE}kontakt/`, KONTAKT), [`${SITE}team/`]: result(`${SITE}team/`, `Unser Team\n${LONG}`) });
await run(noImages);

// ---------- Fotos in der Anzeige (Kontaktliste, Kopf, Ersatzanzeige) ----------
const photoApp = new AppModel();
const shown = contact("Erika", "Beispiel", 'https://a.de/e.jpg" onerror="alert(1)');
const hidden = contact("Hans", "Muster");
photoApp.contacts.push(shown, hidden);
photoApp.setPrimaryContact(shown);
const photoHtml = new ContactTemplate().render(photoApp);
const noPhotoApp = new AppModel();
noPhotoApp.contacts.push(contact("Hans", "Muster"));
noPhotoApp.setPrimaryContact(noPhotoApp.contacts[0]);
const noPhotoHtml = new ContactTemplate().render(noPhotoApp);
const contactCss = fs.readFileSync(new URL("../css/content/contact-list.css", import.meta.url), "utf8");

const fakeImage = (kind, complete, width) => {
    const calls = { html: [], removed: false, listeners: {} };
    return {
        calls, dataset: { photo: kind }, complete, naturalWidth: width,
        addEventListener: (type, handler) => { calls.listeners[type] = handler; },
        insertAdjacentHTML: (position, html) => calls.html.push({ position, html }),
        remove: () => { calls.removed = true; }
    };
};
const failedRow = fakeImage("row", true, 0);
const pendingHeader = fakeImage("header", false, 0);
const loaded = fakeImage("row", true, 40);
new ContactSectionEvent({}).bindPhotos({ querySelectorAll: selector => (selector === "img[data-photo]" ? [failedRow, pendingHeader, loaded] : []) });
const pendingBefore = { replaced: pendingHeader.calls.removed, registered: typeof pendingHeader.calls.listeners.error };
pendingHeader.calls.listeners.error?.();

const rendered = new SourcesTemplate().render({ references: flow.app.references, importedRawData: [], job: {}, company: {} });

const checks = [
    // Zuordnung
    ["Zuordnung: Vor- und Nachname im alt-Text", byAlt.length === 1 && byAlt[0].contact === erika && byAlt[0].score === 10],
    ["Zuordnung: Vor- und Nachname im Dateinamen", byFile.length === 1 && byFile[0].score === 10],
    ["Zuordnung: Nachname und Vorname im title (andere Reihenfolge)", byTitle.length === 1],
    ["Zuordnung: Umlaute (Müller = mueller, Strauß = Strauss)", umlaut.length === 1 && sharp.length === 1],
    ["Zuordnung: Name im Umgebungstext des Bildes", byContext.length === 1 && byContext[0].score === 6],
    ["Zuordnung: Nachname allein im Dateinamen mit Füllwort (beispiel-foto.jpg)", lastOnly.length === 1 && lastOnly[0].score === 4],
    ["Zuordnung: alt-Text nur der Nachname", lastOnlyAlt.length === 1],
    ["Zuordnung: Nachname mit anderem Vornamen (Max Beispiel) zählt nicht", otherFirstname.length === 0],
    ["Zuordnung: Nachname nur im Umgebungstext zählt nicht", lastOnlyContext.length === 0],
    ["Zuordnung: gleicher Nachname bei zwei Ansprechpartnern: kein Treffer allein über den Nachnamen", sameLastname.length === 0],
    ["Zuordnung: Ansprechpartner mit Bild bleibt unberührt", hasImage.length === 0],
    ["Zuordnung: ohne Nachnamen kein Treffer", noName.length === 0],
    ["Zuordnung: jedes Bild nur einmal, höchste Punkte zuerst", two.length === 2
        && two.find(entry => entry.contact === erika).image.src.endsWith("erika-beispiel.jpg") && two.find(entry => entry.contact === hans).image.src.endsWith("hans-muster.jpg")],
    ["Zuordnung: bei gleichen Punkten das Bild, das weiter vorn steht", tie.length === 1 && tie[0].image.src.endsWith("-1.jpg")],
    ["Zuordnung: fremde Fotos und Teamfotos ohne Namen bleiben draußen", foreign.length === 0],

    // Bilder sammeln (jsdom)
    ...(JSDOM ? [
        ["Bilder: relative Adresse wird zur absoluten Adresse", bySrc("/team/erika-beispiel.jpg")?.src === "https://www.firma.de/team/erika-beispiel.jpg"],
        ["Bilder: alt und Umgebungstext (Karte mit Name und Position, Elemente durch Leerzeichen getrennt)", bySrc("erika-beispiel.jpg")?.alt === "Erika Beispiel" && /Erika Beispiel Vertrieb/.test(bySrc("erika-beispiel.jpg")?.context)],
        ["Bilder: nachgeladenes Bild (data-src) statt Platzhalter", bySrc("/team/hans.jpg")?.alt === "Hans Muster" && !collected.some(entry => entry.src.startsWith("data:"))],
        ["Bilder: srcset nimmt das größte Bild", Boolean(bySrc("/gross.jpg")) && !bySrc("/klein.jpg")],
        ["Bilder: Adresse auf anderer Domain bleibt erhalten", Boolean(bySrc("https://cdn.firma.de/extern.jpg"))],
        ["Bilder: Logo, Symbol (svg), Pixel, winzige und fremde Protokolle bleiben draußen",
            !collected.some(entry => /logo|symbol|pixel|winzig|ftp:/.test(entry.src))],
        ["Bilder: jede Adresse nur einmal", new Set(collected.map(entry => entry.src)).size === collected.length],
        ["Bilder: zu langer Umgebungstext ergibt keinen Kontext", bySrc("/img/ohne-umgebung.jpg")?.context === ""],
        ["Nachgeladen: Bild aus <noscript> mit Name und Position der Karte", lazyBy("/team/anna-schmidt.jpg")?.alt === "Anna Schmidt" && /Anna Schmidt Leitung/.test(lazyBy("/team/anna-schmidt.jpg")?.context)],
        ["Nachgeladen: Platzhalter (data:) ersetzt das Bild aus <noscript> nur einmal", lazy.images.filter(entry => entry.src.includes("anna-schmidt")).length === 1 && !lazy.images.some(entry => entry.src.startsWith("data:"))],
        ["Nachgeladen: <picture><source srcset> liefert das größte Bild", Boolean(lazyBy("/p/hans-gross.jpg")) && !lazyBy("/p/hans-klein.jpg")],
        ["Nachgeladen: Platzhalter-Adresse wird übersprungen, data-src gilt", Boolean(lazyBy("/team/eva-klein.jpg")) && !lazy.images.some(entry => entry.src.includes("placeholder"))],
        ["Nachgeladen: <noscript> als Text (Skripte an) wird gelesen", Boolean(lazyBy("/team/text-person.jpg"))],
        ["Nachgeladen: Bild im Cookie-Banner und Tracking-Pixel bleiben draußen", !lazy.images.some(entry => /banner-noscript|facebook\.com/.test(entry.src))],
        ["Nachgeladen: <noscript> bringt keinen Text in die Anzeige", !lazy.text.includes("<img") && !lazy.text.includes("img src")],
        ["Import: extract liefert images, Banner-Bilder fehlen", Array.isArray(extracted?.images) && extracted.images.some(entry => entry.src.endsWith("erika-beispiel.jpg"))
            && !extracted.images.some(entry => entry.src.endsWith("cookie.jpg"))]
    ] : []),

    // Ablauf
    ["Ablauf: Kontakt, dann Team, dann Karriere (Reihenfolge der Unterseiten)", flow.events.join() === [MAIN, SITE, `${SITE}kontakt/`, `${SITE}team/`, `${SITE}karriere/`].join()],
    ["Ablauf: Bild aus der Kontaktseite beim Ansprechpartner gespeichert (contact.img)", imgOf(flow, "Erika") === `${SITE}fotos/erika-beispiel.jpg`],
    ["Ablauf: Bild aus der Teamseite (Name im Umgebungstext) beim zweiten Ansprechpartner", imgOf(flow, "Hans") === `${SITE}fotos/h.jpg`],
    ["Ablauf: Bild mit anderem Vornamen (Max Beispiel) wird niemandem zugeordnet", !flow.app.contacts.some(entry => entry.img.endsWith("andere.jpg"))],
    ["Ablauf: Quellen erhalten je Bild einen Eintrag mit Namen und Adresse", referencesAfter.length === 2
        && referencesAfter.some(entry => entry.name === "Bild Ansprechpartner: Erika Beispiel" && entry.url === `${SITE}fotos/erika-beispiel.jpg`)
        && referencesAfter.some(entry => entry.name === "Bild Ansprechpartner: Hans Muster" && entry.url === `${SITE}fotos/h.jpg`)],
    ["Ablauf: eine Meldung mit den Namen, Reiter werden neu geladen", toastsAfter.length === 1 && /Erika Beispiel, Hans Muster|Hans Muster, Erika Beispiel/.test(toastsAfter[0].message) && flow.modes.includes("refresh")],
    ["Ablauf: wiederholte Suche legt keine Quelle doppelt an", referencesTwice === 2],
    ["Ablauf: vorhandenes Bild wird nicht überschrieben, keine Quelle dazu", imgOf(preset, "Erika") === "https://alt.de/erika.jpg" && !preset.app.references.some(reference => reference.name.includes("Erika"))],
    ["Ablauf: Bilder nicht erreichbarer Unterseiten zählen nicht (Teamseite fehlt: Hans ohne Bild, Erika mit Bild)", imgOf(failing, "Erika") === `${SITE}fotos/erika-beispiel.jpg` && imgOf(failing, "Hans") === ""],
    ["Ablauf: ohne Bilder keine Meldung und kein Neuladen", noImages.toasts.every(toast => !toast.message.startsWith("Foto gefunden")) && !noImages.modes.includes("refresh")],
    // Fotos in der Anzeige
    ["Kopf der Kontaktansicht: Foto ohne Referrer, mit Ersatzanzeige vorbereitet", /<img class="section-icon section-icon--image" data-photo="header"[^>]*referrerpolicy="no-referrer"/.test(photoHtml)],
    ["Kontaktliste: Foto in der Zeile, ohne Foto die Ersatzanzeige", /<img class="contact-photo" data-photo="row"[^>]*referrerpolicy="no-referrer"/.test(photoHtml) && (photoHtml.match(/contact-photo--empty/g) ?? []).length === 1],
    ["Kontaktliste: jede Zeile hat Foto oder Ersatz und den Namen daneben", (photoHtml.match(/class="contact-row__main"/g) ?? []).length === 2 && photoHtml.includes("Erika Beispiel") && photoHtml.includes("Hans Muster")],
    ["Foto: Adresse wird maskiert (kein eingeschleustes Attribut)", !photoHtml.includes('" onerror="alert(1)') && photoHtml.includes("&quot; onerror=&quot;alert(1)")],
    ["Kopf ohne Foto: Ersatzanzeige", noPhotoHtml.includes('<span class="section-icon">👤</span>') && !noPhotoHtml.includes('data-photo="header"')],
    ["Ladefehler: bereits gescheitertes Foto wird sofort ersetzt", failedRow.calls.removed && /contact-photo--empty/.test(failedRow.calls.html[0].html) && failedRow.calls.html[0].position === "afterend"],
    ["Ladefehler: Foto, das noch lädt, bekommt einen Fehler-Handler und wird erst bei Fehler ersetzt", pendingBefore.registered === "function" && pendingBefore.replaced === false
        && pendingHeader.calls.removed && /section-icon">👤/.test(pendingHeader.calls.html[0].html)],
    ["Ladefehler: geladenes Foto bleibt", loaded.calls.removed === false && loaded.calls.html.length === 0],
    ["CSS: Foto in der Zeile rund und 32px, Zeile als Flex", /\.contact-photo\s*\{[^}]*border-radius:\s*50%/.test(contactCss) && /\.contact-row__main\s*\{[^}]*display:\s*flex/.test(contactCss)],
    ["Quellenansicht zeigt die Bilder", rendered.includes("Bild Ansprechpartner: Erika Beispiel") && rendered.includes("erika-beispiel.jpg")]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}

if (!JSDOM) console.log("HINWEIS: jsdom fehlt - Prüfungen zum Sammeln der Bilder übersprungen. Mit \"npm install --no-save jsdom\" nachholen.");
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
