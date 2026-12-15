import http from "node:http";
import zlib from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AddressGuard } from "../server/AddressGuard.js";
import { SafeFetch } from "../server/SafeFetch.js";
import { RateLimiter } from "../server/RateLimiter.js";
import { AccessControl } from "../server/AccessControl.js";
import { ProxyHandler } from "../server/ProxyHandler.js";
import { StaticFileHandler } from "../server/StaticFileHandler.js";
import { UserSession } from "../server/UserSession.js";
import { UserStore } from "../server/UserStore.js";
import { DocumentHandler } from "../server/DocumentHandler.js";
import { BrowserHandler } from "../server/BrowserHandler.js";
import { LegalHandler } from "../server/LegalHandler.js";
import fs from "node:fs/promises";
import os from "node:os";
import { Readable } from "node:stream";

// Prüft die Absicherung für den Server-Betrieb: /api/fetch-url nur für öffentliche Adressen (auch nach
// Weiterleitungen und bei DNS-Antworten mit internen Adressen), Grenzen für Zeit, Größe und Inhalt,
// Begrenzung der Anfragen, und die Auslieferung von Dateien (öffentlich nur die App, Projektdaten nur Admin).
const baseDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const guard = new AddressGuard();

// ---------- Adressen ----------
const blocked = ["127.0.0.1", "10.1.2.3", "172.16.5.4", "192.168.0.10", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:7f00:1",
    "::ffff:10.0.0.1", "64:ff9b::192.168.1.1", "kein-ip"];
const allowed = ["8.8.8.8", "93.184.216.34", "2a00:1450:4001:82b::200e", "::ffff:8.8.8.8"];
const blockedOk = blocked.filter(address => !guard.isBlocked(address));
const allowedOk = allowed.filter(address => guard.isBlocked(address));

const urlsRejected = ["ftp://example.com/", "file:///etc/passwd", "http://localhost/", "http://app.localhost/",
    "http://127.0.0.1/", "http://[::1]/", "http://2130706433/", "http://0x7f.0.0.1/", "http://user:pass@example.com/",
    "http://example.com:8080/", "http://169.254.169.254/latest/meta-data/", "kein url"];
const urlsAccepted = ["https://example.com/jobs?id=1", "http://example.com:80/", "https://example.com:443/a"];
const rejectedWrong = urlsRejected.filter(value => guard.parseUrl(value));
const acceptedWrong = urlsAccepted.filter(value => !guard.parseUrl(value));

