import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { JsonFileStore } from "../server/account/JsonFileStore.js";
import { LoginState } from "../server/account/LoginState.js";
import { PaymentStore } from "../payment/server/PaymentStore.js";
import { SettingsStore } from "../server/admin/SettingsStore.js";

// Prüft den Betrieb auf einem Webhosting mit Plesk/Passenger (HOSTING_MODE=plesk):
// - localhost ist dort kein Admin; Adminbereich nur nach Anmeldung mit dem Admin-Schlüssel (data/admin-key.txt)
// - IP aus X-Real-IP, Begrenzung der Fehlversuche, Sitzung, Abmelden, Schlüssel erneuern
// - regelmäßige Aufgaben über /api/cron?key=... (einmal je Stunde)
// - Start über plesk-start.cjs (require wie Passenger)
// - mehrere Prozesse: Dateispeicher mit Sperre, Anmeldezustand und Einstellungen über Prozessgrenzen

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-hosting-"));
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: repo, encoding: "utf-8" })
    .split("\n").filter(file => file && !file.startsWith("node_modules/") && !file.startsWith(".vs/") && !file.startsWith("data/") && !file.startsWith("testdata/"));
for (const file of files) {
    const target = path.join(appDir, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(repo, file), target).catch(() => {});
}

const port = 3900 + Math.floor(Math.random() * 50);
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["-e", "require('./plesk-start.cjs')"], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", APP_URL: `http://127.0.0.1:${port}`, HOSTING_MODE: "", IN_PASSENGER: "", SMTP_HOST: "" },
    stdio: ["ignore", "pipe", "pipe"]
});
let output = "";
child.stdout.on("data", chunk => { output += chunk; });
child.stderr.on("data", chunk => { output += chunk; });
for (let index = 0; index < 50 && !output.includes("Server läuft"); index++) await new Promise(resolve => setTimeout(resolve, 100));

const call = async (pathName, { method = "GET", body, cookie, ip = "203.0.113.5", headers = {}, redirect = "manual" } = {}) => {
    const response = await fetch(base + pathName, {
        method,
        redirect,
        headers: { "x-real-ip": ip, "x-forwarded-for": `198.51.100.1, ${ip}`, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined
    });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* kein JSON */ }
    return { status: response.status, json, text, location: response.headers.get("location"), setCookie: response.headers.get("set-cookie") };
};

const key = (await fs.readFile(path.join(appDir, "data", "admin-key.txt"), "utf-8")).trim();
const keyMode = (await fs.stat(path.join(appDir, "data", "admin-key.txt"))).mode & 0o777;

// Ohne Anmeldung (auch von "localhost": hinter Passenger kommt alles von dort)
const adminNoLogin = await call("/admin/");
const adminPlain = await call("/admin");
const settingsNoLogin = await call("/api/admin/settings");
const settingsDirect = await fetch(`${base}/api/admin/settings`).then(response => response.status);
const loginPage = await call("/admin/login.html");
const loginJs = await call("/admin/login.js");
const adminJsNoLogin = await call("/admin/admin.js");
const keyFile = await call("/data/admin-key.txt");
const whoamiBefore = await call("/api/admin/whoami");

// Falscher Schlüssel, Begrenzung je IP, fremde Seite
const wrong = await call("/api/admin/login", { method: "POST", body: { key: "falsch" } });
const crossSite = await call("/api/admin/login", { method: "POST", body: { key }, headers: { "sec-fetch-site": "cross-site" } });
const limited = [];
for (let index = 0; index < 11; index++) limited.push((await call("/api/admin/login", { method: "POST", body: { key: "falsch" }, ip: "203.0.113.66" })).status);

// Richtig anmelden
const login = await call("/api/admin/login", { method: "POST", body: { key: ` ${key} ` } });
const cookie = (login.setCookie ?? "").split(";")[0];
const adminAfter = await call("/admin/", { cookie });
const settingsAfter = await call("/api/admin/settings", { cookie });
const system = await call("/api/admin/system", { cookie });
const whoamiAfter = await call("/api/admin/whoami", { cookie });

// Regelmäßige Aufgaben
const cronUrl = new URL(system.json?.cronUrl ?? `${base}/api/cron?key=x`);
const cronWrong = await call("/api/cron?key=falsch");
const cronFirst = await call(`/api/cron?key=${cronUrl.searchParams.get("key")}`);
const cronSecond = await call(`/api/cron?key=${cronUrl.searchParams.get("key")}`);
const cronForced = await call("/api/admin/cron-run", { method: "POST", body: {}, cookie });

