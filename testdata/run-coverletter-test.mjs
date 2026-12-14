// testdata/run-coverletter-test.mjs
// Prüft den Anschreiben-Generator ohne Browser: Auftrag an die KI (Regeln, Anrede, Texte, Kürzen), Auswertung der
// Antwort (Betreff, Grußformel weg, Markdown), HTML -> Absätze, Brief-PDF (Aufbau, Unterschrift, mehrere Seiten)
// und die Server-Route /api/ai (eigener Schlüssel, Dienst nur mit bezahlter Laufzeit, Monatslimit, Fehler).
// Aufruf: node testdata/run-coverletter-test.mjs
import { CoverLetterPrompt } from "../js/ui/coverletter/CoverLetterPrompt.js";
import { CoverLetterHtml } from "../js/ui/coverletter/CoverLetterHtml.js";
import { LetterPdf } from "../js/ui/coverletter/LetterPdf.js";
import { ProfileModel } from "../js/models/ProfileModel.js";
import { ApplicationModel } from "../js/models/ApplicationModel.js";
import { AiHandler } from "../server/ai/AiHandler.js";

let passed = 0;
let failed = 0;
const check = (name, ok) => { if (ok) passed++; else { failed++; console.log(`FEHLER: ${name}`); } };

// ---------- Auftrag ----------
const app = {
    job: { title: "Sachbearbeiter Einkauf", referenceNumber: "EK-42", tasks: ["Angebote vergleichen", "Lieferanten betreuen"], contactId: "c2" },
    company: { name: "Muster GmbH", description: "Familienunternehmen seit 1950." },
    contacts: [
        { id: "c1", name: { salutation: "Herr", lastname: "Meier" } },
        { id: "c2", name: { salutation: "Frau", title: "Dr.", firstname: "Anna", lastname: "Schulz" } }
    ],
    qualifications: { required: { tags: ["SAP"], content: ["Kaufmännische Ausbildung"] }, preferred: { tags: [], content: ["Englisch"] }, personal: { tags: [], content: [] } },
    importedRawData: [
        { content: "<h1>Wir suchen</h1><p>Sachbearbeiter&nbsp;Einkauf</p><script>x()</script>", supplement: false },
        { content: "Impressum ...", supplement: true }
    ]
};
const texts = CoverLetterPrompt.companyTexts(app);
check("Vorschläge: Anzeige, Anforderungen, Aufgaben, Firma", texts.map(entry => entry.title).join("|") === "Stellenanzeige|Anforderungen|Aufgaben|Über die Firma");
check("Anzeige ohne HTML und Skript", texts[0].text.includes("Sachbearbeiter Einkauf") && !texts[0].text.includes("<") && !texts[0].text.includes("x()"));
check("Ergänzende Seiten nicht vorgeschlagen", !texts.some(entry => entry.text.includes("Impressum")));
check("Vorschläge sind auto", texts.every(entry => entry.auto && entry.on));
check("Anforderungen mit Muss/Wünschenswert", texts[1].text.includes("Muss:") && texts[1].text.includes("- SAP") && texts[1].text.includes("Wünschenswert:"));

check("Anrede: Ansprechpartner der Stelle (Frau Dr.)", CoverLetterPrompt.salutation(CoverLetterPrompt.contact(app)) === "Sehr geehrte Frau Dr. Schulz,");
check("Anrede Herr", CoverLetterPrompt.salutation({ name: { salutation: "Herr", lastname: "Meier" } }) === "Sehr geehrter Herr Meier,");
check("Anrede ohne Kontakt", CoverLetterPrompt.salutation(null) === "Sehr geehrte Damen und Herren,");