// ---------- Abruf gegen einen lokalen Testserver ----------
const server = http.createServer((req, res) => {
    const route = req.url;
    if (route === "/page") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end("<h1>Stelle Ä</h1>"); return; }
    if (route === "/gzip") { res.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": "gzip" }); res.end(zlib.gzipSync("<p>gepackt</p>")); return; }
    if (route === "/latin1") { res.writeHead(200, { "Content-Type": "text/html; charset=iso-8859-1" }); res.end(Buffer.from([0x47, 0xe4, 0x73, 0x74, 0x65])); return; }
    if (route === "/to-page") { res.writeHead(302, { Location: "/page" }); res.end(); return; }
    if (route === "/to-internal") { res.writeHead(302, { Location: "http://intern.test/" }); res.end(); return; }
    if (route === "/to-localhost") { res.writeHead(301, { Location: "http://127.0.0.1/" }); res.end(); return; }
    if (route === "/loop") { res.writeHead(302, { Location: "/loop" }); res.end(); return; }
    if (route === "/image") { res.writeHead(200, { "Content-Type": "image/png" }); res.end(Buffer.alloc(10)); return; }
    if (route === "/big") { res.writeHead(200, { "Content-Type": "text/html" }); res.end("x".repeat(5000)); return; }
    if (route === "/bomb") { res.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": "gzip" }); res.end(zlib.gzipSync("y".repeat(200000))); return; }
    if (route === "/slow") { res.writeHead(200, { "Content-Type": "text/html" }); res.write("a"); return; }
    if (route === "/missing") { res.writeHead(404, { "Content-Type": "text/html" }); res.end("nicht da"); return; }
    res.writeHead(500); res.end();
});
await new Promise(resolve => server.listen(0, "127.0.0.2", resolve));
const port = String(server.address().port);

// Testserver läuft auf 127.0.0.1: "oeffentlich.test" zeigt darauf, für den Test als öffentlich behandelt;
// "intern.test" zeigt auf 10.0.0.1, "rebind.test" auf 127.0.0.1 (gesperrt wie im echten Betrieb).
class TestGuard extends AddressGuard {
    constructor() { super(undefined, ["", "80", "443", port]); }
    isBlocked(address) { return address === "127.0.0.2" ? false : super.isBlocked(address); }
}
const names = { "oeffentlich.test": "127.0.0.2", "intern.test": "10.0.0.1", "rebind.test": "127.0.0.1" };
const lookup = (hostname, options, callback) => {
    const address = names[hostname];
    if (!address) { const error = new Error("nicht gefunden"); error.code = "ENOTFOUND"; return callback(error); }
    callback(null, [{ address, family: 4 }]);
};
// Verbindung zu 127.0.0.2 landet beim Testserver (Linux: ganzes 127/8 ist lokal)
const safeFetch = new SafeFetch({ guard: new TestGuard(), lookup, timeoutMs: 300, maxBytes: 1000 });
const base = `http://oeffentlich.test:${port}`;
const attempt = async value => {
    try { return { ok: true, ...(await safeFetch.fetchText(value)) }; } catch (error) { return { ok: false, status: error.status, message: error.message }; }
};

const page = await attempt(`${base}/page`);
const gzip = await attempt(`${base}/gzip`);
const latin1 = await attempt(`${base}/latin1`);
const redirected = await attempt(`${base}/to-page`);
const toInternal = await attempt(`${base}/to-internal`);
const toLocalhost = await attempt(`${base}/to-localhost`);
const loop = await attempt(`${base}/loop`);
const image = await attempt(`${base}/image`);
const big = await attempt(`${base}/big`);
const bomb = await attempt(`${base}/bomb`);
const slow = await attempt(`${base}/slow`);
const missing = await attempt(`${base}/missing`);
const rebind = await attempt(`http://rebind.test:${port}/page`);
const unknown = await attempt(`http://gibtsnicht.test:${port}/`);
const literal = await attempt(`http://127.0.0.1:${port}/page`);

// ---------- Route /api/fetch-url ----------
function fakeResponse() {
    return {
        status: 0, headers: {}, body: "",
        writeHead(status, headers = {}) { this.status = status; this.headers = headers; },
        end(body = "") { this.body = String(body); }
    };
}
const fakeRequest = (headers = {}, address = "203.0.113.9") => ({ headers, socket: { remoteAddress: address } });
const proxy = new ProxyHandler({ safeFetch, rateLimiter: new RateLimiter(3, 60000) });
const call = async (target, headers = {}, address) => {
    const res = fakeResponse();
    await proxy.handleFetchUrl(fakeRequest(headers, address), res, new URL(`http://app/api/fetch-url?url=${encodeURIComponent(target)}`));
    return res;
};
const routeOk = await call(`${base}/page`);
const routeLocal = await call("http://localhost/", {}, "203.0.113.10");
const routeCross = await call(`${base}/page`, { "sec-fetch-site": "cross-site" }, "203.0.113.11");
const routeMissing = await call(`${base}/missing`, {}, "203.0.113.12");
await call(`${base}/page`); await call(`${base}/page`);
const routeLimited = await call(`${base}/page`);
const otherUser = await call(`${base}/page`, {}, "203.0.113.13");

// ---------- Zugriff und IP ----------
const admin = AccessControl.isAdmin(fakeRequest({}, "127.0.0.1")) && AccessControl.isAdmin(fakeRequest({}, "::1"))
    && AccessControl.isAdmin(fakeRequest({}, "::ffff:127.0.0.1"));
const notAdmin = !AccessControl.isAdmin(fakeRequest({ "x-forwarded-for": "1.2.3.4" }, "127.0.0.1"))
    && !AccessControl.isAdmin(fakeRequest({}, "192.168.1.5")) && !AccessControl.isAdmin(fakeRequest({ forwarded: "for=1.2.3.4" }, "127.0.0.1"));
const ipViaProxy = AccessControl.clientIp(fakeRequest({ "x-forwarded-for": "6.6.6.6, 1.2.3.4" }, "127.0.0.1")) === "1.2.3.4";
const ipSpoofed = AccessControl.clientIp(fakeRequest({ "x-forwarded-for": "1.2.3.4" }, "203.0.113.9")) === "203.0.113.9";

// ---------- Auslieferung ----------
const access = (value, dir) => StaticFileHandler.access(value, dir);
const accessTable = [
    ["", "public"], ["index.html", "public"], ["bewerbungsmanager-icon.svg", "public"], ["js/app.js", "public"],
    ["css/base/style.css", "public"], ["shared/FileConstants.js", "public"], ["assets/icon.svg", "public"],
    ["documents/l.pdf", "owner"], ["documents/0123456789abcdef0123456789abcdef/a.pdf", "owner"], ["AI/README.md", "admin"], ["admin/index.html", "admin"],
    ["testdata/Jobsinput.json", "admin"], ["patch/x.patch", "admin"], ["server.js", "admin"], ["server/Logger.js", "admin"],
    ["package.json", "admin"], ["README.md", "admin"], ["js.zip", "admin"], ["jsx/a.js", "admin"],
    [".git/config", "never"], [".chrome-profile/Default/Cookies", "never"], ["js/.env", "never"],
    ["node_modules/jsdom/package.json", "never"], ["data/accounts/x/account.json", "never"], ["data/settings.json", "never"], ["error.log", "never"], ["invoices/2026/RE-2026-00001.pdf", "admin"], ["invoices/2026/RE-2026-00001.xml", "admin"], ["payment/client/WithdrawalForm.js", "public"], ["data/withdrawals.json", "never"], ["admin/SetupSteps.js", "admin"]
];
const accessWrong = accessTable.filter(([value, expected]) => access(value) !== expected);

const staticHandler = new StaticFileHandler(baseDir, 0);
const staticServer = http.createServer(async (req, res) => {
    if (!(await staticHandler.serveStaticFile(req, res))) { res.writeHead(404); res.end("404"); }
});
await new Promise(resolve => staticServer.listen(0, "127.0.0.1", resolve));
const staticPort = staticServer.address().port;
const get = (pathName, headers = {}) => new Promise(resolve => {
    http.get({ host: "127.0.0.1", port: staticPort, path: pathName, headers }, res => { res.resume(); resolve(res.statusCode); });
});
const viaApache = { "X-Forwarded-For": "1.2.3.4" };
const serve = {
    rootPublic: await get("/", viaApache),
    appPublic: await get("/js/app.js", viaApache),
    aiPublic: await get("/AI/README.md", viaApache),
    adminPublic: await get("/admin/", viaApache),
    testdataPublic: await get("/testdata/Jobsinput.json", viaApache),
    serverPublic: await get("/server.js", viaApache),
    aiAdmin: await get("/AI/README.md"),
    adminAdmin: await get("/admin/"),
    gitAdmin: await get("/.git/config"),
    modulesAdmin: await get("/node_modules/jsdom/package.json"),
    traversal: await get("/js/../AI/README.md", viaApache),
    encodedTraversal: await get("/js/%2e%2e/AI/README.md", viaApache),
    badEncoding: await get("/%E0%A4%A", viaApache)
};

server.close();
staticServer.close();

// ---------- Benutzer ohne Anmeldung ----------
let clock = Date.parse("2026-12-10T10:00:00Z");
const now = () => clock;
const session = new UserSession(now);
const cookieRes = () => ({ headers: {}, setHeader(name, value) { this.headers[name] = value; }, getHeader(name) { return this.headers[name]; } });
const firstRes = cookieRes();
const firstId = session.resolve({ headers: {}, socket: {} }, firstRes);
const setCookie = firstRes.headers["Set-Cookie"] || "";
const token = /bm_user=([^;]+)/.exec(setCookie)?.[1];
const againRes = cookieRes();
const againId = session.resolve({ headers: { cookie: `foo=1; bm_user=${token}` }, socket: {} }, againRes);
clock += 2 * 60 * 60 * 1000;
const laterRes = cookieRes();
session.resolve({ headers: { cookie: `bm_user=${token}` }, socket: {} }, laterRes);
const httpsRes = cookieRes();
session.resolve({ headers: { "x-forwarded-proto": "https" }, socket: { remoteAddress: "127.0.0.1" } }, httpsRes);
const spoofRes = cookieRes();
session.resolve({ headers: { "x-forwarded-proto": "https" }, socket: { remoteAddress: "203.0.113.9" } }, spoofRes);
const fakeRes = cookieRes();
const fakeId = session.resolve({ headers: { cookie: "bm_user=../../etc" }, socket: {} }, fakeRes);

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-users-"));
const store = new UserStore(tempDir, now);
const documents = new DocumentHandler(tempDir, store);
const userA = UserSession.idFor("a".repeat(43));
const userB = UserSession.idFor("b".repeat(43));
const jsonRes = () => ({ status: 0, body: null, writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } });
const upload = async (userId, name, content = "PDF", headers = {}) => {
    const req = Readable.from([Buffer.from(content)]);
    req.headers = { "x-original-filename": encodeURIComponent(name), ...headers };
    req.socket = { remoteAddress: "203.0.113.9" };
    req.userId = userId;
    const res = jsonRes();
    await documents.handleUploadDocument(req, res);
    return res;
};
const docRequest = (userId, address = "203.0.113.9", headers = {}) => ({ headers, socket: { remoteAddress: address }, userId });
const remove = async (userId, link, address) => {
    const res = jsonRes();
    await documents.handleDeleteDocument(docRequest(userId, address), res, new URL(`http://app/api/delete?link=${encodeURIComponent(link)}`));
    return res;
};
const exists = async (userId, link, address) => {
    const res = jsonRes();
    await documents.handleCheckDocument(docRequest(userId, address), res, new URL(`http://app/api/document-exists?link=${encodeURIComponent(link)}`));
    return res.body.exists;
};

