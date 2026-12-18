import http from "node:http";
import net from "node:net";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Cbor } from "../server/account/Cbor.js";
import { Totp } from "../server/account/Totp.js";
import { WebAuthn } from "../server/account/WebAuthn.js";
import { Mailer } from "../server/account/Mailer.js";
import { SyncStore } from "../server/account/SyncStore.js";
import { AccountStore } from "../server/account/AccountStore.js";
import { AccountHandler } from "../server/account/AccountHandler.js";
import { MailPreferences } from "../server/account/MailPreferences.js";
import { UserStore } from "../server/UserStore.js";
import { UserSession } from "../server/UserSession.js";
import { DocumentHandler } from "../server/DocumentHandler.js";

// Prüft die Anmeldung (E-Mail-Link, Passkey, Code-App, Wiederherstellungscodes, Sitzung), den Mailversand
// (SMTP gegen einen nachgemachten Mailserver), den Abgleich und die Übernahme der Dateien ins Konto.
// Der Passkey wird im Test mit einem eigenen Schlüsselpaar nachgemacht.

// ---------- CBOR (Kodierer nur für den Test) ----------
function cborEncode(value) {
    const head = (major, length) => {
        if (length < 24) return Buffer.from([(major << 5) | length]);
        if (length < 256) return Buffer.from([(major << 5) | 24, length]);
        if (length < 65536) { const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(length, 1); return b; }
        const b = Buffer.alloc(5); b[0] = (major << 5) | 26; b.writeUInt32BE(length, 1); return b;
    };
    if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
    if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
    if (typeof value === "string") { const b = Buffer.from(value); return Buffer.concat([head(3, b.length), b]); }
    if (Array.isArray(value)) return Buffer.concat([head(4, value.length), ...value.map(cborEncode)]);
    if (value instanceof Map) return Buffer.concat([head(5, value.size), ...[...value].flatMap(([k, v]) => [cborEncode(k), cborEncode(v)])]);
    if (value === true) return Buffer.from([0xf5]);
    if (value === false) return Buffer.from([0xf4]);
    return Buffer.from([0xf6]);
}

// ---------- Nachgemachter Passkey ----------
class FakeAuthenticator {
    constructor(type = "ec") {
        this.type = type;
        this.keys = type === "ed" ? crypto.generateKeyPairSync("ed25519") : crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
        this.id = crypto.randomBytes(16);
        this.counter = 0;
    }
    cose() {
        const jwk = this.keys.publicKey.export({ format: "jwk" });
        if (this.type === "ed") return new Map([[1, 1], [3, -8], [-1, 6], [-2, Buffer.from(jwk.x, "base64url")]]);
        return new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]);
    }
    authData(rpId, attested) {
        const flags = 0x01 | 0x04 | (attested ? 0x40 : 0);
        const counter = Buffer.alloc(4); counter.writeUInt32BE(this.counter);
        const parts = [crypto.createHash("sha256").update(rpId).digest(), Buffer.from([flags]), counter];
        if (attested) {
            const length = Buffer.alloc(2); length.writeUInt16BE(this.id.length);
            parts.push(Buffer.alloc(16), length, this.id, cborEncode(this.cose()));
        }
        return Buffer.concat(parts);
    }
    clientData(type, challenge, origin) {
        return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
    }
    create(options, origin) {
        const clientDataJSON = this.clientData("webauthn.create", options.challenge, origin);
        const attestationObject = cborEncode(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", this.authData(options.rp.id, true)]]));
        return { id: this.id.toString("base64url"), type: "public-key", response: { clientDataJSON: clientDataJSON.toString("base64url"), attestationObject: attestationObject.toString("base64url") } };
    }
    get(options, origin, { counter = true } = {}) {
        if (counter) this.counter++;
        const clientDataJSON = this.clientData("webauthn.get", options.challenge, origin);
        const authData = this.authData(options.rpId, false);
        const signed = Buffer.concat([authData, crypto.createHash("sha256").update(clientDataJSON).digest()]);
        const signature = this.type === "ed" ? crypto.sign(null, signed, this.keys.privateKey) : crypto.sign("sha256", signed, this.keys.privateKey);
        return { id: this.id.toString("base64url"), type: "public-key", response: { clientDataJSON: clientDataJSON.toString("base64url"), authenticatorData: authData.toString("base64url"), signature: signature.toString("base64url"), userHandle: null } };
    }
}

const failMessage = fn => { try { fn(); return null; } catch (error) { return error.message; } };

// ---------- CBOR, TOTP ----------
const cborValue = Cbor.decode(cborEncode(new Map([["a", [1, -5, Buffer.from([1, 2])]], [3, "x"], [-2, true]])));
const cborOk = cborValue.get("a")[1] === -5 && cborValue.get("a")[2][1] === 2 && cborValue.get(3) === "x" && cborValue.get(-2) === true;
const rfcSecret = Totp.toBase32(Buffer.from("12345678901234567890"));
const rfcCode = Totp.code(rfcSecret, Math.floor(59 / 30));
const totpSecret = Totp.createSecret();
const now0 = Date.parse("2026-12-10T12:00:00Z");
const currentCode = Totp.code(totpSecret, Totp.step(now0));
const verifyStep = Totp.verify(totpSecret, currentCode, -1, now0);
const replay = Totp.verify(totpSecret, currentCode, verifyStep, now0);
const late = Totp.verify(totpSecret, currentCode, -1, now0 + 31000);
const tooLate = Totp.verify(totpSecret, currentCode, -1, now0 + 95000);