const profile = new ProfileModel();
profile.firstname = "Max";
profile.lastname = "Muster";
profile.street = "Hauptstraße 1";
profile.zip = "49716";
profile.city = "Meppen";
profile.documentTexts = [{ id: "d1", title: "Lebenslauf", text: "Kaufmann im Einzelhandel, 5 Jahre Einkauf." }];
texts[3].on = false;
const task = CoverLetterPrompt.build({ app, profile, companyTexts: texts, documentTexts: profile.documentTexts, wish: "Teamarbeit betonen" });
check("System: Regeln übernommen", task.system.includes("- Verwende durchgehend die Sie-Form."));
check("System: Form mit Betreff und Anrede", task.system.includes("Betreff: ") && task.system.includes("Sehr geehrte Frau Dr. Schulz,"));
check("System: Kennziffer im Betreff", task.system.includes("Kennziffer"));
check("Prompt: Stelle, Texte, Unterlagen, Wunsch", task.prompt.includes("Stelle: Sachbearbeiter Einkauf") && task.prompt.includes("## Lebenslauf") && task.prompt.includes("Teamarbeit betonen"));
check("Prompt: abgewählter Text fehlt", !task.prompt.includes("Familienunternehmen"));
check("Prompt: keine Anschrift des Bewerbers", !task.full.includes("Hauptstraße") && !task.full.includes("49716"));
check("Prompt: full = system + prompt", task.full.startsWith(task.system) && task.full.endsWith(task.prompt));
const long = CoverLetterPrompt.build({ app, profile, companyTexts: [{ title: "Lang", text: "x".repeat(20000) }], documentTexts: [] });
check("Langer Text gekürzt", long.truncated && long.prompt.includes("[... gekürzt]") && long.prompt.length < 20000);
const revise = CoverLetterPrompt.build({ app, profile, companyTexts: [], documentTexts: [], current: "Alter Text" });
check("Überarbeiten: bisheriger Entwurf im Auftrag", revise.prompt.includes("Bisheriger Entwurf") && revise.prompt.includes("Alter Text"));

// ---------- Antwort auswerten ----------
const answer = [
    "Gerne! Hier ist Ihr Anschreiben:",
    "",
    "**Betreff: Bewerbung als Sachbearbeiter Einkauf (EK-42)**",
    "",
    "Sehr geehrte Frau Dr. Schulz,",
    "",
    "seit fünf Jahren kaufe ich **erfolgreich** ein.",
    "Das passt zu Ihnen.",
    "",
    "- Verhandlungsgeschick",
    "- SAP MM",
    "",
    "Ich freue mich auf ein *Gespräch* & Ihre Antwort <3.",
    "",
    "Mit freundlichen Grüßen",
    "Max Muster"
].join("\n");
const parsed = CoverLetterHtml.fromAnswer(answer);
check("Betreff erkannt, ohne Markdown", parsed.subject === "Bewerbung als Sachbearbeiter Einkauf (EK-42)");
check("Text vor dem Betreff entfernt", !parsed.html.includes("Gerne"));
check("Grußformel und Name entfernt", !parsed.html.includes("Grüßen") && !parsed.html.includes("Max Muster"));
check("Absätze, fett, Liste", parsed.html.startsWith("<p>Sehr geehrte Frau Dr. Schulz,</p><p>seit fünf Jahren kaufe ich <strong>erfolgreich</strong> ein. Das passt zu Ihnen.</p><ul><li>Verhandlungsgeschick</li><li>SAP MM</li></ul>"));
check("Kursiv und maskiert", parsed.html.includes("<em>Gespräch</em> &amp; Ihre Antwort &lt;3."));
check("Codeblock entfernt", CoverLetterHtml.fromAnswer("```\nBetreff: X\n\nHallo\n```").html === "<p>Hallo</p>");
check("Leere Antwort", CoverLetterHtml.fromAnswer("  ").html === "");

// Anschreiben und E-Mail in einer Antwort
const withEmailTask = CoverLetterPrompt.build({ app, profile, companyTexts: texts, documentTexts: [], withEmail: true, current: "Alt", currentEmail: "Alte Mail" });
check("E-Mail: Form im Auftrag (Trennzeile, Anhang, keine Grußformel)", withEmailTask.system.includes(CoverLetterPrompt.EMAIL_MARKER) && withEmailTask.system.includes("im Anhang") && withEmailTask.prompt.includes("danach die E-Mail"));
check("E-Mail: bisherige Mail zum Überarbeiten", withEmailTask.prompt.includes("Bisherige E-Mail") && withEmailTask.prompt.includes("Alte Mail"));
check("Ohne E-Mail: keine Trennzeile im Auftrag", !task.system.includes(CoverLetterPrompt.EMAIL_MARKER));
const both = CoverLetterHtml.fromAnswer([
    "Betreff: Bewerbung als Sachbearbeiter Einkauf",
    "",
    "Sehr geehrte Frau Dr. Schulz,",
    "",
    "erster Absatz.",
    "",
    "**=== E-MAIL ===**",
    "Betreff: Bewerbung Sachbearbeiter Einkauf (EK-42)",
    "",
    "Sehr geehrte Frau Dr. Schulz,",
    "",
    "anbei sende ich Ihnen meine **Unterlagen**.",
    "",
    "Mit freundlichen Grüßen",
    "Max"
].join("\n"));
check("E-Mail: Anschreiben endet vor der Trennzeile", both.html === "<p>Sehr geehrte Frau Dr. Schulz,</p><p>erster Absatz.</p>" && both.subject === "Bewerbung als Sachbearbeiter Einkauf");
check("E-Mail: Betreff und Text, ohne Gruß und Markdown", both.email?.subject === "Bewerbung Sachbearbeiter Einkauf (EK-42)" && both.email.text === "Sehr geehrte Frau Dr. Schulz,\n\nanbei sende ich Ihnen meine Unterlagen.");
check("Ohne E-Mail-Teil: email = null", parsed.email === null);