const upA = await upload(userA, "Lebenslauf.PDF");
const upB = await upload(userB, "Anschreiben.docx");
const upHtml = await upload(userA, "boese.html", "<script>alert(1)</script>");
const upCross = await upload(userA, "a.pdf", "x", { "sec-fetch-site": "cross-site" });
const linkA = upA.body?.link || "";
const linkB = upB.body?.link || "";
const ownExists = await exists(userA, linkA);
const foreignExists = await exists(userA, linkB);
const foreignDelete = await remove(userA, linkB);
const bStillThere = await exists(userB, linkB);
const traversalDelete = await remove(userA, `/documents/${userA}/../${userB}/x.pdf`);

// alte Datei direkt in documents/ (vor den Benutzern): nur Admin
await fs.writeFile(path.join(tempDir, "documents", "11111111-2222-3333-4444-555555555555.pdf"), "alt");
const legacyLink = "/documents/11111111-2222-3333-4444-555555555555.pdf";
const legacyUser = await exists(userA, legacyLink);
const legacyAdmin = await exists(userA, legacyLink, "127.0.0.1");

// Auslieferung der Dateien nur an den Besitzer
const docStatic = new StaticFileHandler(tempDir, 0, store);
const serveDoc = async (userId, link, address = "203.0.113.9") => {
    const res = { status: 0, writeHead(status) { this.status = status; }, end() {} };
    const handled = await docStatic.serveStaticFile({ url: link, headers: {}, socket: { remoteAddress: address }, userId }, res);
    return handled ? res.status : 404;
};
const serveOwn = await serveDoc(userA, linkA);
const serveForeign = await serveDoc(userA, linkB);
const serveForeignAdmin = await serveDoc(userA, linkB, "127.0.0.1");
const serveLegacyUser = await serveDoc(userA, legacyLink);
const serveLegacyAdmin = await serveDoc(userA, legacyLink, "127.0.0.1");
const serveLastSeen = await serveDoc(userA, `/documents/${userA}/.lastseen`);

