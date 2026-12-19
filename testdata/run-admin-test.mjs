import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SettingsStore } from "../server/admin/SettingsStore.js";
import { SecretBox } from "../server/SecretBox.js";
import { AiHandler } from "../server/ai/AiHandler.js";
import { AiAdmin } from "../server/ai/AiAdmin.js";
import { AdminHandler } from "../server/admin/AdminHandler.js";
import { SETTINGS } from "../server/admin/SettingsDefinitions.js";
import { SETUP_STEPS } from "../admin/SetupSteps.js";
import { PaymentModule } from "../payment/server/PaymentModule.js";

// Prüft die Pflege der Einstellungen im Adminbereich (data/settings.json über der Einstellungsdatei,
// sofort wirksam, Geheimnisse maskiert, Prüfungen der Eingaben) und die Admin-Routen (nur Admin,
// Testmail, Verbindungsprüfung PayPal/Stripe, Musterrechnung) sowie die Vollständigkeit der Anleitung.

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-admin-"));
const env = { LEGAL_NAME: "Aus Datei", SMTP_PASS: "datei-geheim-1234", HOST: "127.0.0.1" };
const store = new SettingsStore(tempDir, env);
await store.load();
const before = { name: env.LEGAL_NAME };

const badErrors = await store.update({ LEGAL_EMAIL: "keine-mail", BANK_IBAN: "DE00 1234", APP_URL: "https://x.de/pfad", PAYMENT_MIN_MONTHS: "drei", INVOICE_VAT_RATE: "15", LEGAL_CITY: "a\nb" });
const afterBad = { email: env.LEGAL_EMAIL };
const okErrors = await store.update({ LEGAL_NAME: "Jörg Muster", APP_URL: "https://bewerbung.example.de", BANK_IBAN: "DE89 3704 0044 0532 0130 00", SMTP_PASS: "", PAYPAL_SANDBOX_CLIENT_SECRET: "geheim-secret-abcd", INVOICE_VAT_RATE: "0", UNBEKANNT: "x" });
const afterOk = { ...env };
const saved = JSON.parse(await fs.readFile(path.join(tempDir, "settings.json"), "utf-8"));
const mode = (await fs.stat(path.join(tempDir, "settings.json"))).mode & 0o777;
const view = store.view();
const viewOf = key => view.find(setting => setting.key === key);
await store.update({ LEGAL_NAME: null });
const afterRemove = env.LEGAL_NAME;
await store.setChecklist("mail", true);
await store.setChecklist("../böse", true);

const checklistAfter = { ...store.checklist };
const reloaded = new SettingsStore(tempDir, { LEGAL_NAME: "Aus Datei" });
await reloaded.load();