const blocks = CoverLetterHtml.toBlocks(parsed.html);
check("Blöcke: 4 Absätze + 2 Listenpunkte", blocks.length === 5 && blocks.filter(block => block.type === "li").length === 2);
check("Blöcke: fett erhalten", blocks[1].runs.some(run => run.bold && run.text === "erfolgreich"));
check("Blöcke: Zeichen dekodiert", blocks[4].runs.map(run => run.text).join("").includes("& Ihre Antwort <3."));
check("Klartext", CoverLetterHtml.toText(parsed.html).includes("- SAP MM"));

// ---------- PDF ----------
const wrap = LetterPdf.wrapRuns([{ text: "Ein " }, { text: "fettes", bold: true }, { text: " Wort und noch viel mehr Text" }], 11, 80);
check("Umbruch mit gemischter Schrift", wrap.length > 1 && wrap.flat().some(word => word.bold && word.text === "fettes"));
check("WinAnsi: Umlaute, €, Klammern", LetterPdf.encode("Grüße (€)") === "Gr\xfc\xdfe \\(\x80\\)");

// kleinstes gültiges JPEG-Kopfstück (SOF0 mit 40x20, 3 Komponenten)
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x14, 0x00, 0x28, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]);
check("JPEG-Größe gelesen", JSON.stringify(LetterPdf.jpegInfo(jpeg)) === JSON.stringify({ height: 20, width: 40, components: 3 }));
const dataUrl = `data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}`;