// Grenzen je Benutzer
const limited = new DocumentHandler(tempDir, store, { maxFiles: 2, maxBytes: 10, userLimiter: new RateLimiter(4, 60000), ipLimiter: new RateLimiter(100, 60000) });
const limitedUpload = async (userId, name, content, address = "203.0.113.20") => {
    const req = Readable.from([Buffer.from(content)]);
    req.headers = { "x-original-filename": encodeURIComponent(name) };
    req.socket = { remoteAddress: address };
    req.userId = userId;
    const res = jsonRes();
    await limited.handleUploadDocument(req, res);
    return res;
};
const userC = UserSession.idFor("c".repeat(43));
const userD = UserSession.idFor("d".repeat(43));
const quota1 = await limitedUpload(userC, "a.pdf", "12345");
const quotaBytes = await limitedUpload(userC, "b.pdf", "1234567");
const quota2 = await limitedUpload(userC, "c.pdf", "123");
const quotaFiles = await limitedUpload(userC, "d.pdf", "1");
const quotaRate = await limitedUpload(userC, "e.pdf", "1");
const usageC = await store.usage(userC);
const ipLimited = new DocumentHandler(tempDir, store, { userLimiter: new RateLimiter(100, 60000), ipLimiter: new RateLimiter(1, 60000) });
const ipReq = userId => { const req = Readable.from([Buffer.from("x")]); req.headers = { "x-original-filename": "x.pdf" }; req.socket = { remoteAddress: "203.0.113.30" }; req.userId = userId; return req; };
const ipRes1 = jsonRes(); await ipLimited.handleUploadDocument(ipReq(userD), ipRes1);
const ipRes2 = jsonRes(); await ipLimited.handleUploadDocument(ipReq(UserSession.idFor("e".repeat(43))), ipRes2);