// ---------- WebAuthn ----------
const rp = { rpId: "bewerbung.example.de", origin: "https://bewerbung.example.de" };
const auth = new FakeAuthenticator();
const regOptions = WebAuthn.registrationOptions({ ...rp, challenge: WebAuthn.challenge(), userHandle: "u", email: "a@b.de" });
const registration = WebAuthn.verifyRegistration(auth.create(regOptions, rp.origin), { challenge: regOptions.challenge, ...rp });
const passkey = { publicKey: registration.publicKey, alg: registration.alg, counter: registration.counter };
const authOptions = WebAuthn.authenticationOptions({ rpId: rp.rpId, challenge: WebAuthn.challenge() });
const login = WebAuthn.verifyAuthentication(auth.get(authOptions, rp.origin), { challenge: authOptions.challenge, ...rp, passkey });
const wrongOrigin = failMessage(() => WebAuthn.verifyAuthentication(auth.get(authOptions, "https://boese.example"), { challenge: authOptions.challenge, ...rp, passkey }));
const wrongChallenge = failMessage(() => WebAuthn.verifyAuthentication(auth.get({ ...authOptions, challenge: "abc" }, rp.origin), { challenge: authOptions.challenge, ...rp, passkey }));
const wrongRp = failMessage(() => WebAuthn.verifyAuthentication(auth.get({ ...authOptions, rpId: "boese.example" }, rp.origin), { challenge: authOptions.challenge, ...rp, passkey }));
const otherKey = new FakeAuthenticator();
otherKey.id = auth.id;
const badSignature = failMessage(() => WebAuthn.verifyAuthentication(otherKey.get(authOptions, rp.origin), { challenge: authOptions.challenge, ...rp, passkey }));
const replayCounter = failMessage(() => WebAuthn.verifyAuthentication(auth.get(authOptions, rp.origin, { counter: false }), { challenge: authOptions.challenge, ...rp, passkey: { ...passkey, counter: auth.counter } }));
const ed = new FakeAuthenticator("ed");
const edReg = WebAuthn.verifyRegistration(ed.create(regOptions, rp.origin), { challenge: regOptions.challenge, ...rp });
const edLogin = WebAuthn.verifyAuthentication(ed.get(authOptions, rp.origin), { challenge: authOptions.challenge, ...rp, passkey: { publicKey: edReg.publicKey, alg: edReg.alg, counter: 0 } });

// ---------- SMTP gegen nachgemachten Mailserver ----------
const smtpLog = [];
let smtpData = "";
const smtpServer = net.createServer(socket => {
    let inData = false;
    let buffer = "";
    socket.write("220 test ESMTP\r\n");
    socket.on("data", chunk => {
        buffer += chunk.toString();
        let index;
        while ((index = buffer.indexOf("\r\n")) !== -1) {
            const line = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            if (inData) {
                if (line === ".") { inData = false; socket.write("250 OK queued\r\n"); } else smtpData += line + "\n";
                continue;
            }
            smtpLog.push(line);
            if (line.startsWith("EHLO")) socket.write("250-test\r\n250-AUTH PLAIN LOGIN\r\n250 OK\r\n");
            else if (line.startsWith("AUTH PLAIN")) socket.write(Buffer.from(line.slice(11), "base64").toString() === "\0user@test.de\0geheim" ? "235 OK\r\n" : "535 Falsch\r\n");
            else if (line.startsWith("MAIL FROM") || line.startsWith("RCPT TO")) socket.write("250 OK\r\n");
            else if (line === "DATA") { inData = true; socket.write("354 go\r\n"); }
            else if (line === "QUIT") { socket.write("221 Tschüss\r\n"); socket.end(); }
        }
    });
});
await new Promise(resolve => smtpServer.listen(0, "127.0.0.1", resolve));
const mailer = new Mailer({ host: "127.0.0.1", port: smtpServer.address().port, user: "user@test.de", pass: "geheim", from: "Bewerbungsmanager <app@test.de>", tls: "none" });
const sendResult = await mailer.send({ to: "nutzer@example.de", subject: "Prüfung äöü", text: "Hallo Jörg\n.Punkt am Anfang\nLink: https://x/#/konto" });
smtpServer.close();
const bodyBase64 = smtpData.split("\n\n").slice(1).join("").replace(/\n/g, "");
const smtpOk = sendResult.sent && smtpLog.includes("MAIL FROM:<app@test.de>") && smtpLog.includes("RCPT TO:<nutzer@example.de>")
    && smtpData.includes("Subject: =?UTF-8?B?") && Buffer.from(bodyBase64, "base64").toString().includes("Hallo Jörg\n.Punkt am Anfang");

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-account-"));
const outbox = new Mailer({ host: "", outboxDir: path.join(tempDir, "mail"), log: () => {} });
const outboxResult = await outbox.send({ to: "a@b.de", subject: "x", text: "Link" });
const outboxOk = !outboxResult.sent && (await fs.readFile(outboxResult.file, "utf-8")).includes("To: a@b.de");

// ---------- Abgleich ----------
let syncNow = Date.parse("2026-12-10T12:00:00Z");
const syncStore = new SyncStore(new AccountStore(tempDir), () => syncNow);
const syncAccount = "0123456789abcdef0123456789abcdef";
const t = minutes => new Date(Date.parse("2026-12-10T10:00:00Z") + minutes * 60000).toISOString();
await syncStore.merge(syncAccount, { records: [{ id: "a", updatedAt: t(1), v: 1 }, { id: "b", updatedAt: t(1), v: 1 }, { id: "c", updatedAt: t(1) }] });
const merged1 = await syncStore.merge(syncAccount, { records: [{ id: "a", updatedAt: t(0), v: 0 }, { id: "b", updatedAt: t(5), v: 2 }, { id: "d" }], deleted: { c: Date.parse(t(3)) } });
const merged2 = await syncStore.merge(syncAccount, { records: [{ id: "c", updatedAt: t(10), wieder: true }], deleted: { b: Date.parse(t(2)) } });
const byId = list => Object.fromEntries(list.records.map(record => [record.id, record]));
const m1 = byId(merged1); const m2 = byId(merged2);
syncNow += 200 * 24 * 60 * 60 * 1000;
await syncStore.merge(syncAccount, { records: [], deleted: { x: syncNow } });
const pruned = await syncStore.read(syncAccount);