const letter = {
    sender: { name: "Max Muster", street: "Hauptstraße 1", cityLine: "49716 Meppen", phone: "0123", email: "max@example.de" },
    recipient: ["Muster GmbH", "Frau Dr. Anna Schulz", "Industriestraße 5", "12345 Musterstadt"],
    dateLine: "Meppen, 14.12.2026",
    subject: parsed.subject,
    blocks,
    signatureImage: dataUrl,
    attachments: "Lebenslauf, Zeugnisse"
};
const pdf = new LetterPdf().build(letter);
const bytes = pdf.toBytes({ title: "Anschreiben", author: "Max Muster" });
const raw = Buffer.from(bytes).toString("latin1");
check("PDF-Kopf und Ende", raw.startsWith("%PDF-1.4") && raw.trimEnd().endsWith("%%EOF"));
check("PDF: eine Seite, Bild eingebunden", raw.includes("/Count 1") && raw.includes("/Subtype /Image /Width 40 /Height 20") && raw.includes("/Im1 Do"));
check("PDF: Fett und Kursiv als Schrift", raw.includes("/Helvetica-Bold") && raw.includes("/Helvetica-Oblique") && raw.includes("/F2 "));
check("PDF: Betreff, Datum, Gruß, Anlagen", raw.includes("(Meppen, 14.12.2026)") && raw.includes("(Mit freundlichen Gr\xfc\xdfen)") && raw.includes("(Anlagen)"));
const xrefAt = Number(/startxref\n(\d+)/.exec(raw)[1]);
check("PDF: xref-Verweis stimmt", raw.slice(xrefAt, xrefAt + 4) === "xref");
const offsets = [...raw.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map(match => Number(match[1]));
check("PDF: alle Objekt-Offsets stimmen", offsets.every((offset, index) => raw.slice(offset).startsWith(`${index + 1} 0 obj`)));

const many = { ...letter, signatureImage: "", blocks: Array.from({ length: 40 }, (_, index) => ({ type: "p", runs: [{ text: `Absatz ${index} mit etwas mehr Text, damit er über zwei Zeilen geht und die Seite sicher voll wird.` }] })) };
const multi = Buffer.from(new LetterPdf().build(many).toBytes()).toString("latin1");
check("PDF: langer Text auf mehreren Seiten mit Seitenzahl", /\/Count [2-9]/.test(multi) && multi.includes("(Seite 2)") && !multi.includes("/Im1"));

// ---------- Modelle ----------
check("Profil: fehlende Angaben", new ProfileModel().missing().join(",") === "Name,Straße,PLZ und Ort" && profile.missing().length === 0);
const copy = new ProfileModel();
copy.data = profile.data;
check("Profil: Daten hin und zurück", copy.name === "Max Muster" && copy.documentTexts[0].title === "Lebenslauf" && copy.rules === ProfileModel.DEFAULT_RULES);
const application = new ApplicationModel();
application.data = { coverLetterDraft: { html: "<p>x</p>", companyTexts: [] } };
const draftData = application.data.coverLetterDraft;
draftData.html = "geändert";
check("Bewerbung: Entwurf gespeichert und kopiert", application.coverLetterDraft.html === "<p>x</p>");

// ---------- Server /api/ai ----------
const accounts = new Map([
    ["rich", { id: "rich", aiCredit: { balanceCents: 12, history: [] } }],
    ["poor", { id: "poor" }]
]);
const store = {
    async update(id, change) {
        // wie JsonFileStore: Fehler in change -> nichts gespeichert
        const copy = structuredClone(accounts.get(id));
        const result = await change(copy);
        accounts.set(id, copy);
        return result;
    }
};
const calls = [];
let reply = { status: 200, body: { choices: [{ message: { content: "Betreff: Test\n\nHallo" } }] } };
const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    return { status: reply.status, ok: reply.status < 300, json: async () => reply.body };
};
const now = () => Date.parse("2026-12-14T12:00:00Z");
const env = { AI_API_KEY: "service-key-123456789", AI_PRICE_CENTS: "5", APP_URL: "https://bm.example.de" };
const handler = new AiHandler({ accounts: store, env, fetch: fakeFetch, now, limiter: { allow: () => true } });

const makeReq = (body, { account = null, key = "" } = {}) => {
    const text = JSON.stringify(body);
    return {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost:3000", ...(key ? { "x-ai-key": key } : {}) },
        socket: { remoteAddress: "127.0.0.1" },
        account,
        async *[Symbol.asyncIterator]() { yield Buffer.from(text); }
    };
};
const call = async (req, path = "/api/ai/cover-letter", method = "POST", target = handler) => {
    const res = { status: 0, body: null, headersSent: false, writeHead(status) { this.status = status; this.headersSent = true; }, end(data) { this.body = JSON.parse(data); } };
    await target.handle(req, res, path, method);
    return res;
};

let res = await call(makeReq({ mode: "own", system: "S", prompt: "P" }, { key: "my-own-key-abcdefgh" }));
check("Mistral eigener Schlüssel: Antwort", res.status === 200 && res.body.text.startsWith("Betreff: Test"));
check("Mistral: Adresse und Bearer", calls[0].url === "https://api.mistral.ai/v1/chat/completions" && calls[0].options.headers.Authorization === "Bearer my-own-key-abcdefgh");
const sent = JSON.parse(calls[0].options.body);
check("Anfrage: Modell, System, Prompt", sent.model === "mistral-small-latest" && sent.messages[0].content === "S" && sent.messages[1].content === "P");
res = await call(makeReq({ mode: "own", system: "S", prompt: "P" }));
check("Eigener Schlüssel fehlt -> 400", res.status === 400 && calls.length === 1);