// Server-Chrome (LinkedIn) nur für den Admin
const loaded = [];
const browserHandler = new BrowserHandler({ loadPage: async target => { loaded.push(target); return { html: "<html>LinkedIn</html>" }; } });
const browserCall = async address => {
    const res = { status: 0, body: "", writeHead(status) { this.status = status; }, end(body) { this.body = String(body); } };
    await browserHandler.handleBrowserFetch({ headers: {}, socket: { remoteAddress: address } }, res, new URL("http://app/api/browser-fetch?url=" + encodeURIComponent("https://www.linkedin.com/jobs/view/123/")));
    return res;
};
const browserUser = await browserCall("203.0.113.9");
const browserAdmin = await browserCall("127.0.0.1");

// Impressum und Datenschutz
const legalEmpty = new LegalHandler(baseDir, {});
const legalFull = new LegalHandler(baseDir, { LEGAL_NAME: "Max <script>alert(1)</script> Muster", LEGAL_STREET: "Weg 1", LEGAL_CITY: "12345 Ort", LEGAL_EMAIL: "max@example.de", LEGAL_PHONE: "+49 1" });
const impressumEmpty = await legalEmpty.render("impressum");
const impressumFull = await legalFull.render("impressum");
const privacyFull = await legalFull.render("datenschutz");
const legalUnknown = await legalFull.render("../server");
const legalTerms = await legalFull.render("agb");
const legalWithdrawal = await legalFull.render("widerruf");
const footerFull = legalFull.footerLine();
const footerEmpty = legalEmpty.footerLine();

// Ersetzen eigener Textdateien (KI-Texte des Anschreibens)
const replaceDoc = async (userId, link, content, address = "203.0.113.9", headers = {}) => {
    const req = Readable.from([Buffer.from(content)]);
    req.headers = headers;
    req.socket = { remoteAddress: address };
    req.userId = userId;
    const res = jsonRes();
    await documents.handleReplaceDocument(req, res, new URL(`http://app/api/document?link=${encodeURIComponent(link)}`));
    return res;
};
const txtA = (await upload(userA, "ki-texte.txt", "alt")).body?.link || "";
const replaceOwn = await replaceDoc(userA, txtA, "neu");
const replaceStored = await store.crypto.readFile(store.resolveLink(txtA).filePath);
const replaceRaw = await fs.readFile(store.resolveLink(txtA).filePath);
const replaceForeign = await replaceDoc(userB, txtA, "boese");
const replaceForeignAdmin = await replaceDoc(userB, txtA, "boese", "127.0.0.1");
const replacePdf = await replaceDoc(userA, linkA, "x");
const replaceCross = await replaceDoc(userA, txtA, "x", "203.0.113.9", { "sec-fetch-site": "cross-site" });
const replaceMissing = await replaceDoc(userA, `/documents/${userA}/00000000-0000-0000-0000-000000000000.txt`, "x");
const replaceLegacy = await replaceDoc(userA, legacyLink, "x", "127.0.0.1");
const replaceAfter = await store.crypto.readFile(store.resolveLink(txtA).filePath);