// Passkey-Routen: Verwalten nur angemeldet, Anmelden ohne eingerichteten Passkey abgelehnt
const pkListAnon = await call("/api/admin/passkeys");
const pkRegisterAnon = await call("/api/admin/passkey/register-options", { method: "POST", body: {} });
const pkLoginOptions = await call("/api/admin/passkey/login-options", { method: "POST", body: {} });
const pkListAdmin = await call("/api/admin/passkeys", { cookie });
const pkRegisterOptions = await call("/api/admin/passkey/register-options", { method: "POST", body: {}, cookie });
const pkBadRegister = await call("/api/admin/passkey/register", { method: "POST", body: { challengeId: pkRegisterOptions.json?.challengeId, credential: { id: "x", response: {} } }, cookie });
const pkReuse = await call("/api/admin/passkey/register", { method: "POST", body: { challengeId: pkRegisterOptions.json?.challengeId, credential: {} }, cookie });
const pkWhoami = await call("/api/admin/whoami");

// Zweite Sitzung, dann Schlüssel erneuern: alter Schlüssel ungültig, andere Sitzung beendet
const second = await call("/api/admin/login", { method: "POST", body: { key }, ip: "203.0.113.7" });
const secondCookie = (second.setCookie ?? "").split(";")[0];
const newKey = await call("/api/admin/new-key", { method: "POST", body: {}, cookie });
const oldKeyLogin = await call("/api/admin/login", { method: "POST", body: { key }, ip: "203.0.113.8" });
const newKeyLogin = await call("/api/admin/login", { method: "POST", body: { key: newKey.json?.key }, ip: "203.0.113.8" });
const secondAfterNewKey = await call("/api/admin/settings", { cookie: secondCookie });
const ownAfterNewKey = await call("/api/admin/settings", { cookie });

// Abmelden
const logout = await call("/api/admin/logout", { method: "POST", body: {}, cookie });
const afterLogout = await call("/api/admin/settings", { cookie });

child.kill();

// ---------- Mehrere Prozesse ----------
const shared = await fs.mkdtemp(path.join(os.tmpdir(), "bm-multi-"));
const counterFile = path.join(shared, "counter.json");
const worker = `
import { JsonFileStore } from ${JSON.stringify(path.join(repo, "server/account/JsonFileStore.js"))};
const store = new JsonFileStore(${JSON.stringify(counterFile)}, () => ({ count: 0, by: {} }));
const tasks = [];
for (let i = 0; i < 40; i++) tasks.push(store.update(data => { data.count++; data.by[process.pid] = (data.by[process.pid] ?? 0) + 1; }));
await Promise.all(tasks);
`;
const workerFile = path.join(shared, "worker.mjs");
await fs.writeFile(workerFile, worker);
await Promise.all([1, 2, 3].map(() => new Promise(resolve => spawn(process.execPath, [workerFile], { stdio: "inherit" }).on("exit", resolve))));
const counter = JSON.parse(await fs.readFile(counterFile, "utf-8"));

// Zwei "Prozesse" (zwei Speicher auf dieselbe Datei): Anmeldezustand und Zahlungen
const stateA = new LoginState(path.join(shared, "login-state.json"));
const stateB = new LoginState(path.join(shared, "login-state.json"));
await stateA.set("p:abc", { accountId: "k1", stage: "setup", expires: Date.now() + 60000 });
const seenByB = await stateB.get("p:abc");
await stateB.patch("p:abc", entry => { entry.totpSecret = "GEHEIM"; });
const seenByA = await stateA.get("p:abc");
const taken = await stateA.take("p:abc");
const afterTake = await stateB.get("p:abc");

const payA = new PaymentStore(shared);
const payB = new PaymentStore(shared);
await Promise.all([
    payA.update(data => { data.a = { id: "a", createdAt: "2026-01-01" }; }),
    payB.update(data => { data.b = { id: "b", createdAt: "2026-01-02" }; })
]);
const payments = (await payA.list()).map(item => item.id).sort().join(",");

const envA = {};
const envB = {};
const settingsA = new SettingsStore(shared, envA);
const settingsB = new SettingsStore(shared, envB);
await settingsA.load();
await settingsB.load();
await settingsA.update({ LEGAL_NAME: "Neu aus Prozess A" });
const refreshed = await settingsB.refresh(0);

