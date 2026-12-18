// testdata/run-jobboard-test.mjs
// Prüft den Import von Jobbörsen und Karriereseiten: Erkennung der Portale (shared/JobBoardConstants.js), was der
// Server abrufen darf (Jobbörsen nur über das Lesezeichen), strukturierte Stellendaten (schema.org JobPosting) und
// die Arbeitsagentur über die Schnittstelle ihrer Jobsuche. Der HTML-Teil braucht jsdom (npm install --no-save jsdom).
// Beispielseiten echter Portale: testdata/jobboards/<portal>/*.html (werden automatisch mitgeprüft, wenn vorhanden).
import fs from "node:fs";
import path from "node:path";
import { JobBoardConstants } from "../shared/JobBoardConstants.js";
import { ImportSource } from "../js/utils/ImportSource.js";
import { ProxyHandler } from "../server/ProxyHandler.js";
import { JobBoardHandler } from "../server/JobBoardHandler.js";
import { Analyzer } from "../js/analysis/Analyzer.js";
import { Improvements } from "../server/admin/Improvements.js";
import { ImportInboxHandler } from "../server/ImportInboxHandler.js";
import { SampleStore } from "../server/admin/SampleStore.js";
import { TestdataUploader } from "../server/admin/TestdataUploader.js";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import os from "node:os";

const checks = [];
const check = (label, ok) => checks.push([label, !!ok]);
const quiet = fn => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
const analyze = text => quiet(() => new Analyzer().analyze(text));

// ---------- Portale erkennen ----------
const find = url => JobBoardConstants.find(url)?.id ?? "";
check("Portale: StepStone, Indeed (de.indeed.com), XING, Arbeitsagentur, LinkedIn, Personio erkannt",
    find("https://www.stepstone.de/stellenangebote--Entwickler-Osnabrueck--123-inline.html") === "stepstone"
    && find("https://de.indeed.com/viewjob?jk=abc") === "indeed" && find("https://www.xing.com/jobs/osnabrueck-1") === "xing"
    && find("https://www.arbeitsagentur.de/jobsuche/jobdetail/10001-1002716922-S") === "arbeitsagentur"
    && find("https://www.linkedin.com/jobs/view/1") === "linkedin" && find("https://firma.jobs.personio.de/job/1") === "personio"
    && find("https://www.example.de/karriere") === "" && find("kein link") === "");
check("Server-Abruf: Jobbörsen (auch LinkedIn) nein, Karriereseiten und Firmen-Websites ja",
    !JobBoardConstants.serverFetchAllowed("https://www.linkedin.com/jobs/view/1") && !JobBoardConstants.serverFetchAllowed("https://www.linkedin.com/company/x/about/")
    && !JobBoardConstants.serverFetchAllowed("https://www.stepstone.de/x") && !JobBoardConstants.serverFetchAllowed("https://de.indeed.com/viewjob?jk=1")
    && JobBoardConstants.serverFetchAllowed("https://firma.jobs.personio.de/job/1") && JobBoardConstants.serverFetchAllowed("https://www.example.de/"));
check("Arbeitsagentur: Referenznummer aus Pfad und ?id=, sonst leer",
    JobBoardConstants.arbeitsagenturRef("https://www.arbeitsagentur.de/jobsuche/jobdetail/10001-1002716922-S") === "10001-1002716922-S"
    && JobBoardConstants.arbeitsagenturRef("https://www.arbeitsagentur.de/jobsuche/suche?id=12345-ABCDEF-S") === "12345-ABCDEF-S"
    && JobBoardConstants.arbeitsagenturRef("https://www.arbeitsagentur.de/jobsuche/suche?was=Koch") === ""
    && JobBoardConstants.arbeitsagenturRef("https://www.example.de/jobsuche/jobdetail/10001-1002716922-S") === "");