const ownDelete = await remove(userA, linkA);
const ownGone = !(await exists(userA, linkA));

// Aufräumen: B 31 Tage nicht da -> gelöscht, A war gerade da -> bleibt
clock += 31 * 24 * 60 * 60 * 1000;
await store.touch(userA, true);
const removedUsers = await store.cleanup();
const dirOf = async id => fs.stat(path.join(tempDir, "documents", id)).then(() => true, () => false);
const aKept = await dirOf(userA);
const bRemoved = !(await dirOf(userB));
const legacyKept = await fs.stat(path.join(tempDir, "documents", "11111111-2222-3333-4444-555555555555.pdf")).then(() => true, () => false);
await fs.rm(tempDir, { recursive: true, force: true });

const checks = [
    ["Ersetzen: eigene Textdatei, wieder verschlüsselt gespeichert", replaceOwn.status === 200 && replaceStored.toString() === "neu" && !replaceRaw.toString().includes("neu")],
    ["Ersetzen: fremde Datei verweigert (auch für den Admin)", replaceForeign.status === 403 && replaceForeignAdmin.status === 403 && replaceAfter.toString() === "neu"],
    ["Ersetzen: nur Textdateien, keine Unterlagen (PDF)", replacePdf.status === 415],
    ["Ersetzen: fremde Herkunft, alte Dateien und fehlende Dateien abgewiesen", replaceCross.status === 403 && replaceLegacy.status === 403 && replaceMissing.status === 404],
    ["Adressen: lokale, private und reservierte Bereiche gesperrt (auch IPv6 und IPv4 in IPv6)", blockedOk.length === 0],
    ["Adressen: öffentliche Adressen erlaubt", allowedOk.length === 0],
    ["URL: nur http/https, keine Zugangsdaten, nur Standard-Ports, kein localhost, keine internen IPs (auch dezimal/hex)", rejectedWrong.length === 0],
    ["URL: normale öffentliche Adressen erlaubt", acceptedWrong.length === 0],

    ["Abruf: HTML wird geladen (UTF-8)", page.ok && page.status === 200 && page.text === "<h1>Stelle Ä</h1>"],
    ["Abruf: gzip wird entpackt", gzip.ok && gzip.text === "<p>gepackt</p>"],
    ["Abruf: Zeichensatz aus dem Header (ISO-8859-1)", latin1.ok && latin1.text === "Gäste"],
    ["Abruf: Weiterleitung auf dieselbe Seite folgt", redirected.ok && redirected.text === "<h1>Stelle Ä</h1>"],
    ["Abruf: Weiterleitung auf interne Adresse (DNS) gesperrt", !toInternal.ok && toInternal.status === 400],
    ["Abruf: Weiterleitung auf 127.0.0.1 gesperrt", !toLocalhost.ok && toLocalhost.status === 400],
    ["Abruf: Weiterleitungsschleife bricht ab", !loop.ok && loop.status === 502],
    ["Abruf: Bilder und andere Inhalte werden nicht geladen", !image.ok && image.status === 415],
    ["Abruf: zu große Seite bricht ab", !big.ok && big.status === 413],
    ["Abruf: gepackte Riesenseite bricht nach dem Entpacken ab", !bomb.ok && bomb.status === 413],
    ["Abruf: Zeitgrenze greift", !slow.ok && slow.status === 504],
    ["Abruf: Status der Zielseite wird weitergegeben (404)", missing.ok && missing.status === 404],
    ["Abruf: Name, der auf 127.0.0.1 zeigt, gesperrt (DNS-Trick)", !rebind.ok && rebind.status === 400],
    ["Abruf: unbekannte Domain meldet nicht erreichbar", !unknown.ok && unknown.status === 502],
    ["Abruf: IP-Adresse 127.0.0.1 direkt gesperrt", !literal.ok && literal.status === 400],

    ["Route: Abruf liefert Text mit Status 200", routeOk.status === 200 && routeOk.body === "<h1>Stelle Ä</h1>"],
    ["Route: interne Adresse mit Fehlermeldung (JSON, 400)", routeLocal.status === 400 && JSON.parse(routeLocal.body).error.includes("nicht erlaubt")],
    ["Route: Aufruf von fremder Seite abgelehnt (403)", routeCross.status === 403],
    ["Route: 404 der Zielseite kommt beim Browser an", routeMissing.status === 404],
    ["Route: zu viele Abrufe je Nutzer (429), andere Nutzer nicht betroffen", routeLimited.status === 429 && otherUser.status === 200],

    ["Zugriff: Admin nur direkt über localhost", admin],
    ["Zugriff: über Apache/nginx oder von außen kein Admin", notAdmin],
    ["Zugriff: IP des Nutzers hinter dem Webserver aus X-Forwarded-For", ipViaProxy],
    ["Zugriff: X-Forwarded-For von außen wird ignoriert", ipSpoofed],

    [`Auslieferung: Freigaben stimmen${accessWrong.length ? " (" + accessWrong.map(([value]) => value).join(", ") + ")" : ""}`, accessWrong.length === 0],
    ["Auslieferung: App öffentlich (/, js/)", serve.rootPublic === 200 && serve.appPublic === 200],
    ["Auslieferung: AI/, admin/, testdata/, server.js von außen nicht abrufbar (404)", [serve.aiPublic, serve.adminPublic, serve.testdataPublic, serve.serverPublic].every(code => code === 404)],
    ["Auslieferung: Admin (localhost) sieht AI/ und admin/", serve.aiAdmin === 200 && serve.adminAdmin === 200],
    ["Auslieferung: .git und node_modules auch für den Admin nicht", serve.gitAdmin === 404 && serve.modulesAdmin === 404],
    ["Auslieferung: ../ im Pfad führt nicht an der Sperre vorbei", serve.traversal === 404 && serve.encodedTraversal === 404],
    ["Auslieferung: kaputte Kodierung im Pfad ohne Serverfehler", serve.badEncoding === 404],

    ["Benutzer: erster Besuch bekommt Kennung als Cookie (HttpOnly, SameSite=Lax, 30 Tage)", /^[0-9a-f]{32}$/.test(firstId) && /^[A-Za-z0-9_-]{43}$/.test(token || "") && setCookie.includes("HttpOnly") && setCookie.includes("SameSite=Lax") && setCookie.includes(`Max-Age=${30 * 24 * 60 * 60}`) && !setCookie.includes("Secure")],
    ["Benutzer: gleiche Kennung = gleicher Benutzer, Cookie nicht bei jeder Anfrage neu", againId === firstId && !againRes.headers["Set-Cookie"]],
    ["Benutzer: Nutzung verlängert das Cookie (nach einer Stunde)", (laterRes.headers["Set-Cookie"] || "").includes(token)],
    ["Benutzer: über HTTPS (eigener Webserver) mit Secure, gefälschte Angabe von außen ignoriert", (httpsRes.headers["Set-Cookie"] || "").includes("Secure") && !(spoofRes.headers["Set-Cookie"] || "").includes("Secure")],
    ["Benutzer: ungültige Kennung ergibt einen neuen Benutzer", /^[0-9a-f]{32}$/.test(fakeId) && Boolean(fakeRes.headers["Set-Cookie"])],
    ["Dateien: Upload landet im eigenen Ordner", upA.status === 200 && linkA.startsWith(`/documents/${userA}/`) && linkA.endsWith(".pdf") && linkB.startsWith(`/documents/${userB}/`)],
    ["Dateien: HTML und andere nicht erlaubte Typen abgelehnt (415)", upHtml.status === 415],
    ["Dateien: Upload von fremder Seite abgelehnt (403)", upCross.status === 403],
    ["Dateien: eigene Datei vorhanden, fremde gilt als nicht vorhanden", ownExists === true && foreignExists === false],
    ["Dateien: fremde Datei löschen verweigert (403), sie bleibt erhalten", foreignDelete.status === 403 && bStillThere === true],
    ["Dateien: ../ im Link verweigert", traversalDelete.status === 403],
    ["Dateien: alte Dateien ohne Benutzer-Ordner nur für den Admin", legacyUser === false && legacyAdmin === true],
    ["Dateien: Abruf der eigenen Datei ja, fremde nein (auch nicht für den Admin)", serveOwn === 200 && serveForeign === 404 && serveForeignAdmin === 404],
    ["Dateien: alte Datei abrufen nur Admin; .lastseen nie", serveLegacyUser === 404 && serveLegacyAdmin === 200 && serveLastSeen === 404],
    ["Dateien: eigene Datei löschen", ownDelete.status === 200 && ownGone],
    ["Grenzen: Speicherplatz je Benutzer (507), Upload danach mit kleinerer Datei möglich", quota1.status === 200 && quotaBytes.status === 507 && quotaBytes.body.error.includes("Speicherplatz") && quota2.status === 200],
    ["Grenzen: Anzahl Dateien je Benutzer (507)", quotaFiles.status === 507 && quotaFiles.body.error.includes("Höchstens 2 Dateien")],
    ["Grenzen: Uploads je Zeit und Benutzer (429)", quotaRate.status === 429],
    ["Grenzen: belegter Speicher ohne .lastseen gezählt", usageC.files === 2 && usageC.bytes === 8],
    ["Grenzen: neues Cookie hebt die Grenze je IP nicht auf", ipRes1.status === 200 && ipRes2.status === 429],
    ["LinkedIn: Server-Chrome für Nutzer gesperrt, Hinweis aufs Lesezeichen, kein Abruf", browserUser.status === 403 && JSON.parse(browserUser.body).error.includes("Lesezeichen") && loaded.length === 1],
    ["LinkedIn: Admin darf den Server-Chrome nutzen", browserAdmin.status === 200 && browserAdmin.body.includes("LinkedIn")],
    ["Rechtstexte: fehlende Angaben markiert, keine Platzhalter oder Kommentare übrig", impressumEmpty.includes("[LEGAL_NAME in den Einstellungen eintragen]") && !impressumEmpty.includes("{{") && !impressumEmpty.includes("<!--")],
    ["Rechtstexte: Angaben eingesetzt, HTML darin unschädlich", impressumFull.includes("12345 Ort") && impressumFull.includes('href="mailto:max@example.de"') && impressumFull.includes("Telefon: +49 1") && impressumFull.includes("&lt;script&gt;") && !impressumFull.includes("<script>")],
    ["Rechtstexte: Datenschutz nennt Cookies, 30-Tage-Löschung und netcup", privacyFull.includes("bm_user") && privacyFull.includes("bm_session") && privacyFull.includes("30 Tagen ohne Nutzung") && privacyFull.includes("Emmy-Noether-Straße 10") && !privacyFull.includes("{{")],
    ["Rechtstexte: nur Impressum, Datenschutz, AGB und Widerrufsbelehrung abrufbar", legalUnknown === null && legalTerms?.includes("Allgemeine Geschäftsbedingungen") && legalWithdrawal?.includes("Muster-Widerrufsformular") && !legalTerms.includes("MUSTER - MUSS")],
    ["Footer: Firmendaten einzeilig aus den Einstellungen, leer wenn nichts eingestellt", footerFull === "Max <script>alert(1)</script> Muster · Weg 1 · 12345 Ort · max@example.de" && footerEmpty === ""],
    ["Aufräumen: nach 30 Tagen ohne Nutzung wird der Ordner gelöscht, aktive und alte Dateien bleiben", bRemoved && aKept && legacyKept && removedUsers.includes(userB) && !removedUsers.includes(userA)]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