const results = [
    ["Start über plesk-start.cjs (wie Passenger), Betriebsart Webhosting erkannt", output.includes("Webhosting/Plesk") && system.json?.hosted === true],
    ["Admin-Schlüssel erzeugt, nur für den Betreiber lesbar, nicht über das Web abrufbar", key.length >= 40 && (process.platform === "win32" || keyMode === 0o600) && keyFile.status === 404],
    ["Ohne Anmeldung: /admin führt zur Anmeldeseite, Admin-Routen und -Dateien gesperrt - auch von localhost", adminNoLogin.status === 302 && adminNoLogin.location === "/admin/login.html" && [301, 302].includes(adminPlain.status) && settingsNoLogin.status === 404 && settingsDirect === 404 && adminJsNoLogin.status === 302 && whoamiBefore.json?.admin === false],
    ["Anmeldeseite öffentlich", loginPage.status === 200 && loginPage.text.includes("Admin-Schlüssel") && loginJs.status === 200],
    ["Falscher Schlüssel abgelehnt, fremde Seite abgelehnt", wrong.status === 401 && crossSite.status === 403],
    ["Fehlversuche je IP begrenzt (IP aus X-Real-IP), andere IP nicht betroffen", limited.slice(0, 10).every(status => status === 401) && limited[10] === 429 && login.status === 200],
    ["Admin-Passkeys: Verwalten nur angemeldet, ohne Passkey keine Anmeldung, Challenge nur einmal gültig", pkListAnon.status === 404 && pkRegisterAnon.status === 404 && pkLoginOptions.status === 400 && pkListAdmin.status === 200 && Array.isArray(pkListAdmin.json?.passkeys) && pkRegisterOptions.json?.options?.authenticatorSelection?.userVerification === "required" && pkBadRegister.status === 400 && pkReuse.status === 400 && /abgelaufen/.test(pkReuse.json?.error) && pkWhoami.json?.passkeys === false],
    ["Anmeldung: Sitzungs-Cookie HttpOnly und SameSite=Strict, danach Adminbereich und Routen erreichbar", /HttpOnly/.test(login.setCookie) && /SameSite=Strict/.test(login.setCookie) && adminAfter.status === 200 && settingsAfter.status === 200 && whoamiAfter.json?.admin === true],
    ["Adminbereich: Fristen des Aufräumens für die Erklärung (30 Tage, 60 Tage, Erinnerungen 20/40/58)", system.json?.cronRules?.userMaxAgeDays === 30 && system.json.cronRules.graceDays === 60 && system.json.cronRules.reminderDays.join(",") === "20,40,58" && system.json.cronRules.finalReminderDaysBefore === 2],
    ["Server sieht die IP aus X-Real-IP und die Adresse aus APP_URL", system.json?.clientIp === "203.0.113.5" && system.json?.origin === base],
    ["Cron: falscher Schlüssel 404, erster Aufruf läuft, zweiter innerhalb einer Stunde nicht, Admin kann erzwingen", cronWrong.status === 404 && cronFirst.json?.ok === true && cronSecond.json?.ran === false && cronForced.json?.ran === true],
    ["Schlüssel erneuern: alter Schlüssel ungültig, neuer gilt, andere Sitzungen beendet, eigene bleibt", newKey.status === 200 && newKey.json.key !== key && oldKeyLogin.status === 401 && newKeyLogin.status === 200 && secondAfterNewKey.status === 404 && ownAfterNewKey.status === 200],
    ["Abmelden beendet die Sitzung", logout.status === 200 && afterLogout.status === 404],
    ["Mehrere Prozesse: 3 Prozesse x 40 gleichzeitige Änderungen, keine geht verloren", counter.count === 120 && Object.keys(counter.by).length === 3],
    ["Mehrere Prozesse: Anmeldezustand in Prozess A angelegt, in B gelesen und geändert, einmalig entnehmbar", seenByB?.accountId === "k1" && seenByA?.totpSecret === "GEHEIM" && taken?.totpSecret === "GEHEIM" && afterTake === null],
    ["Mehrere Prozesse: Zahlungen aus zwei Speichern bleiben beide erhalten", payments === "a,b"],
    ["Mehrere Prozesse: in A gespeicherte Einstellung gilt nach refresh() auch in B", refreshed === true && envB.LEGAL_NAME === "Neu aus Prozess A"]
];

let failed = 0;
for (const [name, ok] of results) {
    if (!ok) failed++;
    console.log(`${ok ? "OK    " : "FEHLER"} | ${name}`);
}
if (failed) console.log(output);
await fs.rm(appDir, { recursive: true, force: true });
await fs.rm(shared, { recursive: true, force: true });
console.log(failed ? `\n=== ${failed} VON ${results.length} TESTS FEHLGESCHLAGEN ===` : `\n=== ALLE ${results.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