res = await call(makeReq({ mode: "openrouter", system: "S", prompt: "P" }, { key: "sk-or-v1-abcdefghijkl" }));
const orCall = calls.at(-1);
check("OpenRouter: Adresse, Standardmodell openrouter/free", res.status === 200 && orCall.url === "https://openrouter.ai/api/v1/chat/completions" && JSON.parse(orCall.options.body).model === "openrouter/free");
check("OpenRouter: App-Kennung, kein Dienst-Schlüssel", orCall.options.headers["X-Title"] === "Bewerbungsmanager" && orCall.options.headers.Authorization === "Bearer sk-or-v1-abcdefghijkl");
res = await call(makeReq({ mode: "openrouter", system: "S", prompt: "P", model: "meta-llama/llama-3.3-70b-instruct:free" }, { key: "sk-or-v1-abcdefghijkl" }));
check("OpenRouter: freies Modell wählbar", res.status === 200 && JSON.parse(calls.at(-1).options.body).model === "meta-llama/llama-3.3-70b-instruct:free");
const before = calls.length;
res = await call(makeReq({ mode: "openrouter", system: "S", prompt: "P", model: "openai/gpt-5" }, { key: "sk-or-v1-abcdefghijkl" }));
check("OpenRouter: kostenpflichtiges Modell abgelehnt", res.status === 400 && calls.length === before);
reply = { status: 429, body: {} };
res = await call(makeReq({ mode: "openrouter", system: "S", prompt: "P" }, { key: "sk-or-v1-abcdefghijkl" }));
check("OpenRouter: Limit verständlich gemeldet", res.status === 429 && res.body.error.includes("50 je Tag"));
reply = { status: 200, body: { choices: [{ message: { content: "Betreff: Test\n\nHallo" } }] } };

res = await call(makeReq({ mode: "service", system: "S", prompt: "P" }));
check("Dienst ohne Anmeldung -> 401", res.status === 401);
res = await call(makeReq({ mode: "service", system: "S", prompt: "P" }, { account: accounts.get("poor") }));
check("Dienst ohne Guthaben -> 402, nichts abgebucht", res.status === 402 && res.body.error.includes("aufladen") && !accounts.get("poor").aiCredit);
res = await call(makeReq({ mode: "service", system: "S", prompt: "P" }, { account: accounts.get("rich") }));
check("Dienst mit Guthaben: Antwort, 5 Cent abgebucht", res.status === 200 && res.body.balanceCents === 7 && accounts.get("rich").aiCredit.balanceCents === 7);
check("Dienst: Schlüssel des Betreibers", calls.at(-1).options.headers.Authorization === "Bearer service-key-123456789");
check("Guthaben-Verlauf: Abbuchung", accounts.get("rich").aiCredit.history[0].type === "use" && accounts.get("rich").aiCredit.history[0].cents === -5);
reply = { status: 500, body: {} };
res = await call(makeReq({ mode: "service", system: "S", prompt: "P" }, { account: accounts.get("rich") }));
check("KI-Fehler: Betrag zurückgebucht", res.status === 502 && accounts.get("rich").aiCredit.balanceCents === 7 && accounts.get("rich").aiCredit.history[0].type === "return");
reply = { status: 200, body: { choices: [{ message: { content: "ok" } }] } };
await call(makeReq({ mode: "service", system: "S", prompt: "P" }, { account: accounts.get("rich") }));
res = await call(makeReq({ mode: "service", system: "S", prompt: "P" }, { account: accounts.get("rich") }));
check("Guthaben 2 Cent reicht nicht -> 402", res.status === 402 && accounts.get("rich").aiCredit.balanceCents === 2);
const status = await call({ ...makeReq({}), method: "GET", account: accounts.get("rich") }, "/api/ai/status", "GET");
check("Status: Guthaben, Preis, Anzahl", status.body.serviceAvailable && status.body.balanceCents === 2 && status.body.priceCents === 5 && status.body.letters === 0);
const credit = await call({ ...makeReq({}), method: "GET", account: accounts.get("rich") }, "/api/ai/credit", "GET");
check("Guthaben-Verlauf abrufbar", credit.status === 200 && credit.body.history.length === 4);
const anonymous = await call({ ...makeReq({}), method: "GET" }, "/api/ai/credit", "GET");
check("Guthaben ohne Anmeldung -> 401", anonymous.status === 401);