check("Quelle der übernommenen Texte: Portalname",
    ImportSource.label({ url: "https://www.stepstone.de/x" }) === "StepStone · Stelle" && ImportSource.label({ url: "https://firma.jobs.personio.de/job/1" }) === "Personio · Karriereseite"
    && ImportSource.label({ url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/1-2-S" }) === "Arbeitsagentur · Stelle");

// ---------- Server: Jobbörsen nicht abrufen ----------
const fakeRes = () => { const r = { status: 0, body: "" }; r.writeHead = s => { r.status = s; }; r.end = b => { r.body = String(b ?? ""); }; return r; };
const fakeReq = { headers: { host: "localhost", "sec-fetch-site": "same-origin" }, socket: { remoteAddress: "127.0.0.1" } };
let fetched = 0;
const proxy = new ProxyHandler({ safeFetch: { fetchText: async () => { fetched++; return { status: 200, text: "<html></html>" }; } } });
const blockedRes = fakeRes();
await proxy.handleFetchUrl(fakeReq, blockedRes, new URL("http://localhost/api/fetch-url?url=" + encodeURIComponent("https://www.stepstone.de/stellenangebote--x--1-inline.html")));
const allowedRes = fakeRes();
await proxy.handleFetchUrl(fakeReq, allowedRes, new URL("http://localhost/api/fetch-url?url=" + encodeURIComponent("https://firma.jobs.personio.de/job/1")));
check("Server lehnt StepStone ab (Hinweis aufs Lesezeichen), Karriereseite wird abgerufen", blockedRes.status === 403 && blockedRes.body.includes("Lesezeichen") && allowedRes.status === 200 && fetched === 1);

// ---------- Server: Arbeitsagentur ----------
const aaCalls = [];
const aaData = {
    stellenangebotsTitel: "Koch / Köchin (m/w/d)", firma: "Gasthaus Muster GmbH",
    stellenlokationen: [{ adresse: { strasse: "Hauptstraße 5", plz: "49074", ort: "Osnabrück", region: "Niedersachsen", land: "Deutschland" } }, { adresse: { plz: "49076", ort: "Bissendorf" } }],
    arbeitszeitmodelle: ["VOLLZEIT", "SCHICHT_NACHTARBEIT_WOCHENENDE"], verguetungsangabe: "Tarif",
    stellenangebotsBeschreibung: "Wir suchen ab sofort einen Koch.\n\nIhre Aufgaben:\nZubereitung der Speisen\n\nKontakt: Frau Muster, Tel. 0541 123456",
    referenznummer: "10001-1002716922-S", geheim: "nicht weitergeben"
};
const aaHandler = new JobBoardHandler({ fetch: async (url, options) => { aaCalls.push({ url, options }); return url.endsWith("TUFOR0VM") ? { status: 404, ok: false, text: async () => "" } : { status: 200, ok: true, text: async () => JSON.stringify(aaData) }; } });
const aaRes = fakeRes();
await aaHandler.handle(fakeReq, aaRes, new URL("http://localhost/api/jobboard/arbeitsagentur?refnr=10001-1002716922-S"));
const aaJob = JSON.parse(aaRes.body).job ?? {};
const badRes = fakeRes();
await aaHandler.handle(fakeReq, badRes, new URL("http://localhost/api/jobboard/arbeitsagentur?refnr=" + encodeURIComponent("../../x?y")));
const crossRes = fakeRes();
await aaHandler.handle({ ...fakeReq, headers: { ...fakeReq.headers, "sec-fetch-site": "cross-site" } }, crossRes, new URL("http://localhost/api/jobboard/arbeitsagentur?refnr=10001-1002716922-S"));
const missingRes = fakeRes();
await aaHandler.handle(fakeReq, missingRes, new URL("http://localhost/api/jobboard/arbeitsagentur?refnr=MANGEL"));
check("Arbeitsagentur: feste Adresse, Referenznummer Base64, öffentlicher Schlüssel, nur nötige Felder",
    aaRes.status === 200 && aaCalls[0].url === "https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobdetails/MTAwMDEtMTAwMjcxNjkyMi1T"
    && aaCalls[0].options.headers["X-API-Key"] === "jobboerse-jobsuche" && aaJob.title === "Koch / Köchin (m/w/d)" && aaJob.company === "Gasthaus Muster GmbH"
    && aaJob.places.length === 2 && aaJob.places[0].street === "Hauptstraße 5" && aaJob.workTimes.includes("VOLLZEIT") && !aaRes.body.includes("geheim"));
check("Arbeitsagentur: ungültige Nummer 400, fremde Seite 403, nicht gefunden 404 (ohne weiteren Abruf bei 400/403)",
    badRes.status === 400 && crossRes.status === 403 && missingRes.status === 404 && aaCalls.length === 2);

// ---------- Adminbereich → Verbesserungen ----------
const impRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bm-improve-"));
fs.mkdirSync(path.join(impRoot, "testdata", "jobboards", "stepstone"), { recursive: true });
fs.writeFileSync(path.join(impRoot, "testdata", "jobboards", "stepstone", "a.html"), "<html></html>");
fs.writeFileSync(path.join(impRoot, "testdata", "jobboards", "stepstone", "notiz.txt"), "x");
const statusHandler = new JobBoardHandler({ dataDir: path.join(impRoot, "data"), fetch: async () => ({ status: 200, ok: true, text: async () => JSON.stringify({ stellenangebotsTitel: "Koch", unbekannt: 1 }) }) });
const before = await new Improvements({ rootDir: impRoot, jobBoardStatus: () => statusHandler.status() }).list();
await statusHandler.handle(fakeReq, fakeRes(), new URL("http://localhost/api/jobboard/arbeitsagentur?refnr=10001-1002716922-S"));
const after = await new Improvements({ rootDir: impRoot, jobBoardStatus: () => statusHandler.status() }).list();
const item = (list, id) => list.items.find(entry => entry.id === id);
const savedStatus = JSON.parse(fs.readFileSync(path.join(impRoot, "data", "jobboard-status.json"), "utf8"));
fs.rmSync(impRoot, { recursive: true, force: true });
check("Verbesserungen: Beispielseiten je Portal gezählt (nur .html), fehlende Portale genannt",
    before.boards.find(board => board.id === "stepstone").samples === 1 && before.boards.find(board => board.id === "indeed").samples === 0
    && item(before, "jobboard-samples").state === "open" && item(before, "jobboard-samples").text.includes("Indeed") && !item(before, "jobboard-samples").text.includes("StepStone"));
check("Verbesserungen: Arbeitsagentur erst offen, nach echter Antwort mit fehlenden Feldern und Feldnamen (ohne Inhalte)",
    item(before, "arbeitsagentur-api").state === "open" && item(before, "arbeitsagentur-api").text.includes("Noch nicht benutzt")
    && item(after, "arbeitsagentur-api").state === "open" && item(after, "arbeitsagentur-api").text.includes("company")
    && item(after, "arbeitsagentur-api").fields.join() === "stellenangebotsTitel,unbekannt" && !JSON.stringify(savedStatus).includes("Koch"));

// ---------- Beispielseiten beim Import des Admins sammeln (server/admin/SampleStore.js) ----------
const sampleDir = fs.mkdtempSync(path.join(os.tmpdir(), "bm-samples-"));
let sampleClock = Date.parse("2026-12-18T10:00:00Z");
const store = new SampleStore({ dataDir: sampleDir, now: () => (sampleClock += 1000) });
const stepUrl = n => `https://www.stepstone.de/stellenangebote--Koch-Osnabrueck--${n}-inline.html`;
const first = await store.save({ url: stepUrl(1), board: "stepstone", html: "<html>eins</html>", recognized: { title: "Koch (m/w/d)", company: "", city: "Osnabrück", lines: 40 } });
await store.save({ url: stepUrl(1), board: "stepstone", html: "<html>eins neu</html>", recognized: { title: "Koch (m/w/d)" } });
let wrongBoard = "";
try { await store.save({ url: "https://www.example.de/job", board: "stepstone", html: "<html></html>" }); } catch (error) { wrongBoard = error.message; }
for (let n = 2; n <= SampleStore.MAX_PER_BOARD + 3; n++) await store.save({ url: stepUrl(n), board: "stepstone", html: `<html>${n}</html>` });
const listed = (await store.list()).stepstone ?? [];
let traversal = "";
try { await store.file("stepstone", "../../settings"); } catch (error) { traversal = error.message; }
const zipFile = path.join(sampleDir, "x.zip");
fs.writeFileSync(zipFile, await store.zip());
let zipList = "";
try { zipList = execFileSync("unzip", ["-l", zipFile], { encoding: "utf8" }); } catch { zipList = "(unzip fehlt)"; }
const enabledBefore = await store.enabled();
await store.setEnabled(false);
const enabledAfter = await store.enabled();
fs.rmSync(sampleDir, { recursive: true, force: true });
check("Beispielseiten: nur bekannte Jobbörsen, dieselbe Adresse ersetzt die alte, höchstens 30 je Portal (älteste fallen weg)",
    first.board === "stepstone" && wrongBoard.includes("Jobbörse") && listed.length === SampleStore.MAX_PER_BOARD
    && listed.filter(entry => entry.url === stepUrl(1)).length === 0 && listed.some(entry => entry.url === stepUrl(SampleStore.MAX_PER_BOARD + 3)));
check("Beispielseiten: Erkanntes gespeichert, keine Pfade außerhalb, ZIP mit jobboards/<portal>/..., Sammeln abschaltbar",
    listed[0].recognized.lines === 0 && typeof listed[0].recognized.title === "string" && traversal.includes("Ungültig")
    && (zipList === "(unzip fehlt)" || (zipList.includes("jobboards/stepstone/") && zipList.includes(".html") && zipList.includes(".json")))
    && enabledBefore === true && enabledAfter === false);

// ---------- Übertragung ins private Testdaten-Repository (server/admin/TestdataUploader.js) ----------
const ghCalls = [];
const ghFetch = async (url, options = {}) => {
    ghCalls.push({ url, method: options.method ?? "GET", auth: options.headers?.Authorization, body: options.body ? JSON.parse(options.body) : null });
    if ((options.method ?? "GET") === "GET") return url.includes("vorhanden") ? { ok: true, status: 200, json: async () => ({ sha: "abc123" }) } : { ok: false, status: 404 };
    return url.includes("verboten") ? { ok: false, status: 403 } : { ok: true, status: 201, json: async () => ({}) };
};
const noToken = new TestdataUploader({ env: {}, fetch: ghFetch });
const uploader = new TestdataUploader({ env: { TESTDATA_GITHUB_TOKEN: "geheim-123", TESTDATA_GITHUB_REPO: "joergdeymann/BewerbungsmanagerTestdata" }, fetch: ghFetch });
const upDir = fs.mkdtempSync(path.join(os.tmpdir(), "bm-upload-"));
const upStore = new SampleStore({ dataDir: upDir, uploader });
await upStore.save({ url: "https://www.stepstone.de/stellenangebote--Koch-vorhanden--9-inline.html", board: "stepstone", html: "<html>Koch</html>", recognized: { title: "Koch" } });
await upStore.uploading;
const upList = (await upStore.list()).stepstone;
const putCalls = ghCalls.filter(call => call.method === "PUT");
let badName = "";
try { await uploader.upload("stepstone", "../../x", "<html>", {}); } catch (error) { badName = error.message; }
const stateText = JSON.stringify(await upStore.state());
await upStore.setUploadEnabled(false);
const offState = await upStore.state();
const callsBefore = ghCalls.length;
await upStore.save({ url: "https://www.stepstone.de/stellenangebote--Koch--10-inline.html", board: "stepstone", html: "<html>Koch 2</html>" });
await upStore.uploading;
const callsAfterOff = ghCalls.length;
const failUploader = new TestdataUploader({ env: { TESTDATA_GITHUB_TOKEN: "x", TESTDATA_GITHUB_REPO: "joergdeymann/verboten" }, fetch: ghFetch });
const failStore = new SampleStore({ dataDir: path.join(upDir, "fail"), uploader: failUploader });
await failStore.save({ url: "https://www.stepstone.de/stellenangebote--Koch--11-inline.html", board: "stepstone", html: "<html>x</html>" });
await failStore.uploading;
const failedUpload = (await failStore.list()).stepstone[0].upload;
fs.rmSync(upDir, { recursive: true, force: true });
check("Testdaten-Repository: ohne Schlüssel aus; mit Schlüssel .html und .json nach jobboards/<portal>/ im eigenen Repository, vermerkt",
    !noToken.configured && putCalls.length === 2 && putCalls.every(call => call.url.startsWith("https://api.github.com/repos/joergdeymann/BewerbungsmanagerTestdata/contents/jobboards/stepstone/") && call.auth === "Bearer geheim-123" && call.body.branch === "main")
    && Buffer.from(putCalls[0].body.content, "base64").toString() === "<html>Koch</html>" && upList[0].upload?.path?.startsWith("jobboards/stepstone/"));
check("Testdaten-Repository: Schlüssel nie im Stand, keine fremden Pfade, abschaltbar, Fehler verständlich vermerkt",
    !stateText.includes("geheim") && badName.includes("Ungültig") && offState.upload.enabled === false && callsAfterOff === callsBefore && failedUpload?.error?.includes("darf nicht schreiben") && !failedUpload.at);

// Gelesene Zeilen mitspeichern, gleiche Anzeige ersetzen, Löschen auch im Repository
const rmCalls = [];
const rmFetch = async (url, options = {}) => {
    const method = options.method ?? "GET";
    rmCalls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
    if (method === "GET") return { ok: true, status: 200, json: async () => ({ sha: "sha-1" }) };
    return { ok: true, status: 200, json: async () => ({}) };
};
const rmDir = fs.mkdtempSync(path.join(os.tmpdir(), "bm-remove-"));
const rmStore = new SampleStore({ dataDir: rmDir, uploader: new TestdataUploader({ env: { TESTDATA_GITHUB_TOKEN: "t" }, fetch: rmFetch }) });
await rmStore.save({ url: "https://www.linkedin.com/jobs/search-results/?currentJobId=4498479270&eBP=AAA", board: "linkedin", html: "<html>1</html>", text: ["Softwareentwickler (m/w/d)", "Wir suchen dich."] });
await rmStore.uploading;
const firstName = (await rmStore.list()).linkedin[0].name;
await rmStore.save({ url: "https://www.linkedin.com/jobs/search-results/?currentJobId=4498479270&eBP=BBB", board: "linkedin", html: "<html>2</html>", text: ["Softwareentwickler (m/w/d)"] });
await rmStore.uploading;
const afterReplace = (await rmStore.list()).linkedin;
const deletes = rmCalls.filter(call => call.method === "DELETE");
const storedMeta = JSON.parse(fs.readFileSync(path.join(rmDir, "jobboard-samples", "linkedin", `${afterReplace[0].name}.json`), "utf8"));
await rmStore.remove("linkedin", afterReplace[0].name, { remote: true });
await rmStore.uploading;
const deletesAfter = rmCalls.filter(call => call.method === "DELETE").length;
let badRemove = "";
try { await new TestdataUploader({ env: { TESTDATA_GITHUB_TOKEN: "t" }, fetch: rmFetch }).remove("../geheim/x"); } catch (error) { badRemove = error.message; }
fs.rmSync(rmDir, { recursive: true, force: true });
check("Beispielseiten: gelesene Zeilen gespeichert, gleiche Anzeige (currentJobId) ersetzt - auch im Repository gelöscht, Löschen im Adminbereich ebenso",
    firstName.endsWith("job-4498479270") && afterReplace.length === 1 && afterReplace[0].textLines === 1 && afterReplace[0].text === undefined
    && storedMeta.text[0] === "Softwareentwickler (m/w/d)" && deletes.length === 2 && deletes.every(call => call.body.sha === "sha-1" && call.url.includes(`/jobboards/linkedin/${firstName}.`))
    && deletesAfter === 4 && badRemove.includes("Ungültig"));

// Verbindung prüfen (Einrichtung → Testdaten-Repository): nur lesen
const checkFetch = (repo, branchOk) => async (url, options = {}) => {
    if ((options.method ?? "GET") !== "GET") throw new Error("darf nicht schreiben");
    if (url.includes("/branches/")) return { ok: branchOk, status: branchOk ? 200 : 404 };
    return repo ? { ok: true, status: 200, json: async () => repo } : { ok: false, status: 401 };
};
const env = { TESTDATA_GITHUB_TOKEN: "geheim-123" };
const okCheck = await new TestdataUploader({ env, fetch: checkFetch({ private: true, permissions: { push: true } }, true) }).check();
const readOnly = await new TestdataUploader({ env, fetch: checkFetch({ private: true, permissions: { push: false } }, true) }).check();
const publicRepo = await new TestdataUploader({ env, fetch: checkFetch({ private: false, permissions: { push: true } }, true) }).check();
const noBranch = await new TestdataUploader({ env, fetch: checkFetch({ private: true, permissions: { push: true } }, false) }).check();
const badKey = await new TestdataUploader({ env, fetch: checkFetch(null, true) }).check();
const missing = await new TestdataUploader({ env: {}, fetch: checkFetch(null, true) }).check();
check("Testdaten-Repository prüfen: Schreibrecht, privat, Branch, Schlüssel - verständlich und ohne Schlüssel im Text",
    okCheck.ok && !readOnly.ok && readOnly.message.includes("Read and write") && !publicRepo.ok && publicRepo.message.includes("öffentlich")
    && !noBranch.ok && noBranch.message.includes("TESTDATA_GITHUB_BRANCH") && !badKey.ok && badKey.message.includes("Schlüssel ab")
    && !missing.ok && missing.message.includes("TESTDATA_GITHUB_TOKEN") && ![okCheck, readOnly, badKey].some(result => result.message.includes("geheim")));

// ---------- Postleitzahl nachschlagen (server/ZipLookupHandler.js, OpenPLZ API) ----------
{
    const { ZipLookupHandler } = await import("../server/ZipLookupHandler.js");
    const urls = [];
    const fakeOpenPlz = async url => {
        urls.push(url);
        if (url.includes("Localities?name=Bad%20Laer")) return { ok: true, status: 200, text: async () => JSON.stringify([{ postalCode: "49196", name: "Bad Laer" }]) };
        if (url.includes("Localities?name=N%C3%BCrnberg")) return { ok: true, status: 200, text: async () => JSON.stringify([{ postalCode: "90402", name: "Nürnberg" }, { postalCode: "90491", name: "Nürnberg" }]) };
        if (url.includes("Streets?name=Eichendorffstra%C3%9Fe&locality=N%C3%BCrnberg")) return { ok: true, status: 200, text: async () => JSON.stringify([{ name: "Eichendorffstraße", postalCode: "90491", locality: "Nürnberg" }]) };
        return { ok: true, status: 200, text: async () => "[]" };
    };
    const zipHandler = new ZipLookupHandler({ fetch: fakeOpenPlz });
    const small = await zipHandler.lookup("Bad Laer");
    const big = await zipHandler.lookup("Nürnberg");
    const withStreet = await zipHandler.lookup("Nürnberg", "Eichendorffstraße 33");
    const cached = urls.length;
    await zipHandler.lookup("Bad Laer");
    check("PLZ nachschlagen: kleiner Ort eindeutig, große Stadt nur mit Straße, nur openplzapi.org, gemerkt",
        small.zip === "49196" && big.zip === "" && big.count === 2 && withStreet.zip === "90491" && urls.length === cached
        && urls.every(url => url.startsWith("https://openplzapi.org/de/")));
    // Ort zur PLZ und Prüfung von Ort/Straße
    const checkFetch = async url => {
        if (url.includes("Localities?postalCode=90491")) return { ok: true, status: 200, text: async () => JSON.stringify([{ postalCode: "90491", name: "Nürnberg" }]) };
        if (url.includes("Streets?name=Eichendorffstra%C3%9Fe&postalCode=90491")) return { ok: true, status: 200, text: async () => JSON.stringify([{ name: "Eichendorffstraße", postalCode: "90491", locality: "Nürnberg" }]) };
        if (url.includes("Streets?name=Am%20Plärrer&locality=N%C3%BCrnberg") || url.includes("Streets?name=Am%20Pl%C3%A4rrer&locality=N%C3%BCrnberg")) return { ok: true, status: 200, text: async () => JSON.stringify([{ name: "Am Plärrer", postalCode: "90429", locality: "Nürnberg" }]) };
        return { ok: true, status: 200, text: async () => "[]" };
    };
    const geo = new ZipLookupHandler({ fetch: checkFetch });
    const answer = async path => {
        let status = 0;
        let body = null;
        const res = { writeHead: code => { status = code; }, end: text => { body = JSON.parse(text); } };
        await geo.handle({ headers: { "sec-fetch-site": "same-origin", host: "localhost" }, socket: { remoteAddress: "127.0.0.1" } }, res, new URL(`http://localhost${path}`));
        return { status, body };
    };
    const cityAnswer = await answer("/api/geo/city?zip=90491");
    const okAnswer = await answer("/api/geo/check?zip=90491&city=N%C3%BCrnberg&street=Eichendorffstra%C3%9Fe%2033");
    const wrongCity = await answer("/api/geo/check?zip=90491&city=F%C3%BCrth");
    const wrongStreet = await answer("/api/geo/check?zip=90491&city=N%C3%BCrnberg&street=Am%20Pl%C3%A4rrer%201");
    const badZip = await answer("/api/geo/city?zip=abc");
    check("PLZ-Hilfe: Ort zur PLZ, Ort/Straße passend, falscher Ort und Straße mit anderer PLZ erkannt, ungültige PLZ abgelehnt",
        JSON.stringify(cityAnswer.body?.cities) === '["Nürnberg"]' && okAnswer.body?.cityOk === true && okAnswer.body?.streetOk === true
        && wrongCity.body?.cityOk === false && wrongStreet.body?.streetOk === false && JSON.stringify(wrongStreet.body?.streetZips) === '["90429"]'
        && badZip.status === 400);
    const { CompanySubpages } = await import("../js/io/CompanySubpages.js");
    check("Karriereportal: Bewerbermanagement-System (softgarden) vor der Karriereseite, sonst Karriereseite",
        CompanySubpages.careerPortal([{ href: "https://www.firma.de/karriere/", label: "Karriere" }, { href: "https://firma.softgarden.io/de/vacancies", label: "Jobs" }], "https://www.firma.de/") === "https://firma.softgarden.io/de/vacancies"
        && CompanySubpages.careerPortal([{ href: "https://www.firma.de/karriere/", label: "Karriere" }, { href: "https://www.firma.de/impressum", label: "Impressum" }], "https://www.firma.de/") === "https://www.firma.de/karriere/");
}

// ---------- Übergabe vom Lesezeichen an ein neues App-Fenster (server/ImportInboxHandler.js) ----------
const inboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "bm-inbox-"));
let inboxClock = Date.parse("2026-12-18T10:00:00Z");
const inbox = new ImportInboxHandler({ dataDir: inboxDir, now: () => inboxClock });
const formReq = (body, headers = {}) => Object.assign(Readable.from([Buffer.from(body)]), { headers: { "content-type": "application/x-www-form-urlencoded", host: "localhost", "sec-fetch-site": "cross-site", ...headers }, socket: { remoteAddress: "127.0.0.1" } });
const inboxRes = () => { const r = fakeRes(); r.headers = {}; r.writeHead = (status, headers = {}) => { r.status = status; Object.assign(r.headers, headers); }; return r; };
const form = new URLSearchParams({ url: "https://www.linkedin.com/jobs/view/123/", html: "<html><body>Anzeige</body></html>", aboutUrl: "https://www.linkedin.com/company/x/about/", aboutHtml: "<html>Firma</html>", version: "4" }).toString();
const postRes = inboxRes();
await inbox.handle(formReq(form), postRes, new URL("http://localhost/api/import-inbox"), "POST");
const token = (/importToken=([A-Za-z0-9_-]+)/.exec(postRes.headers.Location ?? "") ?? [])[1] ?? "";
const crossGet = inboxRes();
await inbox.handle({ headers: { host: "localhost", "sec-fetch-site": "cross-site" }, socket: { remoteAddress: "127.0.0.1" } }, crossGet, new URL(`http://localhost/api/import-inbox?token=${token}`), "GET");
const getRes = inboxRes();
await inbox.handle(fakeReq, getRes, new URL(`http://localhost/api/import-inbox?token=${token}`), "GET");
const again = inboxRes();
await inbox.handle(fakeReq, again, new URL(`http://localhost/api/import-inbox?token=${token}`), "GET");
const badPost = inboxRes();
await inbox.handle(formReq(new URLSearchParams({ url: "javascript:alert(1)", html: "x" }).toString()), badPost, new URL("http://localhost/api/import-inbox"), "POST");
const oldRes = inboxRes();
await inbox.handle(formReq(form), oldRes, new URL("http://localhost/api/import-inbox"), "POST");
const oldToken = (/importToken=([A-Za-z0-9_-]+)/.exec(oldRes.headers.Location ?? "") ?? [])[1] ?? "";
inboxClock += 11 * 60 * 1000;
const expired = inboxRes();
await inbox.handle(fakeReq, expired, new URL(`http://localhost/api/import-inbox?token=${oldToken}`), "GET");
const leftover = fs.readdirSync(path.join(inboxDir, "import-inbox"));
fs.rmSync(inboxDir, { recursive: true, force: true });
const page = getRes.status === 200 ? JSON.parse(getRes.body).page : {};
check("Lesezeichen-Übergabe: Formular von fremder Seite wird angenommen, Weiterleitung zur App mit Kennung",
    postRes.status === 303 && postRes.headers.Location.startsWith("/?importToken=") && token.length === 32);
check("Lesezeichen-Übergabe: nur die eigene Seite holt ab, genau einmal, mit Info-Seite der Firma",
    crossGet.status === 403 && getRes.status === 200 && page.url === "https://www.linkedin.com/jobs/view/123/" && page.html.includes("Anzeige") && page.aboutHtml === "<html>Firma</html>" && again.status === 404);
check("Lesezeichen-Übergabe: nur http(s)-Adressen, nach 10 Minuten verfallen, nichts bleibt liegen",
    badPost.status === 400 && expired.status === 404 && leftover.length === 0);

// ---------- HTML: strukturierte Daten, Arbeitsagentur-Ergebnis ----------
let JSDOM = null;
try { ({ JSDOM } = await import("jsdom")); } catch { /* ohne jsdom übersprungen */ }
if (JSDOM) {
    globalThis.DOMParser = new JSDOM("").window.DOMParser;
    const { ImportJobPage } = await import("../js/io/ImportJobPage.js");
    const { JobPostingData } = await import("../js/io/JobPostingData.js");
    const { ArbeitsagenturImporter } = await import("../js/api/ArbeitsagenturImporter.js");
    const importer = new ImportJobPage();

    const description = "<p>Wir suchen Verstärkung für unser Team in Osnabrück.</p><h3>Ihre Aufgaben</h3><ul><li>Entwicklung von Webanwendungen mit JavaScript</li><li>Betreuung unserer Kunden</li></ul><h3>Ihr Profil</h3><ul><li>Abgeschlossenes Studium der Informatik</li><li>Erfahrung mit Node.js</li></ul><h3>Wir bieten</h3><ul><li>30 Tage Urlaub</li><li>Flexible Arbeitszeiten</li></ul>";
    const ld = {
        "@context": "https://schema.org", "@type": "JobPosting", title: "Softwareentwickler &amp; Webentwickler (m/w/d)",
        hiringOrganization: { "@type": "Organization", name: "Muster Software GmbH", sameAs: "https://www.muster-software.de" },
        jobLocation: [{ "@type": "Place", address: { "@type": "PostalAddress", streetAddress: "Hafenstraße 1", postalCode: "49074", addressLocality: "Osnabrück", addressRegion: "Niedersachsen", addressCountry: "DE" } }],
        employmentType: ["FULL_TIME", "PART_TIME"], jobLocationType: "TELECOMMUTE",
        baseSalary: { "@type": "MonetaryAmount", currency: "EUR", value: { "@type": "QuantitativeValue", minValue: 50000, maxValue: 60000, unitText: "YEAR" } },
        datePosted: "2026-12-01", description
    };
    const script = `<script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "WebPage" }, ld] })}</script>`;
    const posting = JobPostingData.find(new JSDOM(`<html><head>${script}</head><body></body></html>`).window.document);
    const header = posting ? JobPostingData.headerLines(posting) : [];
    check("JobPosting: Titel (Entities aufgelöst), Firma, Ort wie LinkedIn, Remote, Vollzeit/Teilzeit, Gehalt",
        header[0] === "Softwareentwickler & Webentwickler (m/w/d)" && header[1] === "Muster Software GmbH" && header[2] === "Osnabrück, Niedersachsen, Deutschland"
        && header.includes("Remote") && header.includes("Vollzeit") && header.includes("Teilzeit") && header.includes("Gehalt: 50.000 € - 60.000 € pro Jahr"));

    // Seite, die die Anzeige erst nachlädt (kaum Text): der Text kommt aus den strukturierten Daten
    const thin = importer.extract(`<html><head><title>Softwareentwickler | StepStone</title>${script}</head><body><header><nav><a href="/">Start</a><a href="/jobs">Jobs</a></nav></header><main><div id="app">Wird geladen ...</div></main></body></html>`, "https://www.stepstone.de/stellenangebote--Softwareentwickler-Osnabrueck--123-inline.html");
    check("Seite ohne Text: Inhalt aus den strukturierten Daten, Kopfzeilen zuerst, Quelle mit Portal",
        thin.lines[0] === "Softwareentwickler & Webentwickler (m/w/d)" && thin.lines[1] === "Muster Software GmbH" && thin.text.includes("Entwicklung von Webanwendungen mit JavaScript")
        && thin.source.startsWith("Strukturierte") && thin.board === "stepstone" && thin.posting?.companyUrl === "https://www.muster-software.de" && !thin.blocked);

    // Seite mit eigenem Text, aber ohne Firma/Ort im Kopf: Angaben werden hinter dem Titel ergänzt
    const rich = importer.extract(`<html><head>${script}</head><body><main><article><h1>Softwareentwickler &amp; Webentwickler (m/w/d)</h1>${description}<p>Bewerben Sie sich jetzt über unser Formular.</p></article></main></body></html>`, "https://firma.jobs.personio.de/job/123");
    const at = text => rich.lines.indexOf(text);
    check("Seite mit Text: Firma, Ort, Anstellungsart hinter dem Titel ergänzt, Text der Seite bleibt",
        at("Softwareentwickler & Webentwickler (m/w/d)") === 0 && at("Muster Software GmbH") === 1 && at("Osnabrück, Niedersachsen, Deutschland") === 2
        && rich.text.includes("Bewerben Sie sich jetzt über unser Formular.") && rich.lines.filter(line => line === "Muster Software GmbH").length === 1);

    const analysed = analyze(thin.text);
    check("Analyse der strukturierten Daten: Titel, Firma, Vollzeit, Remote",
        analysed.job.title === "Softwareentwickler & Webentwickler (m/w/d)" && analysed.company.name === "Muster Software GmbH"
        && analysed.job.workModel.type.includes("Vollzeit") && analysed.job.workModel.workDays.some(day => day.type === "Remote"));

    // Ohne strukturierte Daten bleibt alles wie bisher
    const plain = importer.extract(`<html><body><main><h1>Koch (m/w/d)</h1><p>${"Wir suchen einen Koch für unsere Küche. ".repeat(20)}</p></main></body></html>`, "https://www.example.de/karriere/koch");
    check("Ohne strukturierte Daten: unverändert (Titel aus der Seite, kein Portal)", plain.lines[0] === "Koch (m/w/d)" && plain.board === "" && plain.posting === null);

    const aaResult = ArbeitsagenturImporter.toResult(aaJob, "https://www.arbeitsagentur.de/jobsuche/jobdetail/10001-1002716922-S");
    const aaAnalysed = analyze(aaResult.text);
    check("Arbeitsagentur: Zeilen wie die übrigen Importe (Titel, Firma, Ort, Vollzeit), Beschreibung, Referenznummer",
        aaResult.lines[0] === "Koch / Köchin (m/w/d)" && aaResult.lines[1] === "Gasthaus Muster GmbH" && aaResult.lines[2] === "Osnabrück, Niedersachsen, Deutschland"
        && aaResult.lines.includes("Vollzeit") && aaResult.lines.includes("Schichtarbeit") && aaResult.text.includes("Zubereitung der Speisen")
        && aaResult.text.includes("Weitere Arbeitsorte: Bissendorf") && aaResult.text.includes("Referenznummer: 10001-1002716922-S") && !aaResult.blocked);
    check("Arbeitsagentur -> Analyse: Titel, Firma, Vollzeit", aaAnalysed.job.title === "Koch / Köchin (m/w/d)" && aaAnalysed.company.name === "Gasthaus Muster GmbH" && aaAnalysed.job.workModel.type.includes("Vollzeit"));
    check("Arbeitsagentur: Beschreibung als HTML wird zu Zeilen mit Aufzählung",
        ArbeitsagenturImporter.descriptionLines("<p>Hallo</p><ul><li>Eins</li><li>Zwei</li></ul>").join("|") === "Hallo|• Eins|• Zwei");

    // Bereinigen vor dem Speichern/Übertragen (SampleCollector.clean): nichts Persönliches, Anzeige bleibt erkennbar
    const { SampleCollector } = await import("../js/io/SampleCollector.js");
    const personal = `<html><head><script>track()</script>${script}</head><body>
        <header class="global-nav"><a href="/in/me">Max Beispielnutzer</a><img src="https://media.example/me.jpg"></header>
        <main><div class="jobs-details"><h1>Softwareentwickler &amp; Webentwickler (m/w/d)</h1><p>Muster Software GmbH · Osnabrück</p>
        <div class="job-details-premium">Ihr Profil passt zu 8 von 10 Anforderungen</div>
        <p>Heben Sie sich von Ihren Mitbewerber:innen ab</p>${description}
        <button data-tracking="apply">Jetzt bewerben</button></div></main>
        <aside class="scaffold-layout__aside"><p>Personen, die Sie kennen könnten: Erika Beispiel</p></aside></body></html>`;
    const cleaned = SampleCollector.clean(personal);
    const cleanedResult = importer.extract(cleaned, "https://www.linkedin.com/jobs/view/123/");
    check("Bereinigt: ohne Name im Kopf, Bild, Seitenleiste, Profil-Hinweise, Tracking - Anzeige und Stellendaten bleiben",
        !/Beispielnutzer|me\.jpg|Erika|Profil passt|Mitbewerber|track\(\)|data-tracking/.test(cleaned) && cleaned.includes("application/ld+json")
        && cleanedResult.text.includes("Entwicklung von Webanwendungen mit JavaScript") && cleanedResult.lines[0] === "Softwareentwickler & Webentwickler (m/w/d)");

    // Ganze Seite in einer Hülle mit wenigen Kindern (wie LinkedIn): die Hülle enthält irgendwo "Premium" -
    // darf nicht als Profil-Hinweis entfernt werden; die Anzeige steckt in einer Seitenleiste/einem Dialog -
    // dann nur schonend bereinigen
    const jobText = "Wir entwickeln Kernbanksysteme in COBOL und Oracle SQL für unsere Kundinnen und Kunden.";
    const wrapped = `<html><body><div id="app"><div class="shell"><p>Premium testen</p>
        <div role="dialog" class="jobs-search__job-details"><h1>Softwareentwickler Kernbanksysteme (m/w/d)</h1><p>${jobText}</p>
        <p>Sie haben Erfahrung mit Unix/Linux und arbeiten gerne im Team mit anderen Entwicklern.</p></div></div></div>
        <nav class="global-nav">Max Beispielnutzer</nav></body></html>`;
    const wrappedClean = SampleCollector.clean(wrapped, ["Softwareentwickler Kernbanksysteme (m/w/d)", jobText, "Sie haben Erfahrung mit Unix/Linux und arbeiten gerne im Team mit anderen Entwicklern."]);
    check("Gelesene Zeilen fürs Repository ohne Profil-Hinweise",
        JSON.stringify(SampleCollector.textLines(["Koch (m/w/d)", "Ihr Profil passt zu 8 von 10 Anforderungen", "", "Sehen Sie, wie Sie im Vergleich zu 11 Bewerber:innen abschneiden"])) === '["Koch (m/w/d)"]');
    check("Bereinigt: Anzeige bleibt auch, wenn die Seite in einer Hülle oder einem Dialog steckt (LinkedIn)",
        wrappedClean.includes(jobText) && wrappedClean.includes("Unix/Linux") && !/Premium testen/.test(wrappedClean));

    // Beispielseiten echter Portale (vom Benutzer gespeichert): jede muss Titel und Text liefern
    const samplesDir = new URL("./jobboards/", import.meta.url);
    if (fs.existsSync(samplesDir)) {
        for (const entry of fs.readdirSync(samplesDir, { withFileTypes: true }).filter(item => item.isDirectory())) {
            const portal = entry.name;
            const dir = new URL(`./jobboards/${portal}/`, import.meta.url);
            for (const file of fs.readdirSync(dir).filter(name => name.endsWith(".html"))) {
                const html = fs.readFileSync(new URL(file, dir), "utf8");
                const url = (/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i.exec(html) ?? [])[1] ?? `https://${portal}/`;
                const result = importer.extract(html, url);
                const job = analyze(result.text).job;
                check(`Beispiel ${portal}/${path.basename(file)}: Titel "${job.title}", ${result.lines.length} Zeilen`, !result.blocked && job.title && result.lines.length >= 10);
            }
        }
    }
} else {
    console.log("(HTML-Teil übersprungen: jsdom fehlt - npm install --no-save jsdom)");
}

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