// ---------- Ablauf über HTTP ----------
let clock = Date.parse("2026-12-10T12:00:00Z");
const now = () => clock;
const mails = [];
const userStore = new UserStore(tempDir, now);
const handler = new AccountHandler({ dataDir: path.join(tempDir, "data"), userStore, now, mailer: { send: async mail => { mails.push(mail); return { sent: true }; } } });
const userSession = new UserSession(now);
const documents = new DocumentHandler(tempDir, userStore);
const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    req.anonUserId = userSession.resolve(req, res);
    const account = await handler.resolve(req, res);
    req.userId = account ? account.documentsId : req.anonUserId;
    if (url.pathname === "/api/upload") return documents.handleUploadDocument(req, res);
    if (!(await handler.handle(req, res, url.pathname, req.method))) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const origin = base;
const rpId = "127.0.0.1";

class Browser {
    constructor() { this.cookies = {}; }
    async call(pathName, body, method = "POST") {
        const headers = { cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ") };
        if (method === "POST") headers["content-type"] = "application/json";
        const response = await fetch(base + pathName, { method, headers, body: method === "POST" ? JSON.stringify(body ?? {}) : undefined });
        for (const cookie of response.headers.getSetCookie()) {
            const [pair] = cookie.split(";");
            const [name, ...rest] = pair.split("=");
            const value = rest.join("=");
            if (/Max-Age=0/.test(cookie)) delete this.cookies[name]; else this.cookies[name] = value;
        }
        return { status: response.status, body: await response.json().catch(() => null), setCookie: response.headers.getSetCookie() };
    }
    async upload(name, content) {
        const response = await fetch(base + "/api/upload", { method: "POST", headers: { "x-original-filename": name, cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ") }, body: content });
        for (const cookie of response.headers.getSetCookie()) { const [pair] = cookie.split(";"); const [n, ...r] = pair.split("="); this.cookies[n] = r.join("="); }
        return response.json();
    }
}
const tokenFromMail = () => /#\/konto\/link\/([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];

const pc = new Browser();
const anonFile = await pc.upload("Lebenslauf.pdf", "CV-INHALT");
const badEmail = await pc.call("/api/account/start", { email: "keine-adresse" });
const start = await pc.call("/api/account/start", { email: " Joerg@Example.DE " });
const firstMail = mails.at(-1);
const token = tokenFromMail();
const linked = await pc.call("/api/account/link", { token });
const reused = await pc.call("/api/account/link", { token });
const meBefore = await pc.call("/api/account/me", null, "GET");

// Einrichtung mit Code-App
const setup = await pc.call("/api/account/totp/setup", { pending: linked.body.pending });
const secret = setup.body.secret.replace(/\s/g, "");
const wrongCode = await pc.call("/api/account/totp/confirm", { pending: linked.body.pending, code: "000000" });
const confirmed = await pc.call("/api/account/totp/confirm", { pending: linked.body.pending, code: Totp.code(secret, Totp.step(clock)) });
const sessionCookie = confirmed.setCookie.find(cookie => cookie.startsWith("bm_session="));
const meAfter = await pc.call("/api/account/me", null, "GET");
const recoveryCodes = confirmed.body.recoveryCodes ?? [];
const fileMoved = await fs.stat(path.join(tempDir, "documents", meAfter.body.documentsId, anonFile.link.split("/").pop())).then(() => true, () => false);

// Abgleich
const syncUp = await pc.call("/api/sync", { records: [{ id: "app-1", updatedAt: t(1), company: { name: "Firma" } }], deleted: {} });
const syncAnon = await new Browser().call("/api/sync", { records: [] });

// Passkey hinzufügen (angemeldet)
const device = new FakeAuthenticator();
const addOptions = await pc.call("/api/account/passkey/register-options", {});
const added = await pc.call("/api/account/passkey/register", { credential: device.create(addOptions.body, origin) });
const duplicateOptions = await pc.call("/api/account/passkey/register-options", {});

// Abmelden
const logout = await pc.call("/api/account/logout", {});
const meLoggedOut = await pc.call("/api/account/me", null, "GET");

// Zweites Gerät: Schnell-Anmeldung mit Passkey (ohne E-Mail)
const phone = new Browser();
const quickOptions = await phone.call("/api/account/passkey/login-options", {});
const quick = await phone.call("/api/account/passkey/login", { challengeId: quickOptions.body.challengeId, credential: device.get(quickOptions.body.options, origin) });
const phoneSync = await phone.call("/api/sync", { records: [], deleted: {} });
const challengeReuse = await phone.call("/api/account/passkey/login", { challengeId: quickOptions.body.challengeId, credential: device.get(quickOptions.body.options, origin) });

// Abbestellbare E-Mails: Mein Konto → E-Mails, Abbestell-Seite (Schlüssel aus dem Link), One-Click (RFC 8058)
const mailMe = await phone.call("/api/account/me", null, "GET");
const mailOff = await phone.call("/api/account/mail-settings", { topics: { service: false, unbekannt: false } });
const mailAccount = await handler.accounts.findByEmail("joerg@example.de");
const mailKey = await MailPreferences.key(handler.accounts, mailAccount);
const mailKeyAgain = await MailPreferences.key(handler.accounts, await handler.accounts.get(mailAccount.id));
const stranger = new Browser();
const unsubInfo = await stranger.call("/api/account/mail/unsubscribe", { key: mailKey, topic: "service", action: "info" });
const unsubOn = await stranger.call("/api/account/mail/unsubscribe", { key: mailKey, topic: "service", action: "on" });
const unsubWrong = await stranger.call("/api/account/mail/unsubscribe", { key: `${mailAccount.id}.${"x".repeat(32)}`, topic: "service", action: "off" });
const oneClickGet = await fetch(`${base}/api/mail/unsubscribe?t=service&k=${encodeURIComponent(mailKey)}`, { redirect: "manual" });
const stillOn = MailPreferences.wants(await handler.accounts.get(mailAccount.id), "service");
const oneClickPost = await fetch(`${base}/api/mail/unsubscribe?t=service&k=${encodeURIComponent(mailKey)}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "sec-fetch-site": "cross-site" }, body: "List-Unsubscribe=One-Click" });
const oneClickWrong = await fetch(`${base}/api/mail/unsubscribe?t=service&k=${encodeURIComponent(mailAccount.id + ".falsch-falsch-falsch-falsch")}`, { method: "POST", body: "List-Unsubscribe=One-Click" });
const mailMeAfter = await phone.call("/api/account/me", null, "GET");

// Testmodus für Bewerbungs-Mails: eigene Adresse sofort, fremde nur mit Code; Fehlversuche begrenzt
// (Mail-Grenze je Adresse/IP hier nicht mitzählen - die folgenden Tests rechnen damit)
const savedLimiters = [handler.mailIpLimiter, handler.mailLimiter];
handler.mailIpLimiter = handler.mailLimiter = { allow: () => true };
const testOwn = await phone.call("/api/account/mail-test/start", { email: "Joerg@Example.de" });
const testOnWithout = await new Browser().call("/api/account/mail-test", { enabled: true });
const testOn = await phone.call("/api/account/mail-test", { enabled: true });
const mailsBeforeTest = mails.length;
const testOther = await phone.call("/api/account/mail-test/start", { email: "test@firma-test.de" });
const testMail = mails[mails.length - 1];
const testCode = /Bestätigungscode: (\d{6})/.exec(testMail?.text ?? "")?.[1];
const testWrong = await phone.call("/api/account/mail-test/verify", { code: testCode === "000000" ? "111111" : "000000" });
const testMeMid = await phone.call("/api/account/me", null, "GET");
const testOk = await phone.call("/api/account/mail-test/verify", { code: testCode });
const testAgain = await phone.call("/api/account/mail-test/verify", { code: testCode });
const testOff = await phone.call("/api/account/mail-test", { enabled: false });
const testRemoved = await phone.call("/api/account/mail-test", { remove: true });
const testOnNoAddress = await phone.call("/api/account/mail-test", { enabled: true });
const mailTestOk = (testOwn.body.mailTest?.email === "joerg@example.de" && !testOwn.body.mailTest.enabled && testOnWithout.status === 401 && testOn.body.mailTest.enabled
    && mails.length === mailsBeforeTest + 1 && testMail.to === "test@firma-test.de" && testCode && testOther.body.mailTest.pendingEmail === "test@firma-test.de"
    && testOther.body.mailTest.email === "joerg@example.de" && testWrong.status === 400 && testMeMid.body.mailTest.email === "joerg@example.de"
    && testOk.body.mailTest?.email === "test@firma-test.de" && testOk.body.mailTest.enabled && testAgain.status === 400
    && !testOff.body.mailTest.enabled && testRemoved.body.mailTest.email === "" && testOnNoAddress.status === 400);
let testLocked = null;
await phone.call("/api/account/mail-test/start", { email: "test2@firma-test.de" });
for (let i = 0; i < 6; i++) testLocked = await phone.call("/api/account/mail-test/verify", { code: "999999" });
const mailTestLockOk = testLocked.status === 429;
await phone.call("/api/account/mail-test", { remove: true });

[handler.mailIpLimiter, handler.mailLimiter] = savedLimiters;

// Anmelden per Link + Code-App (zweiter Faktor)
await pc.call("/api/account/start", { email: "joerg@example.de" });
const link2 = await pc.call("/api/account/link", { token: tokenFromMail() });
clock += 60000;
const totpLogin = await pc.call("/api/account/totp/login", { pending: link2.body.pending, code: Totp.code(secret, Totp.step(clock)) });
await pc.call("/api/account/logout", {});

// Anmelden per Link + Wiederherstellungscode; Code nur einmal
await pc.call("/api/account/start", { email: "joerg@example.de" });
const link3 = await pc.call("/api/account/link", { token: tokenFromMail() });
const recovery = await pc.call("/api/account/recovery/login", { pending: link3.body.pending, code: recoveryCodes[0].toLowerCase() });
await pc.call("/api/account/logout", {});
await pc.call("/api/account/start", { email: "joerg@example.de" });
const link4 = await pc.call("/api/account/link", { token: tokenFromMail() });
const recoveryAgain = await pc.call("/api/account/recovery/login", { pending: link4.body.pending, code: recoveryCodes[0] });

// Fehlversuche begrenzt
const attempts = [];
for (let index = 0; index < 6; index++) attempts.push((await pc.call("/api/account/totp/login", { pending: link4.body.pending, code: "111111" })).status);

// Link abgelaufen
await pc.call("/api/account/start", { email: "joerg@example.de" });
const oldToken = tokenFromMail();
clock += 31 * 60000;
const expired = await pc.call("/api/account/link", { token: oldToken });

// Neues Konto: Einrichtung mit Passkey
const other = new Browser();
await other.call("/api/account/start", { email: "zweite@example.de" });
const otherLink = await other.call("/api/account/link", { token: tokenFromMail() });
const otherKey2 = new FakeAuthenticator("ed");
const otherOptions = await other.call("/api/account/passkey/register-options", { pending: otherLink.body.pending });
const otherSetup = await other.call("/api/account/passkey/register", { pending: otherLink.body.pending, credential: otherKey2.create(otherOptions.body, origin) });
const otherSync = await other.call("/api/sync", { records: [], deleted: {} });
// fremder Passkey für fremdes Konto im zweiten Schritt
await other.call("/api/account/logout", {});
await other.call("/api/account/start", { email: "zweite@example.de" });
const otherLink2 = await other.call("/api/account/link", { token: tokenFromMail() });
const crossOptions = await other.call("/api/account/passkey/login-options", { pending: otherLink2.body.pending });
const crossLogin = await other.call("/api/account/passkey/login", { challengeId: crossOptions.body.challengeId, pending: otherLink2.body.pending, credential: device.get(crossOptions.body.options, origin) });

// Fremde Seite
const crossSite = await fetch(base + "/api/account/start", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: "{}" });

// Konto löschen
const del = new Browser();
const delOptions = await del.call("/api/account/passkey/login-options", {});
await del.call("/api/account/passkey/login", { challengeId: delOptions.body.challengeId, credential: device.get(delOptions.body.options, origin) });
const deleteWrong = await del.call("/api/account/delete", { email: "falsch@example.de" });
const deleteOk = await del.call("/api/account/delete", { email: "joerg@example.de" });
const afterDelete = await phone.call("/api/account/me", null, "GET");
const docsGone = await fs.stat(path.join(tempDir, "documents", meAfter.body.documentsId)).then(() => false, () => true);
const loginAfterDelete = await new Browser().call("/api/account/passkey/login-options", {});

// ---------- Zugang verloren: Wiederherstellung mit Wartezeit ----------
const lost = new Browser();
await lost.call("/api/account/start", { email: "verloren@example.de" });
const lostLink = await lost.call("/api/account/link", { token: tokenFromMail() });
const lostSetup = await lost.call("/api/account/totp/setup", { pending: lostLink.body.pending });
const lostSecret = lostSetup.body.secret.replace(/\s/g, "");
await lost.call("/api/account/totp/confirm", { pending: lostLink.body.pending, code: Totp.code(lostSecret, Totp.step(clock)) });
await lost.call("/api/sync", { records: [{ id: "bleibt", updatedAt: t(1) }], deleted: {} });
const otherDevice = new Browser();
await otherDevice.call("/api/account/start", { email: "verloren@example.de" });
const odLink = await otherDevice.call("/api/account/link", { token: tokenFromMail() });
clock += 60000;
await otherDevice.call("/api/account/totp/login", { pending: odLink.body.pending, code: Totp.code(lostSecret, Totp.step(clock)) });
await lost.call("/api/account/logout", {});

// anfordern (nur mit Link)
const noPending = await lost.call("/api/account/access-recovery", { pending: "falsch" });
await lost.call("/api/account/start", { email: "verloren@example.de" });
const rLink = await lost.call("/api/account/link", { token: tokenFromMail() });
const mailsBefore = mails.length;
const requested = await lost.call("/api/account/access-recovery", { pending: rLink.body.pending });
const requestMail = mails.at(-1);
const requestedAgain = await lost.call("/api/account/access-recovery", { pending: rLink.body.pending });
const requestMailCount = mails.length - mailsBefore;

// zu früh: noch zweiter Schritt, Hinweis auf Zeitpunkt
clock += 24 * 60 * 60 * 1000;
await lost.call("/api/account/start", { email: "verloren@example.de" });
const early = await lost.call("/api/account/link", { token: tokenFromMail() });

// echter Besitzer meldet sich an -> abgebrochen
const owner = new Browser();
await owner.call("/api/account/start", { email: "verloren@example.de" });
const ownerLink = await owner.call("/api/account/link", { token: tokenFromMail() });
const ownerLogin = await owner.call("/api/account/totp/login", { pending: ownerLink.body.pending, code: Totp.code(lostSecret, Totp.step(clock)) });
const cancelMail = mails.at(-1);
await owner.call("/api/account/start", { email: "verloren@example.de" });
const afterCancel = await owner.call("/api/account/link", { token: tokenFromMail() });

// erneut anfordern, 72 Stunden warten -> zurückgesetzt, alle Geräte abgemeldet, Daten bleiben
const again = await lost.call("/api/account/access-recovery", { pending: afterCancel.body.pending });
const againMail = mails.at(-1);
clock += 71 * 60 * 60 * 1000;
await handler.cleanup();
const linkTooEarly = mails.some(mail => mail.subject.startsWith("Zugang jetzt neu einrichten"));
clock += 60 * 60 * 1000 + 60000;
await handler.cleanup();
const linkMail = mails.at(-1);
const linkMailCount = () => mails.filter(mail => mail.subject.startsWith("Zugang jetzt neu einrichten")).length;
await handler.cleanup();
const linkOnce = linkMailCount() === 1;
clock += 23 * 60 * 60 * 1000;     // 23 Stunden später: Link (24 Stunden) gilt noch
const ready = await lost.call("/api/account/link", { token: tokenFromMail() });
const reuse = await lost.call("/api/account/link", { token: /#\/konto\/link\/([A-Za-z0-9_-]+)/.exec(linkMail.text)[1] });
const resetMail = mails.at(-1);
const ownerAfterReset = await owner.call("/api/account/me", null, "GET");
const deviceAfterReset = await otherDevice.call("/api/account/me", null, "GET");
const newSetup = await lost.call("/api/account/totp/setup", { pending: ready.body.pending });
const newSecret = newSetup.body.secret.replace(/\s/g, "");
const newConfirm = await lost.call("/api/account/totp/confirm", { pending: ready.body.pending, code: Totp.code(newSecret, Totp.step(clock)) });
const dataKept = await lost.call("/api/sync", { records: [], deleted: {} });
// Link verfällt nach 24 Stunden
const expiringLink = await handler.sendRecoveryLink(await handler.accounts.findByEmail("verloren@example.de"), "http://localhost");
clock += 24 * 60 * 60 * 1000 + 60000;
const recoveryExpired = await new Browser().call("/api/account/link", { token: /#\/konto\/link\/([A-Za-z0-9_-]+)/.exec(expiringLink)[1] });

// ---------- Aufräumen: fertige Konten bleiben, angefangene nach 30 Tagen weg, Zahlung abgelaufen -> 60 Tage ----------
const day = 24 * 60 * 60 * 1000;
const makeAccount = async email => {
    const browser = new Browser();
    await browser.call("/api/account/start", { email });
    const link = await browser.call("/api/account/link", { token: tokenFromMail() });
    const setup = await browser.call("/api/account/totp/setup", { pending: link.body.pending });
    await browser.call("/api/account/totp/confirm", { pending: link.body.pending, code: Totp.code(setup.body.secret.replace(/\s/g, ""), Totp.step(clock)) });
    return browser;
};
const idle = await makeAccount("ruhend@example.de");
const idleUpload = await idle.upload("Anschreiben.pdf", "ANSCHREIBEN");
const idleMe = await idle.call("/api/account/me", null, "GET");
await idle.call("/api/account/logout", {});
const unfinished = new Browser();
await unfinished.call("/api/account/start", { email: "angefangen@example.de" });
await unfinished.call("/api/account/link", { token: tokenFromMail() });
clock += 31 * day;
const removedIdle = await handler.cleanup();
const idleFileKept = await fs.stat(path.join(tempDir, "documents", idleMe.body.documentsId)).then(() => true, () => false);

// Admin: Zahlung erfassen (nur direkt über localhost, nur mit Freigabe des Benutzers)
const admin = new Browser();
const notAdmin = await fetch(base + "/api/account/admin/paid", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4" }, body: JSON.stringify({ email: "ruhend@example.de", paidUntil: "2027-01-01" }) });
const paidDate = new Date(clock).toISOString().slice(0, 10);
const withoutConsent = await admin.call("/api/account/admin/paid", { email: "ruhend@example.de", paidUntil: paidDate });
// Freigabe für den Test direkt setzen (der Benutzer ist abgemeldet; der Weg über die Oberfläche wird unten geprüft)
const grantDirect = async email => {
    const account = await handler.accounts.findByEmail(email);
    await handler.accounts.update(account.id, data => { data.adminAccess = { fields: ["paidUntil"], until: new Date(clock + 3650 * day).toISOString(), grantedAt: new Date(clock).toISOString() }; });
};
await grantDirect("ruhend@example.de");
const paid = await admin.call("/api/account/admin/paid", { email: "ruhend@example.de", paidUntil: paidDate });
const list = await admin.call("/api/account/admin/list", null, "GET");
const renew = await makeAccount("verlaengert@example.de");
await grantDirect("verlaengert@example.de");
await admin.call("/api/account/admin/paid", { email: "verlaengert@example.de", paidUntil: paidDate });

// Freigabe über das Konto: Benutzer erlaubt E-Mail und Laufzeit, Admin ändert, Benutzer bekommt Mail; anderes bleibt gesperrt
const helpMe = await renew.call("/api/account/me", null, "GET");
const grantTooLong = await renew.call("/api/account/admin-access", { fields: ["email"], until: new Date(clock + 40 * day).toISOString().slice(0, 10) });
const grantNone = await renew.call("/api/account/admin-access", { fields: [], until: new Date(clock + 5 * day).toISOString().slice(0, 10) });
const grant = await renew.call("/api/account/admin-access", { fields: ["email", "paidUntil", "unbekannt"], until: new Date(clock + 5 * day).toISOString().slice(0, 10) });
const renewId = (await handler.accounts.findByEmail("verlaengert@example.de")).id;
const mailsBeforeEdit = mails.length;
const forbiddenReset = await admin.call("/api/account/admin/update", { id: renewId, changes: { resetLogin: true } });
const edit = await admin.call("/api/account/admin/update", { id: renewId, changes: { email: "neu@example.de", paidUntil: "" } });
const editMails = mails.slice(mailsBeforeEdit).map(mail => mail.to).sort().join(",");
const afterEdit = (await renew.call("/api/account/me", null, "GET")).body;
const oldGone = await handler.accounts.findByEmail("verlaengert@example.de");
const taken = await admin.call("/api/account/admin/update", { id: renewId, changes: { email: "ruhend@example.de" } });
await admin.call("/api/account/admin/update", { id: renewId, changes: { email: "verlaengert@example.de", paidUntil: paidDate } });
// "Löschung am" folgt "Bezahlt bis" (+60 Tage, auch in der Zukunft); leer, wenn Bezahlt bis leer ist
const listOf = async () => (await admin.call("/api/account/admin/list", null, "GET")).body.accounts.find(account => account.id === renewId);
const listPlanned = await listOf();
await admin.call("/api/account/admin/update", { id: renewId, changes: { paidUntil: "" } });
const listCleared = await listOf();
await admin.call("/api/account/admin/update", { id: renewId, changes: { paidUntil: paidDate } });
const plannedOk = Date.parse(listPlanned.deleteAt) - Date.parse(listPlanned.paidUntil) === 60 * day && listPlanned.deleteRunning === false
    && listCleared.paidUntil === null && listCleared.deleteAt === null;
const revoke = await renew.call("/api/account/admin-access/revoke", {});
const afterRevoke = await admin.call("/api/account/admin/update", { id: renewId, changes: { paidUntil: "" } });
await grantDirect("verlaengert@example.de");
const consentOk = withoutConsent.status === 403 && grantTooLong.status === 400 && grantNone.status === 400 && grant.status === 200
    && grant.body.adminAccess.fields.join(",") === "email,paidUntil"
    && forbiddenReset.status === 403 && edit.status === 200 && edit.body.changed.length === 2
    && editMails === "neu@example.de,verlaengert@example.de" && afterEdit.email === "neu@example.de" && afterEdit.paidUntil === null
    && afterEdit.adminChanges.length === 2 && afterEdit.adminAccess?.fields.length === 2 && !oldGone
    && taken.status === 409 && revoke.status === 200 && afterRevoke.status === 403;

// paidUntil = Ende des Tages paidDate (23:59 MEZ); Tage ab dort zählen
const paidUntilMs = Date.parse(list.body.accounts.find(account => account.email === "ruhend@example.de").paidUntil);
const subjects = () => mails.filter(mail => mail.to === "ruhend@example.de").map(mail => mail.subject);
const at = async days => { clock = paidUntilMs + days * day + 60000; await handler.cleanup(); return subjects().length; };
const mailsStart = subjects().length;
const d19 = await at(19);
const d20 = await at(20);
const d20b = await at(20.5);
await admin.call("/api/account/admin/paid", { email: "verlaengert@example.de", paidUntil: new Date(clock + 365 * day).toISOString().slice(0, 10) });
const d40 = await at(40);
const meExpired = (await admin.call("/api/account/admin/list", null, "GET")).body.accounts.find(account => account.email === "ruhend@example.de");
const d57 = await at(57);
const d58 = await at(58);
const d59 = await at(59);
const beforeDelete = await fs.stat(path.join(tempDir, "documents", idleMe.body.documentsId)).then(() => true, () => false);
const removed60 = await handler.cleanup().then(() => null);
clock = paidUntilMs + 60 * day + 60000;
const removedAt60 = await handler.cleanup();
const idleFileGone = await fs.stat(path.join(tempDir, "documents", idleMe.body.documentsId)).then(() => false, () => true);
const reminderSubjects = subjects().slice(mailsStart);
const renewedKept = (await admin.call("/api/account/admin/list", null, "GET")).body.accounts.find(account => account.email === "verlaengert@example.de");
server.close();
await fs.rm(tempDir, { recursive: true, force: true });

const checks = [
    ["Testmodus Bewerbungs-Mails: eigene Adresse ohne Code, fremde nur mit Code (falsch abgelehnt, nur einmal), an/aus/entfernen, nur angemeldet", mailTestOk],
    ["Testmodus Bewerbungs-Mails: nach 5 Fehlversuchen gesperrt", mailTestLockOk],
    ["Admin: Löschung am folgt Bezahlt bis (+60 Tage), leer bei leerem Bezahlt bis", plannedOk],
    ["Freigabe: Admin ändert nur mit Erlaubnis des Benutzers (Felder, höchstens 30 Tage), Mail an alte und neue Adresse, zurückziehen sperrt wieder", consentOk],
    ["CBOR: Map, Liste, negative Zahlen, Bytes, true", cborOk],
    ["Code-App: RFC-6238-Beispiel (Zeit 59 s -> 287082)", rfcCode === "287082"],
    ["Code-App: aktueller Code gilt, gleicher Code nicht zweimal", verifyStep !== null && replay === null],
    ["Code-App: ein Zeitschritt Toleranz, danach ungültig", late !== null && tooLate === null],
    ["Passkey: Einrichten und Anmelden (ES256)", registration.alg === -7 && login.counter === 1],
    ["Passkey: Ed25519", edReg.alg === -8 && edLogin.counter === 1],
    ["Passkey: falsche Adresse, Challenge, RP-ID, Signatur, Zähler abgelehnt", wrongOrigin?.includes("Falsche Adresse") && wrongChallenge?.includes("abgelaufen") && wrongRp?.includes("anderen Adresse") && badSignature?.includes("Signatur") && replayCounter?.includes("kopiert")],
    ["Mail: SMTP mit AUTH PLAIN, Betreff und Text UTF-8, Punkt am Zeilenanfang", smtpOk],
    ["Mail: ohne SMTP in Datei statt Versand", outboxOk],
    ["Abgleich: neuere Fassung gewinnt, ältere nicht", m1.a.v === 1 && m1.b.v === 2 && Boolean(m1.d)],
    ["Abgleich: Löschen gewinnt gegen ältere Fassung, spätere Änderung holt zurück", !m1.c && m2.c?.wieder === true && Boolean(m2.b)],
    ["Abgleich: gelöschte Einträge nach 180 Tagen vergessen", Object.keys(pruned.deleted).length === 1 && pruned.deleted.x !== undefined],

    ["Start: ungültige Adresse abgelehnt", badEmail.status === 400],
    ["Start: Mail mit Link, Adresse vereinheitlicht", start.status === 200 && firstMail.to === "joerg@example.de" && firstMail.subject.includes("bestätigen")],
    ["Link: legt Konto an, Einrichtung nötig; Link nur einmal", linked.body.stage === "setup" && reused.status === 400 && meBefore.body.loggedIn === false],
    ["Einrichtung Code-App: falscher Code abgelehnt, richtiger meldet an", wrongCode.status === 400 && confirmed.status === 200 && Boolean(sessionCookie) && sessionCookie.includes("HttpOnly") && meAfter.body.loggedIn && meAfter.body.totp],
    ["Einrichtung: 10 Wiederherstellungscodes", recoveryCodes.length === 10 && /^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(recoveryCodes[0])],
    ["Anmeldung: Dateien dieses Browsers ins Konto übernommen, Links zum Anpassen", fileMoved && confirmed.body.relink?.to === `/documents/${meAfter.body.documentsId}/`],
    ["Abgleich: angemeldet ja, ohne Anmeldung 401", syncUp.status === 200 && syncUp.body.records.length === 1 && syncAnon.status === 401],
    ["Passkey hinzufügen (angemeldet), gleiches Gerät nicht doppelt", added.status === 200 && duplicateOptions.body.excludeCredentials.length === 1],
    ["Abmelden: Sitzung beendet", logout.status === 200 && meLoggedOut.body.loggedIn === false],
    ["Zweites Gerät: Schnell-Anmeldung mit Passkey, gleiche Daten", quick.status === 200 && phoneSync.body.records[0]?.company.name === "Firma"],
    ["Passkey: Anfrage nur einmal verwendbar", challengeReuse.status === 400],
    ["Link + Code-App als zweiter Faktor", link2.body.stage === "second-factor" && link2.body.methods.totp && link2.body.methods.passkey && totpLogin.status === 200],
    ["Link + Wiederherstellungscode (Groß/Klein egal), Code nur einmal", recovery.status === 200 && recovery.body.recoveryCodesLeft === 9 && recoveryAgain.status === 400],
    // 1 Fehlversuch aus dem Schritt davor (Wiederherstellungscode), dann 4 weitere, der 6. sperrt
    ["Fehlversuche: nach 5 gesperrt, danach Anmeldung verfallen", attempts.slice(0, 4).every(code => code === 400) && attempts[4] === 429 && attempts[5] === 400],
    ["Link läuft nach 30 Minuten ab", expired.status === 400],
    ["Neues Konto mit Passkey eingerichtet, getrennte Daten", otherSetup.status === 200 && otherSetup.body.recoveryCodes?.length === 10 && otherSync.body.records.length === 0],
    ["Passkey eines anderen Kontos im zweiten Schritt abgelehnt", crossLogin.status === 400],
    ["Anfrage von fremder Seite abgelehnt", crossSite.status === 403],
    ["Wiederherstellung: nur nach dem Link, Mail mit Zeitpunkt, doppelt angefordert gleicher Zeitpunkt", noPending.status === 400 && requested.status === 200 && requestMail.subject.includes("wiederhergestellt") && requestedAgain.body.already === true && requestedAgain.body.readyAt === requested.body.readyAt && requestMailCount === 1],
    ["Wiederherstellung: vor Ablauf der 72 Stunden weiter zweiter Schritt, mit Zeitpunkt", early.body.stage === "second-factor" && early.body.accessRecovery?.readyAt === requested.body.readyAt && early.body.recovered === false],
    ["Wiederherstellung: Anmeldung des Besitzers bricht ab (Mail)", ownerLogin.status === 200 && cancelMail.subject.includes("abgebrochen") && afterCancel.body.accessRecovery === null],
    ["Wiederherstellung: nach der Schutzfrist (72 Std.) kommt automatisch genau eine Mail mit Einmal-Link, 24 Stunden gültig", againMail.text.includes("24 Stunden") && !linkTooEarly && linkMail.subject.startsWith("Zugang jetzt neu einrichten") && linkMail.text.includes("24 Stunden") && linkOnce && ready.status === 200 && reuse.status === 400 && recoveryExpired.status === 400],
    ["Wiederherstellung: nach 72 Stunden zurückgesetzt, neu einrichten, alle Geräte abgemeldet", again.status === 200 && ready.body.stage === "setup" && ready.body.recovered === true && resetMail.subject.includes("zurückgesetzt") && ownerAfterReset.body.loggedIn === false && deviceAfterReset.body.loggedIn === false],
    ["Wiederherstellung: neuer zweiter Faktor, Daten erhalten", newConfirm.status === 200 && newConfirm.body.recoveryCodes?.length === 10 && dataKept.body.records.some(record => record.id === "bleibt")],
    ["Aufräumen: fertiges Konto bleibt nach 31 Tagen ohne Nutzung (mit Dateien), angefangenes wird gelöscht", !removedIdle.includes("ruhend@example.de") && removedIdle.includes("angefangen@example.de") && Boolean(idleUpload.link) && idleFileKept],
    ["Zahlung: nur der Admin darf sie erfassen, Liste zeigt Konten", notAdmin.status === 404 && paid.status === 200 && list.body.accounts.some(account => account.email === "ruhend@example.de" && account.finished)],
    ["Zahlung abgelaufen: Erinnerung an Tag 20 (nicht vorher, nicht doppelt)", d19 === mailsStart && d20 === mailsStart + 1 && d20b === d20],
    ["Zahlung abgelaufen: zweite Erinnerung an Tag 40, Konto-Seite zeigt Löschdatum", d40 === d20 + 1 && Boolean(meExpired?.deleteAt) && Date.parse(meExpired.deleteAt) === paidUntilMs + 60 * day],
    ["Zahlung abgelaufen: letzte Erinnerung 2 Tage vor der Löschung (Tag 58)", d57 === d40 && d58 === d40 + 1 && d59 === d58 && reminderSubjects[2]?.includes("2 Tagen")],
    ["Zahlung abgelaufen: an Tag 60 gelöscht (mit Dateien), Mail dazu", beforeDelete && removed60 === null && removedAt60.includes("ruhend@example.de") && idleFileGone && reminderSubjects.length === 4 && reminderSubjects[3].includes("gelöscht")],
    ["Zahlung verlängert: keine Löschung, Daten bleiben", !removedAt60.includes("verlaengert@example.de") && Boolean(renewedKept) && renewedKept.deleteRunning === false],
    ["E-Mails: Wartung und Neuerungen sowie Antworten des Supports standardmäßig an, unter Mein Konto einzeln abwählbar (unbekannte Arten ignoriert)", mailMe.body.mailTopics?.[0]?.id === "service" && mailMe.body.mailTopics[0].enabled === true && mailOff.status === 200 && mailOff.body.mailTopics.length === 2 && mailOff.body.mailTopics[0].enabled === false && mailOff.body.mailTopics[1].id === "support" && mailOff.body.mailTopics[1].enabled === true],
    ["E-Mails: Abbestell-Schlüssel bleibt gleich, Seite ohne Anmeldung zeigt gekürzte Adresse und schaltet um, falscher Schlüssel abgelehnt", mailKey === mailKeyAgain && unsubInfo.status === 200 && unsubInfo.body.email === "j•••@example.de" && unsubInfo.body.enabled === false && unsubOn.body.enabled === true && unsubWrong.status === 404],
    ["E-Mails: One-Click - GET ändert nichts (leitet zur Seite), POST vom Mailprogramm bestellt ab, falscher Schlüssel 404", oneClickGet.status === 303 && oneClickGet.headers.get("location") === `/#/abbestellen/service/${mailKey}` && stillOn && oneClickPost.status === 200 && oneClickWrong.status === 404 && mailMeAfter.body.mailTopics[0].enabled === false],
    ["Konto löschen: nur mit richtiger E-Mail, danach alles weg (Sitzungen, Dateien, Passkey)", deleteWrong.status === 400 && deleteOk.status === 200 && afterDelete.body.loggedIn === false && docsGone && loginAfterDelete.status === 200]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