reply = { status: 401, body: {} };
res = await call(makeReq({ mode: "own", system: "S", prompt: "P" }, { key: "wrong-key-abcdefghij" }));
check("Schlüssel abgelehnt -> verständliche Meldung", res.status === 400 && res.body.error.includes("abgelehnt"));
reply = { status: 200, body: { choices: [{ message: { content: "" } }] } };
res = await call(makeReq({ mode: "own", system: "S", prompt: "P" }, { key: "my-own-key-abcdefgh" }));
check("Leere Antwort -> 502", res.status === 502);
res = await call(makeReq({ mode: "own", system: "S", prompt: "x".repeat(70000) }, { key: "my-own-key-abcdefgh" }));
check("Zu langer Auftrag -> 413", res.status === 413);
const foreign = makeReq({ mode: "own", system: "S", prompt: "P" }, { key: "my-own-key-abcdefgh" });
foreign.headers["sec-fetch-site"] = "cross-site";
res = await call(foreign);
check("Fremde Herkunft -> 403", res.status === 403);
const limited = new AiHandler({ accounts: store, env, fetch: fakeFetch, now });
let lastStatus = 0;
for (let i = 0; i < 11; i++) lastStatus = (await call(makeReq({ mode: "own", system: "S", prompt: "P" }), undefined, undefined, limited)).status;
check("Begrenzung je IP: 11. Anfrage -> 429", lastStatus === 429);
const noKey = await call(makeReq({ mode: "service", system: "S", prompt: "P" }, { account: accounts.get("rich") }), undefined, undefined, new AiHandler({ accounts: store, env: {}, fetch: fakeFetch, now }));
check("Dienst nicht eingerichtet -> 503", noKey.status === 503);

// ---------- Vorlagen ----------
const fresh = new ProfileModel();
check("Vorlagen: zwei Standardvorlagen, erste aktiv", fresh.templates.length === 2 && fresh.activeTemplate.layout === "din" && fresh.rules === ProfileModel.DEFAULT_RULES);
const migrated = new ProfileModel();
migrated.data = { rules: "Nur eine Regel" };
check("Vorlagen: alte Regelliste übernommen", migrated.activeTemplate.rules === "Nur eine Regel" && migrated.templates.length === 2);
const custom = new ProfileModel();
custom.data = { templates: [{ id: "a", name: "Kurz", rules: "Kurz!", layout: "compact", fontSize: 10, accent: "green", closing: "Viele Grüße" }, { id: "b", name: "X", layout: "unbekannt", fontSize: 99 }], activeTemplateId: "a" };
check("Vorlagen: Werte übernommen", custom.activeTemplate.name === "Kurz" && custom.rules === "Kurz!" && custom.activeTemplate.closing === "Viele Grüße");
check("Vorlagen: ungültige Werte -> Standard", custom.templates[1].layout === "din" && custom.templates[1].fontSize === 11 && custom.templates[1].accent === "blue");
const roundTrip = new ProfileModel();
roundTrip.data = custom.data;
check("Vorlagen: hin und zurück", roundTrip.activeTemplateId === "a" && roundTrip.templates.length === 2);
const badActive = new ProfileModel();
badActive.data = { templates: custom.data.templates, activeTemplateId: "gibt-es-nicht" };
check("Vorlagen: fehlende aktive -> erste", badActive.activeTemplate.id === "a");
const promptCustom = CoverLetterPrompt.build({ app, profile: custom, companyTexts: [], documentTexts: [] });
check("Auftrag nutzt Regeln der aktiven Vorlage", promptCustom.system.includes("- Kurz!") && !promptCustom.system.includes("Sie-Form"));

for (const layout of ["din", "modern", "compact"]) {
    const styled = Buffer.from(new LetterPdf().build({ ...letter, closing: "Viele Grüße", style: { layout, fontSize: 12, accent: "#15803d" } }).toBytes()).toString("latin1");
    const xref = Number(/startxref\n(\d+)/.exec(styled)[1]);
    check(`PDF ${layout}: gültig, Grußformel aus Vorlage`, styled.slice(xref, xref + 4) === "xref" && styled.includes("(Viele Gr\xfc\xdfe)"));
    if (layout === "modern") check("PDF modern: Farbe der Vorlage", styled.includes("0.082 0.502 0.239 rg") && styled.includes("0.082 0.502 0.239 RG"));
    if (layout === "compact") check("PDF kompakt: 12 pt Text", styled.includes("/F1 12 Tf"));
}

console.log(`${passed} OK, ${failed} Fehler`);
process.exit(failed ? 1 : 0);