// ---------- Routen ----------
const mails = [];
let changes = 0;
const fakeFetch = async (url, init = {}) => {
    const target = new URL(url);
    if (target.pathname === "/v1/oauth2/token") return { ok: init.headers.Authorization === `Basic ${Buffer.from("cid:geheim-secret-abcd").toString("base64")}`, status: 401 };
    if (target.pathname === "/v1/balance") return { ok: init.headers.Authorization === "Bearer sk_test_ok", status: 401 };
    return { ok: false, status: 404 };
};
const handler = new AdminHandler({
    settings: reloaded,
    getMailer: () => ({ send: async mail => { mails.push(mail); return { sent: true }; } }),
    getPayment: () => ({ config: () => ({ methods: {} }), invoicePreview: format => Buffer.from(format === "xml" ? "<?xml version=\"1.0\"?><Invoice/>" : "%PDF-1.4 Muster"), eInvoiceCheck: () => ({ errors: [], xrechnung: ["Telefon des Verkäufers (LEGAL_PHONE)"] }) }),
    onChange: async () => { changes++; },
    fetch: fakeFetch,
    restart: async () => { restarts++; return { ok: true, hosted: true, message: "Der Server startet neu" }; }
});
let restarts = 0;
const server = http.createServer(async (req, res) => {
    if (!(await handler.handle(req, res, new URL(req.url, "http://x").pathname))) { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/api/admin`;
const call = async (pathName, body, headers = {}) => {
    const response = await fetch(base + pathName, { method: body ? "POST" : "GET", headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const type = response.headers.get("content-type") ?? "";
    return { status: response.status, body: type.includes("json") ? await response.json() : await response.text() };
};

const notAdmin = await call("/settings", null, { "x-forwarded-for": "1.2.3.4" });
const notAdminPost = await call("/settings", { values: { LEGAL_NAME: "Hacker" } }, { "x-forwarded-for": "1.2.3.4" });
const crossSite = await call("/settings", { values: { LEGAL_NAME: "Hacker" } }, { "sec-fetch-site": "cross-site" });
const overview = await call("/settings");
const systemInfo = await call("/system");
const restartOk = await call("/restart", {});
const restartForeign = await call("/restart", {}, { "x-forwarded-for": "1.2.3.4" });
const restartCross = await call("/restart", {}, { "sec-fetch-site": "cross-site" });
const systemNotAdmin = await call("/system", null, { "x-forwarded-for": "1.2.3.4" });
const { ServerVersion } = await import("../server/ServerVersion.js");
const versionAfterUpload = await (async () => {
    // Simuliert hochgeladene neuere Server-Dateien: laufende Version älter als die Datei
    const running = ServerVersion.RUNNING;
    ServerVersion.RUNNING = "0.00.0000";
    const status = await ServerVersion.status("1.00.0000");
    ServerVersion.RUNNING = running;
    return status;
})();
const saveBad = await call("/settings", { values: { LEGAL_EMAIL: "x" } });
const saveOk = await call("/settings", { values: { PAYPAL_SANDBOX_CLIENT_ID: "cid", PAYPAL_MODE: "sandbox", STRIPE_TEST_SECRET_KEY: "sk_test_ok" } });
const changesAfterSave = changes;
const testMailBad = await call("/test-mail", { to: "kaputt" });
const testMail = await call("/test-mail", { to: "admin@example.de" });
const checkPaypal = await call("/check", { target: "paypal" });
await call("/settings", { values: { STRIPE_TEST_SECRET_KEY: "sk_test_falsch" } });
const checkStripe = await call("/check", { target: "stripe" });
const checklist = await call("/checklist", { step: "paypal", done: true });
const preview = await call("/invoice-preview");
const previewXml = await call("/invoice-preview?format=xml");
const einvoiceCheck = await call("/einvoice-check");
const einvoiceNotAdmin = await call("/einvoice-check", null, { "x-forwarded-for": "1.2.3.4" });
server.close();
await fs.rm(tempDir, { recursive: true, force: true });

// Umzug älterer Einstellungen: ein Satz -> Satz des Modus (PayPal), nach Schlüssel (Stripe)
const migrateDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-migrate-"));
await fs.writeFile(path.join(migrateDir, "settings.json"), JSON.stringify({ values: { PAYPAL_MODE: "live", PAYPAL_CLIENT_ID: "alt-id", PAYPAL_CLIENT_SECRET: "alt-secret", PAYPAL_WEBHOOK_ID: "WH", STRIPE_SECRET_KEY: "sk_live_alt", STRIPE_WEBHOOK_SECRET: "whsec_alt" }, checklist: {} }));
const migrateEnv = {};
const migrated = new SettingsStore(migrateDir, migrateEnv);
await migrated.load();
const migratedRaw = await fs.readFile(path.join(migrateDir, "settings.json"), "utf-8");
const migratedBox = new SecretBox({ dataDir: migrateDir });
const migratedFile = Object.fromEntries(Object.entries(JSON.parse(migratedRaw).values).map(([key, value]) => [key, migratedBox.open(value, `settings:${key}`)]));
// Verschlüsselung der Geheimnisse: Datei ohne Klartext, neuer Prozess liest sie, anderer Schlüssel = nicht lesbar (gemeldet)
const secretsPlainInFile = /alt-secret|sk_live_alt|whsec_alt/.test(migratedRaw);
const secretsSealed = SecretBox.isSealed(JSON.parse(migratedRaw).values.PAYPAL_LIVE_CLIENT_SECRET) && !SecretBox.isSealed(JSON.parse(migratedRaw).values.PAYPAL_MODE);
const rereadEnv = {};
await new SettingsStore(migrateDir, rereadEnv).load();
const wrongKeyEnv = {};
const wrongKeyStore = new SettingsStore(migrateDir, wrongKeyEnv, new SecretBox({ dataDir: migrateDir, envKey: "a".repeat(64) }));
await wrongKeyStore.load();
const wrongKeyView = wrongKeyStore.view().find(item => item.key === "STRIPE_LIVE_SECRET_KEY");
await wrongKeyStore.update({ PAYPAL_LIVE_WEBHOOK_ID: "WH2" });
const afterWrongKeySave = JSON.parse(await fs.readFile(path.join(migrateDir, "settings.json"), "utf-8")).values;
const keptUnreadable = migratedBox.open(afterWrongKeySave.STRIPE_LIVE_SECRET_KEY, "settings:STRIPE_LIVE_SECRET_KEY") === "sk_live_alt";
// Wiederherstellung: falscher Schlüssel abgelehnt, gesicherter Schlüssel macht die Werte wieder lesbar; Neubeginn
const originDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-origin-"));
await fs.writeFile(path.join(originDir, "settings.json"), JSON.stringify({ values: { PAYPAL_MODE: "live", PAYPAL_LIVE_CLIENT_SECRET: "alt-secret", STRIPE_LIVE_SECRET_KEY: "sk_live_alt", STRIPE_LIVE_WEBHOOK_SECRET: "whsec_alt" }, checklist: {} }));
await new SettingsStore(originDir, {}).load();
const originBox = new SecretBox({ dataDir: originDir });
const backupKey = originBox.exportKey();
const lostDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-lost-"));
await fs.copyFile(path.join(originDir, "settings.json"), path.join(lostDir, "settings.json"));
const lostEnv = {};
const lostStore = new SettingsStore(lostDir, lostEnv);
await lostStore.load();
const lostBefore = lostStore.secretsState();
let wrongRestore = "";
try { await lostStore.restoreKey(Buffer.alloc(32, 7).toString("base64")); } catch (error) { wrongRestore = error.message; }
const restored = await lostStore.restoreKey(backupKey);
const restoredOk = lostEnv.STRIPE_LIVE_SECRET_KEY === "sk_live_alt" && restored.unreadable.length === 0 && restored.fingerprint === originBox.fingerprint();
const dropDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-drop-"));
await fs.copyFile(path.join(originDir, "settings.json"), path.join(dropDir, "settings.json"));
const dropStore = new SettingsStore(dropDir, {});
await dropStore.load();
const dropped = await dropStore.dropUnreadable();
const droppedFile = JSON.parse(await fs.readFile(path.join(dropDir, "settings.json"), "utf-8")).values;
await fs.rm(lostDir, { recursive: true, force: true });
await fs.rm(originDir, { recursive: true, force: true });
await fs.rm(dropDir, { recursive: true, force: true });
const totpSealed = migratedBox.seal("JBSWY3DPEHPK3PXP", "totp:konto1");
let totpWrongName = false;
try { migratedBox.open(totpSealed, "totp:konto2"); } catch { totpWrongName = true; }
const providers = PaymentModule.providerConfig(migrateEnv);
const switched = PaymentModule.providerConfig({ ...migrateEnv, PAYPAL_MODE: "sandbox", PAYPAL_SANDBOX_CLIENT_ID: "sb-id", PAYPAL_SANDBOX_CLIENT_SECRET: "sb-secret", STRIPE_MODE: "test", STRIPE_TEST_SECRET_KEY: "sk_test_neu" });
const legacyEnv = PaymentModule.providerConfig({ PAYPAL_MODE: "sandbox", PAYPAL_CLIENT_ID: "datei-id", PAYPAL_CLIENT_SECRET: "datei-secret", STRIPE_SECRET_KEY: "sk_test_datei" });
await fs.rm(migrateDir, { recursive: true, force: true });

const stepGroups = new Set(SETUP_STEPS.map(step => step.group).filter(Boolean));
const settingGroups = new Set(SETTINGS.map(setting => setting.group));

// Geplanter Neustart: Zeitpunkt, Hinweis in der App, Mail an Kunden, Neuerungen
const { RestartPlanner } = await import("../server/RestartPlanner.js");
const planDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-restart-"));
let planClock = Date.parse("2026-12-18T10:00:00Z");
const timers = [];
const planMails = [];
let planRestarts = 0;
const planAccounts = new Map([
    ["a1", { id: "a1", email: "kunde1@example.de", verifiedAt: "2026-01-01T00:00:00Z" }],
    ["a2", { id: "a2", email: "kunde2@example.de", verifiedAt: "2026-01-01T00:00:00Z" }],
    ["a3", { id: "a3", email: "angefangen@example.de", verifiedAt: null }],
    ["a4", { id: "a4", email: "abbestellt@example.de", verifiedAt: "2026-01-01T00:00:00Z", mailOptOut: ["service"] }]
]);
const planner = new RestartPlanner({
    dataDir: planDir,
    accounts: { listIds: async () => [...planAccounts.keys()], get: async id => planAccounts.get(id), update: async (id, change) => change(planAccounts.get(id)) },
    getMailer: () => ({ send: async mail => { planMails.push(mail); return { sent: true }; } }),
    restart: async () => { planRestarts++; return { ok: true }; },
    history: [
        { version: "1.00.0090", changes: ["Anschreiben: neue Vorlage Modern", "Adminbereich: neuer Reiter", "Server: neue Route /api/x"] },
        { version: "1.00.0089", changes: ["Kalender zeigt Feiertage"] }
    ],
    now: () => planClock,
    setTimer: (fn, ms) => { const timer = { fn, at: planClock + ms }; timers.push(timer); return timer; },
    clearTimer: timer => { const index = timers.indexOf(timer); if (index >= 0) timers.splice(index, 1); }
});
const news = await planner.suggestedNews();
let tooSoon = "";
try { await planner.schedule({ at: new Date(planClock + 10000).toISOString() }); } catch (error) { tooSoon = error.message; }
const at = new Date(planClock + 2 * 60 * 60 * 1000).toISOString();
const plan = await planner.schedule({ at, warn: true, leadMinutes: 15, message: "Neustart um {zeit}", mail: true, news: "- Anschreiben: neue Vorlage Modern\nKalender zeigt Feiertage" }, "https://bewerbung.example.de");
await new Promise(resolve => setTimeout(resolve, 50));
const noticeEarly = await planner.notice();
planClock = Date.parse(at) - 10 * 60 * 1000;
const noticeLate = await planner.notice();
const afterMail = await planner.status();
const mailText = planMails[0]?.text ?? "";
const unsubscribeKey = `a1.${planAccounts.get("a1").mailKey}`;
const unsubscribeOk = mailText.includes(`https://bewerbung.example.de/#/abbestellen/service/${unsubscribeKey}`) && mailText.includes("Mein Konto → E-Mails")
    && planMails[0]?.unsubscribe === `https://bewerbung.example.de/api/mail/unsubscribe?t=service&k=${encodeURIComponent(unsubscribeKey)}`
    && !planMails.some(mail => mail.to === "abbestellt@example.de") && afterMail.accounts === 2 && afterMail.optedOut === 1;
// Serverneustart dazwischen: Planung wird wieder aufgenommen
const planner2 = new RestartPlanner({ dataDir: planDir, accounts: { listIds: async () => [] }, getMailer: () => null, restart: async () => { planRestarts++; }, history: [], now: () => planClock, setTimer: (fn, ms) => { const timer = { fn, at: planClock + ms }; timers.push(timer); return timer; }, clearTimer: () => {} });
const resumed = await planner2.start();
planClock = Date.parse(at);
for (const timer of [...timers]) if (timer.at <= planClock) await timer.fn();
const afterRestart = await planner.status();
const suggestedAfter = await planner.suggestedNews();
// Vergangene Planung beim Start verwerfen
await planner.schedule({ at: new Date(planClock + 5 * 60 * 1000).toISOString(), warn: false });
planClock += 60 * 60 * 1000;
const stale = await planner.start();
const staleStatus = await planner.status();
// "Sofort" mit Hinweis: Neustart erst nach dem Vorlauf, Hinweis sofort sichtbar, keine Mail
await planner.cancel();
const mailsBeforeSoon = planMails.length;
const soonPlan = await planner.soon({ leadMinutes: 10, message: "gleich", mail: true });
const soonNotice = await planner.notice();
const longLead = await planner.soon({ leadMinutes: 999999 });
await planner.cancel();
// Nach einem Push (Plesk: touch tmp/deployed.txt): je nach Einstellung sofort, mit Hinweis oder gar nicht
const deployDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-deploy-"));
const deployFile = path.join(deployDir, "deployed.txt");
let deployClock = Date.now();
let deployRestarts = 0;
const deployPlanner = new RestartPlanner({ dataDir: deployDir, accounts: { listIds: async () => [] }, getMailer: () => null, restart: async () => { deployRestarts++; }, now: () => deployClock, setTimer: () => ({}), clearTimer: () => {}, deployFile });
const touchAt = async seconds => { await fs.writeFile(deployFile, ""); await fs.utimes(deployFile, seconds, seconds); };
const deployNone = await deployPlanner.checkDeploy();
await touchAt(deployClock / 1000 - 60);
const deployRunning = await deployPlanner.checkDeploy();
await touchAt(deployClock / 1000 + 10);
const deployNow = await deployPlanner.checkDeploy();
const deployAgain = await deployPlanner.checkDeploy();
await deployPlanner.setDeploy({ mode: "warn", leadMinutes: 10 });
await touchAt(deployClock / 1000 + 20);
const deployWarn = await deployPlanner.checkDeploy();
const deployWarnStatus = await deployPlanner.status();
const deployWarnNotice = await deployPlanner.notice();
await deployPlanner.cancel();
await deployPlanner.setDeploy({ mode: "off", leadMinutes: 5 });
await touchAt(deployClock / 1000 + 30);
const deployOff = await deployPlanner.checkDeploy();
const deployOffStatus = await deployPlanner.status();
await fs.rm(deployDir, { recursive: true, force: true });
await fs.rm(planDir, { recursive: true, force: true });

// Verbindung zu Claude testen (Schlüssel, Guthaben, Modell) und verständliche Fehler
const claudeReply = (status, message = "") => async () => ({ ok: status < 300, status, json: async () => (message ? { error: { message } } : {}) });
const claudeTests = [];
for (const [status, message] of [[200, ""], [400, "Your credit balance is too low to access the Anthropic API."], [404, "model: x"], [401, ""]]) {
    claudeTests.push((await new AiAdmin({ usageLog: {}, accounts: {}, env: { ANTHROPIC_API_KEY: "sk-ant-x" }, fetch: claudeReply(status, message) }).testClaude()));
}
const noKeyTest = await new AiAdmin({ usageLog: {}, accounts: {}, env: {}, fetch: claudeReply(200) }).testClaude();
const creditError = await AiHandler.claudeError({ status: 400, json: async () => ({ error: { message: "Your credit balance is too low" } }) });

const checks = [
    ["Neustart planen: mindestens 1 Minute voraus", tooSoon.includes("Minute")],
    ["Neustart planen: Neuerungen ohne interne Punkte vorgeschlagen", news.join("|") === "Anschreiben: neue Vorlage Modern|Kalender zeigt Feiertage"],
    ["Neustart planen: Mail nur an bestätigte Konten, mit Zeitpunkt (deutsche Zeit) und Neuerungen", planMails.length === 2 && planMails[0].subject.includes("Wartung") && mailText.includes("13:00 Uhr (deutsche Zeit)") && mailText.includes("• Kalender zeigt Feiertage") && mailText.includes("ungespeicherten Daten") && afterMail.plan.mail.sent === 2 && afterMail.plan.mail.done],
    ["Neustart planen: Mail mit Abbestell-Link (Seite und List-Unsubscribe), nicht an abbestellte Konten", unsubscribeOk],
    ["Sofort mit Hinweis: Neustart nach dem Vorlauf, Hinweis gleich sichtbar, keine Mail, Vorlauf höchstens 30 Tage", Date.parse(soonPlan.at) === planClock + 10 * 60 * 1000 && soonPlan.warn && soonNotice?.id === soonPlan.id && planMails.length === mailsBeforeSoon && longLead.leadMinutes === 30 * 24 * 60],
    ["Nach Push: älterer Push als der laufende Prozess ändert nichts, Standard sofort neu starten (nur einmal)", deployNone === null && deployRunning === "running" && deployNow === "now" && deployAgain === null && deployRestarts === 1],
    ["Nach Push: mit Hinweis -> Neustart nach dem Vorlauf, Hinweis gleich sichtbar; aus -> nichts", deployWarn === "warn" && Date.parse(deployWarnStatus.plan.at) === deployClock + 10 * 60 * 1000 && deployWarnStatus.plan.source === "deploy" && deployWarnNotice?.id === deployWarnStatus.plan.id && deployOff === "off" && deployOffStatus.plan === null && deployOffStatus.deploy.mode === "off" && deployRestarts === 1 && Boolean(deployOffStatus.lastDeployAt)],
    ["Neustart planen: Hinweis in der App erst im Vorlauf", noticeEarly === null && noticeLate?.id === plan.id && noticeLate.message === "Neustart um {zeit}"],
    ["Neustart planen: übersteht Serverneustart, startet zum Zeitpunkt neu, Planung danach weg", resumed?.id === plan.id && planRestarts >= 1 && afterRestart.plan === null],
    ["Neustart planen: danach nur noch neuere Neuerungen vorgeschlagen", afterRestart.lastAnnouncedVersion === "1.00.0090" && suggestedAfter.length === 0],
    ["Neustart planen: vergangene Planung beim Start verworfen", stale === null && staleStatus.plan === null],
    ["Neustart: nur Admin, gleiche Herkunft, ruft den Neustart auf", restartOk.status === 200 && restartOk.body.ok === true && restartForeign.status !== 200 && restartCross.status === 403 && restarts === 1],
    ["Server-Version im Überblick (nur Admin): laufend = Dateien, Verlauf vorhanden", systemInfo.status === 200 && systemInfo.body.version?.running === ServerVersion.VERSION && systemInfo.body.version?.files === ServerVersion.VERSION && systemInfo.body.version?.restartNeeded === false && systemInfo.body.version?.history?.[0]?.version === ServerVersion.VERSION && systemNotAdmin.status !== 200 && !JSON.stringify(systemNotAdmin.body).includes("history")],
    ["Server-Version: neuere Dateien hochgeladen -> Neustart nötig", versionAfterUpload.restartNeeded === true && versionAfterUpload.files === ServerVersion.VERSION],
    ["Server-Version: Format und Datum", /^\d+\.\d{2}\.\d{4}$/.test(ServerVersion.VERSION) && ServerVersion.HISTORY[0].version === ServerVersion.VERSION && ServerVersion.formatDate() !== ""],
    ["Laden: Werte der Einstellungsdatei bleiben, solange nichts gepflegt ist", before.name === "Aus Datei"],
    ["Prüfen: E-Mail, IBAN (Prüfziffer), Adresse ohne Pfad, Zahl, Auswahl, Zeilenumbruch - nichts gespeichert", badErrors.length === 6 && afterBad.email === undefined],
    ["Speichern: sofort in process.env, unbekannte Namen ignoriert", okErrors.length === 0 && afterOk.LEGAL_NAME === "Jörg Muster" && afterOk.APP_URL === "https://bewerbung.example.de" && afterOk.INVOICE_VAT_RATE === "0" && afterOk.UNBEKANNT === undefined],
    ["Geheimnisse: leeres Feld = unverändert, Anzeige nur maskiert", afterOk.SMTP_PASS === "datei-geheim-1234" && viewOf("SMTP_PASS").value === "" && viewOf("SMTP_PASS").masked === "••••1234" && viewOf("PAYPAL_SANDBOX_CLIENT_SECRET").masked === "••••abcd" && !JSON.stringify(view).includes("geheim-secret-abcd")],
    ["Datei: nur gepflegte Werte, nur für den Besitzer lesbar (600)", saved.values.LEGAL_NAME === "Jörg Muster" && saved.values.SMTP_PASS === undefined && mode === 0o600],
    ["Herkunft angezeigt (Adminbereich / Einstellungsdatei)", viewOf("APP_URL").source === "admin" && viewOf("SMTP_PASS").source === "env"],
    ["Entfernen: es gilt wieder die Einstellungsdatei", afterRemove === "Aus Datei"],
    ["Haken der Anleitung gespeichert, ungültige Schritt-Namen ignoriert", Boolean(checklistAfter.mail) && Object.keys(checklistAfter).length === 1],
    ["Neustart: gepflegte Werte werden wieder geladen", reloaded.env.APP_URL === "https://bewerbung.example.de" && reloaded.env.PAYPAL_SANDBOX_CLIENT_SECRET === "geheim-secret-abcd"],

    ["Routen: nur Admin (über Webserver 404), nur eigene Seite (403)", notAdmin.status === 404 && notAdminPost.status === 404 && crossSite.status === 403 && reloaded.env.LEGAL_NAME !== "Hacker"],
    ["Routen: Überblick mit Gruppen-Stand und Laufzeit-Angaben, ohne Geheimnisse", overview.status === 200 && overview.body.groups.basis.complete === true && overview.body.groups.mail.complete === false && overview.body.groups.stripe.complete === false && overview.body.runtime.host === "127.0.0.1" && !JSON.stringify(overview.body).includes("geheim-secret-abcd")],
    ["Routen: Fehler beim Speichern mit Meldung, Erfolg baut Mail/Bezahlung neu auf", saveBad.status === 400 && saveBad.body.error.includes("E-Mail") && saveOk.status === 200 && changesAfterSave === 1],
    ["Testmail: Adresse geprüft, Mail verschickt", testMailBad.status === 400 && testMail.status === 200 && mails[0]?.to === "admin@example.de"],
    ["Verbindung prüfen: PayPal mit Client-ID/Secret ok, Stripe falscher Schlüssel erkannt", checkPaypal.body.ok === true && /✓ Sandbox \(aktiv\)/.test(checkPaypal.body.message) && /Live: nicht eingetragen/.test(checkPaypal.body.message) && checkStripe.body.ok === false && checkStripe.body.message.includes("401")],
    ["Haken setzen über die Route, Musterrechnung als PDF", checklist.status === 200 && Boolean(checklist.body.checklist.paypal) && preview.status === 200 && preview.body.startsWith("%PDF")],
    ["Muster-E-Rechnung als XML, E-Rechnung prüfen (nur Admin)", previewXml.status === 200 && previewXml.body.includes("<Invoice") && einvoiceCheck.status === 200 && einvoiceCheck.body.xrechnung[0].includes("Telefon") && einvoiceNotAdmin.status === 404],
    ["Anleitung: AGB und Widerruf mit Hinweis \"muss angepasst werden\", Rechnungskopie einstellbar", SETUP_STEPS.find(step => step.id === "terms")?.warning?.includes("Muss angepasst werden") && SETUP_STEPS.find(step => step.id === "tax").actions.includes("einvoice-check") && viewOf("INVOICE_COPY_EMAIL")?.group === "tax"],
    ["Umzug: alter PayPal-Satz in den Satz des Modus (Live), Stripe nach Schlüssel (sk_live -> Live, Modus Live)", migratedFile.PAYPAL_LIVE_CLIENT_ID === "alt-id" && migratedFile.PAYPAL_LIVE_CLIENT_SECRET === "alt-secret" && migratedFile.PAYPAL_LIVE_WEBHOOK_ID === "WH" && migratedFile.PAYPAL_CLIENT_ID === undefined && migratedFile.STRIPE_LIVE_SECRET_KEY === "sk_live_alt" && migratedFile.STRIPE_LIVE_WEBHOOK_SECRET === "whsec_alt" && migratedFile.STRIPE_MODE === "live" && migratedFile.STRIPE_SECRET_KEY === undefined],
    ["Umschalten: Modus wählt den Satz, der andere bleibt für begonnene Zahlungen erhalten", providers.paypal.mode === "live" && providers.paypal.clientId === "alt-id" && providers.stripe.secretKey === "sk_live_alt" && switched.paypal.mode === "sandbox" && switched.paypal.clientId === "sb-id" && switched.paypalModes.live.clientId === "alt-id" && switched.stripe.secretKey === "sk_test_neu" && switched.stripeModes.live.secretKey === "sk_live_alt"],
    ["Einstellungsdatei mit altem einzelnen Satz gilt weiter (für den eingestellten Modus)", legacyEnv.paypal.clientId === "datei-id" && legacyEnv.paypalModes.live.clientId === "" && legacyEnv.stripe.mode === "test" && legacyEnv.stripe.secretKey === "sk_test_datei"],
    ["KI-Schlüssel nicht verwechselbar: Claude-Schlüssel bei Mistral abgelehnt bzw. nicht genutzt (mit Hinweis), Claude-Feld nur sk-ant-",
        SettingsStore.validate(SETTINGS.find(item => item.key === "AI_API_KEY"), "sk-ant-api03-abc")?.includes("Claude-Schlüssel")
        && SettingsStore.validate(SETTINGS.find(item => item.key === "AI_API_KEY"), "mistral123456") === null
        && SettingsStore.validate(SETTINGS.find(item => item.key === "ANTHROPIC_API_KEY"), "mistral123456")?.includes("kein Claude-Schlüssel")
        && SettingsStore.validate(SETTINGS.find(item => item.key === "ANTHROPIC_API_KEY"), "sk-ant-api03-abc") === null
        && SettingsStore.wrongKey("AI_API_KEY", "sk-ant-x").includes("Entfernen") && SettingsStore.wrongKey("AI_API_KEY", "abc") === ""
        && AiHandler.serviceFromEnv({ AI_API_KEY: "sk-ant-api03-x" }) === false && AiHandler.serviceFromEnv({ AI_API_KEY: "abc" }) === true
        && new AiHandler({ env: { AI_API_KEY: "sk-ant-x" } }).serviceKey === ""],
    ["Claude testen: in Ordnung / kein Guthaben (auch beim Ergänzen verständlich) / Modell unbekannt / Schlüssel abgelehnt / kein Schlüssel",
        claudeTests[0].ok && !claudeTests[1].ok && claudeTests[1].message.includes("kein Guthaben") && claudeTests[2].message.includes("Modell")
        && claudeTests[3].message.includes("abgelehnt") && noKeyTest.ok === false && creditError.status === 503 && creditError.message.includes("Guthaben")],
    ["Geheimnisse verschlüsselt gespeichert (AES-256-GCM, Name als AAD), älterer Klartext beim Start verschlüsselt, anderer Prozess liest sie, fremder Schlüssel: nicht lesbar gemeldet und unverändert behalten",
        !secretsPlainInFile && secretsSealed && rereadEnv.STRIPE_LIVE_SECRET_KEY === "sk_live_alt" && rereadEnv.PAYPAL_LIVE_CLIENT_SECRET === "alt-secret"
        && wrongKeyEnv.STRIPE_LIVE_SECRET_KEY === undefined && wrongKeyView.warning.includes("nicht lesbar") && wrongKeyView.isSet === false
        && keptUnreadable && migratedBox.open(totpSealed, "totp:konto1") === "JBSWY3DPEHPK3PXP" && totpWrongName && migratedBox.open("klartext", "x") === "klartext"],
    ["Schlüssel verloren: nicht lesbare Werte gemeldet; Wiederherstellung nur mit passendem Schlüssel; Neubeginn verwirft nur die nicht lesbaren",
        lostBefore.unreadable.length >= 3 && wrongRestore.includes("nicht der passende") && restoredOk
        && dropped.dropped.length >= 3 && droppedFile.STRIPE_LIVE_SECRET_KEY === undefined && droppedFile.PAYPAL_MODE === "live"],
    ["Anleitung: zu jeder Einstellungsgruppe ein Schritt, Schritt-Ids eindeutig", [...settingGroups].every(group => stepGroups.has(group)) && new Set(SETUP_STEPS.map(step => step.id)).size === SETUP_STEPS.length]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
