// server.js
import { AppVersion } from "./js/constants/AppVersion.js";
import { SupportHandler } from "./server/support/SupportHandler.js";
import { ServerVersion } from "./server/ServerVersion.js";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// Klassen-Imports
import { StaticFileHandler } from "./server/StaticFileHandler.js";
import { ProxyHandler } from "./server/ProxyHandler.js";
import { DocumentHandler } from "./server/DocumentHandler.js";
import { JobBoardConstants } from "./shared/JobBoardConstants.js";
import { AccessControl } from "./server/AccessControl.js";
import { UserSession } from "./server/UserSession.js";
import { UserStore } from "./server/UserStore.js";
import { SecurityConstants } from "./server/SecurityConstants.js";
import { AccountHandler } from "./server/account/AccountHandler.js";
import { AccountConstants } from "./server/account/AccountConstants.js";
import { LegalHandler } from "./server/LegalHandler.js";
import { PaymentModule } from "./payment/server/PaymentModule.js";
import { SettingsStore } from "./server/admin/SettingsStore.js";
import { AdminHandler } from "./server/admin/AdminHandler.js";
import { Mailer } from "./server/account/Mailer.js";
import { AdminAuth } from "./server/admin/AdminAuth.js";
import { CronHandler } from "./server/CronHandler.js";
import { AiUsageLog } from "./server/ai/AiUsageLog.js";
import { AiFillSamples } from "./server/ai/AiFillSamples.js";
import { AiFillSettings } from "./server/ai/AiFillSettings.js";
import { AiAdmin } from "./server/ai/AiAdmin.js";
import { AiPrices } from "./server/ai/AiPrices.js";
import { TestdataUploader } from "./server/admin/TestdataUploader.js";
import { SampleStore } from "./server/admin/SampleStore.js";
import { Improvements } from "./server/admin/Improvements.js";
import { ImportInboxHandler } from "./server/ImportInboxHandler.js";
import { JobBoardHandler } from "./server/JobBoardHandler.js";
import { ZipLookupHandler } from "./server/ZipLookupHandler.js";
import { RestartPlanner } from "./server/RestartPlanner.js";
import { AiHandler } from "./server/ai/AiHandler.js";
import { SpellCheckHandler } from "./server/ai/SpellCheckHandler.js";

// Port und Adresse über Umgebungsvariablen; Standard nur lokal erreichbar (ein Webserver davor leitet weiter).
// Im eigenen Netz erreichbar machen: HOST=0.0.0.0
// Beim Webhosting (Plesk/Passenger) übernimmt Passenger den Port - PORT/HOST spielen dort keine Rolle.
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Instanziierung der Klassen
// Im Adminbereich gepflegte Einstellungen (data/settings.json) überlagern die Einstellungsdatei - vor allem anderen laden
const settings = new SettingsStore(path.join(__dirname, "data"));
await settings.load();
const HOSTED = AccessControl.isHosted();

// Adminbereich ohne localhost (Webhosting): Anmeldung mit dem Admin-Schlüssel aus data/admin-key.txt
const adminAuth = new AdminAuth({ dataDir: path.join(__dirname, "data") });
await adminAuth.ensureKey();

const userSession = new UserSession();
const userStore = new UserStore(__dirname);
const staticFileHandler = new StaticFileHandler(__dirname, PORT, userStore);
const proxyHandler = new ProxyHandler();
const documentHandler = new DocumentHandler(__dirname, userStore);
const accountHandler = new AccountHandler({ dataDir: path.join(__dirname, "data"), userStore });
const legalHandler = new LegalHandler(__dirname);
accountHandler.legal = legalHandler; // AGB und Widerrufsbelehrung als Anhang der Bestellbestätigung
// KI für das Anschreiben (Mistral); Schlüssel des Betreibers AI_API_KEY im Adminbereich
const aiUsageLog = new AiUsageLog(path.join(__dirname, "data"));
const aiPrices = new AiPrices(path.join(__dirname, "data"));
const testdataUploader = new TestdataUploader();
const aiFillSamples = new AiFillSamples({ dataDir: path.join(__dirname, "data"), uploader: testdataUploader });
const aiFillSettings = new AiFillSettings({ dataDir: path.join(__dirname, "data") });
const aiHandler = new AiHandler({ accounts: accountHandler.accounts, usageLog: aiUsageLog, prices: aiPrices, fillSamples: aiFillSamples, fillSettings: aiFillSettings });
// Rechtschreibprüfung (LanguageTool; eigener Server über LANGUAGETOOL_URL)
const spellCheckHandler = new SpellCheckHandler();

// Bezahlbaustein (payment/, Blackbox): Einstellungen aus PAYMENT_*, PAYPAL_*, STRIPE_*, BANK_*;
// nach bestätigter Zahlung verlängert das Konto seine Laufzeit (paidUntil)
let paymentModule = buildPaymentModule();

// Adminbereich: Einstellungen pflegen (sofort wirksam: Mailversand und Bezahlbaustein neu aufbauen)
// Geplanter Neustart mit Hinweis in der App und Mail an die Kunden (Adminbereich → Version)
const jobBoardHandler = new JobBoardHandler({ dataDir: path.join(__dirname, "data") });
const zipLookupHandler = new ZipLookupHandler();
// Beispielseiten der Jobbörsen, beim Import des Admins gesammelt (Adminbereich → Verbesserungen)
const sampleStore = new SampleStore({ dataDir: path.join(__dirname, "data"), uploader: testdataUploader });
// Übergabe vom Lesezeichen an ein neues App-Fenster (POST vom Tab der Anzeige, GET von der App)
const importInboxHandler = new ImportInboxHandler({ dataDir: path.join(__dirname, "data") });

// Support: Anfragen der Benutzer (Footer "Support"), Antworten im Adminbereich (Glocke)
const supportHandler = new SupportHandler({ dataDir: path.join(__dirname, "data"), getMailer: () => accountHandler.mailer, accounts: accountHandler.accounts });
// Abbestellen der Support-Benachrichtigung ohne Konto (Schlüssel der Anfrage)
accountHandler.extraUnsubscribe = (topic, key, action) => supportHandler.unsubscribe(topic, key, action);

const restartPlanner = new RestartPlanner({
    dataDir: path.join(__dirname, "data"),
    accounts: accountHandler.accounts,
    getMailer: () => accountHandler.mailer,
    restart: () => restartServer(),
    history: AppVersion.HISTORY,
    // Git-Bereitstellung in Plesk: "touch tmp/deployed.txt" - Neustart je nach Einstellung (Adminbereich → Version)
    deployFile: path.join(__dirname, "tmp", "deployed.txt")
});
restartPlanner.start().catch(error => console.error("[Server] Geplanter Neustart nicht geladen:", error.message));
if (HOSTED) {
    restartPlanner.checkDeploy().catch(() => {});
    restartPlanner.watchDeploy();
}

const adminHandler = new AdminHandler({
    settings,
    getMailer: () => accountHandler.mailer,
    getPayment: () => paymentModule,
    ai: new AiAdmin({ usageLog: aiUsageLog, accounts: accountHandler.accounts, prices: aiPrices, fillSettings: aiFillSettings }),
    onChange: async () => rebuildFromSettings(),
    hosted: HOSTED,
    cronUrl: async req => `${AccessControl.appOrigin(req).origin}${CronHandler.PATH}?key=${await cron.key()}`,
    cronState: () => cron.state(),
    cronRun: () => cron.run("admin", true),
    restart: () => restartServer(),
    restartPlanner,
    // Adminbereich → Verbesserungen (Beispielseiten der Jobbörsen, Stand der Arbeitsagentur-Schnittstelle)
    improvements: new Improvements({ rootDir: __dirname, jobBoardStatus: () => jobBoardHandler.status(), samples: sampleStore }),
    samples: sampleStore,
    fillSamples: aiFillSamples,
    // Für die Erklärung im Adminbereich: Fristen des Aufräumens (immer aus den echten Einstellungen)
    documentsCrypto: () => ({ algorithm: "AES-256-GCM, eigener Schlüssel je Benutzer", keySource: userStore.crypto.source }),
    cronRules: () => ({
        intervalHours: 1,
        internalHours: SecurityConstants.USER_CLEANUP_INTERVAL_MS / (60 * 60 * 1000),
        userMaxAgeDays: SecurityConstants.USER_MAX_AGE_DAYS,
        unfinishedAccountDays: AccountConstants.UNFINISHED_ACCOUNT_MAX_IDLE_DAYS,
        graceDays: AccountConstants.PAYMENT_GRACE_DAYS,
        reminderDays: AccountHandler.paymentSchedule().map(ms => Math.round(ms / (24 * 60 * 60 * 1000))),
        finalReminderDaysBefore: AccountConstants.FINAL_REMINDER_DAYS_BEFORE
    })
});

/**
 * Neustart aus dem Adminbereich. Plesk (Phusion Passenger): tmp/restart.txt im Anwendungsordner berühren - so startet
 * auch Plesk selbst neu - und diesen Prozess geordnet beenden; Passenger startet beim nächsten Aufruf die neuen
 * Dateien. Ohne Passenger (lokal, "node server.js") gibt es niemanden, der neu startet: dann nur ein Hinweis.
 */
async function restartServer() {
    if (!HOSTED) {
        return { ok: false, hosted: false, message: "Lokal gestartet (node server.js): bitte im Terminal mit Strg+C beenden und neu starten." };
    }
    const tmpDir = path.join(__dirname, "tmp");
    await fs.promises.mkdir(tmpDir, { recursive: true });
    await fs.promises.writeFile(path.join(tmpDir, "restart.txt"), new Date().toISOString(), "utf8");
    console.log("[Server] Neustart aus dem Adminbereich angefordert.");
    setTimeout(() => {
        // Laufende Anfragen noch beenden lassen, spätestens nach 5 Sekunden Schluss
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 5000).unref();
    }, 300).unref();
    return { ok: true, hosted: true, message: "Der Server startet neu - in wenigen Sekunden wieder erreichbar." };
}

function rebuildFromSettings() {
    accountHandler.mailer = new Mailer();
    paymentModule = buildPaymentModule();
}

function buildPaymentModule() {
    return PaymentModule.fromEnv(process.env, {
        dataDir: path.join(__dirname, "data"),
        productName: "Bewerbungsmanager",
        referencePrefix: "BM",
        // KI-Guthaben für Anschreiben (aufladen mit 5, 10 oder 20 €; Verbrauch siehe server/ai/AiHandler.js)
        // Nur mit eingerichteter KI (AI_API_KEY); je Aufladung wird die Anzahl der Anschreiben angezeigt
        creditPackages: AiHandler.serviceFromEnv() ? [500, 1000, 2000] : [],
        creditLabel: "KI-Guthaben für Anschreiben",
        creditUnit: { cents: AiHandler.priceFromEnv(), label: "Anschreiben" },
        returnPath: "/#/konto",
        // Rechnungen (PDF und E-Rechnung XML) je Zahlung; Ordner nur für den Admin erreichbar (/invoices/<Jahr>/<Nummer>.pdf|.xml)
        invoiceDir: path.join(__dirname, "invoices"),
        getCustomer: async req => req.account ? { id: req.account.id, name: req.account.email, email: req.account.email } : null,
        isAdmin: req => AccessControl.isAdmin(req),
        clientIp: req => AccessControl.clientIp(req),
        baseUrl: req => AccessControl.appOrigin(req).origin,
        onPaid: info => accountHandler.extendPaid(info),
        onEvent: (type, payment, details) => accountHandler.paymentEvent(type, payment, details),
        onCancel: info => accountHandler.contractCancelled(info)
    });
}

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, `http://localhost:${PORT}`);
        const pathname = url.pathname;
        const method = req.method.toUpperCase();

        // Einstellungen, die ein anderer Prozess geändert hat (Plesk/Passenger), übernehmen
        if (await settings.refresh()) rebuildFromSettings();

        // Admin-Anmeldung mit Schlüssel (Webhosting) und regelmäßige Aufgaben per Aufruf
        await adminAuth.resolve(req);
        if (await adminAuth.handle(req, res, pathname, method)) return;
        if (await cron.handle(req, res, url)) return;

        // Benutzer ohne Anmeldung (Cookie auf dem Rechner des Nutzers); angemeldet gelten die Dateien des Kontos
        req.anonUserId = userSession.resolve(req, res);
        const account = await accountHandler.resolve(req, res);
        req.userId = account ? account.documentsId : req.anonUserId;

        if (await accountHandler.handle(req, res, pathname, method)) {
            return;
        }

        if (await supportHandler.handle(req, res, pathname, method)) {
            return;
        }

        if (await aiHandler.handle(req, res, pathname, method)) {
            return;
        }

        if (await spellCheckHandler.handle(req, res, pathname, method)) {
            return;
        }

        if (await legalHandler.handle(req, res, pathname)) {
            return;
        }

        if (await paymentModule.handle(req, res, pathname)) {
            return;
        }

        if (await adminHandler.handle(req, res, pathname)) {
            return;
        }

        // Adminbereich ohne Anmeldung: zur Anmeldeseite (nur wenn die Anmeldung mit Schlüssel aktiv ist)
        if ((pathname === "/admin" || pathname.startsWith("/admin/")) && !AccessControl.isAdmin(req)
            && adminAuth.enabled() && !AdminAuth.PUBLIC_PAGES.includes(pathname)) {
            res.writeHead(302, { Location: "/admin/login.html", "Cache-Control": "no-store" });
            res.end();
            return;
        }

        // 1. API-Routing
        if (await importInboxHandler.handle(req, res, url, method)) return;

        // Stellenanzeige der Arbeitsagentur über die öffentliche Schnittstelle der Jobsuche (nur diese feste Adresse)
        if (pathname === JobBoardConstants.ARBEITSAGENTUR_PATH && method === "GET") {
            await jobBoardHandler.handle(req, res, url);
            return;
        }

        // Postleitzahl zu Ort/Straße (OpenPLZ API, feste Adresse) - Arbeitsort oder Firma ohne PLZ
        if ((pathname === "/api/geo/zip" || pathname === "/api/geo/city" || pathname === "/api/geo/check") && method === "GET") {
            await zipLookupHandler.handle(req, res, url);
            return;
        }

        if (pathname === "/api/fetch-url" && method === "GET") {
            await proxyHandler.handleFetchUrl(req, res, url);
            return;
        }

        if (pathname === "/api/upload" && method === "POST") {
            await documentHandler.handleUploadDocument(req, res);
            return;
        }

        // Hinweis für alle, die die App offen haben (z.B. geplanter Neustart) - öffentlich, ohne Daten
        if (pathname === "/api/notice" && method === "GET") {
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            // app: Version der App-Dateien auf dem Server - weicht sie von der geladenen ab, bietet die App "Neu laden" an
            res.end(JSON.stringify({ notice: await restartPlanner.notice(), app: await ServerVersion.fileVersion(path.join(__dirname, "js", "constants", "AppVersion.js")) }));
            return;
        }

        if (pathname === "/api/document" && method === "PUT") {
            await documentHandler.handleReplaceDocument(req, res, url);
            return;
        }

        if (pathname === "/api/delete" && method === "DELETE") {
            await documentHandler.handleDeleteDocument(req, res, url);
            return;
        }

        if (pathname === "/api/document-exists" && method === "GET") {
            await documentHandler.handleCheckDocument(req, res, url);
            return;
        }


        // 2. Fallback: Statische Dateien ausliefern
        const handled = await staticFileHandler.serveStaticFile(req, res);
        
        // Falls die Datei nicht gefunden wurde und kein anderer Handler gegriffen hat
        if (!handled) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("404 - Seite oder Datei nicht gefunden");
        }

    } catch(error)
    {
        console.error("Unbehandelter Fehler im Request-Handler:", error);
        if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ error: "Interner Serverfehler." }));
        } else {
            res.end();
        }        
    }
});

// Dateien von Benutzern, die länger als 30 Tage nicht da waren, löschen: beim Start und regelmäßig
// und Konten, die 30 Tage nicht genutzt wurden (ohne Rückfrage, mit allen Daten), Zahlungserinnerungen.
// Läuft höchstens einmal je Stunde für alle Prozesse; beim Webhosting zusätzlich über /api/cron (Plesk).
const cleanupUsers = async () => {
    const removed = await userStore.cleanup();
    if (removed.length) console.log(`[Benutzer] ${removed.length} unbenutzte Benutzer-Ordner gelöscht.`);
    const accounts = await accountHandler.cleanup();
    const supportRemoved = await supportHandler.store.cleanup().catch(() => 0);
    if (supportRemoved) console.log(`[Support] ${supportRemoved} alte Anfragen gelöscht.`);
    if (accounts.length) console.log(`[Konten] ${accounts.length} unbenutzte Konten gelöscht.`);
    // Dateien: ältere nachträglich verschlüsseln, nicht mehr entschlüsselbare löschen (nicht bei falschem Hauptschlüssel)
    const files = await userStore.crypto.maintain(userStore.documentsDir);
    if (files.encrypted) console.log(`[Dateien] ${files.encrypted} ältere Dateien verschlüsselt.`);
    if (files.deleted) console.log(`[Dateien] ${files.deleted} nicht mehr entschlüsselbare Dateien gelöscht: ${files.deletedFiles.join(", ")}`);
    // PayPal/Karte: Zahlungen, bei denen der Käufer nicht zurückkam, beim Anbieter nachfragen
    let payments = { checked: 0, paid: 0, cancelled: 0 };
    try {
        payments = await paymentModule.reconcileOpen();
        if (payments.paid || payments.cancelled) console.log(`[Zahlung] Nachgefragt: ${payments.paid} freigeschaltet, ${payments.cancelled} abgebrochen.`);
    } catch (error) {
        console.error("[Zahlung] Nachfragen fehlgeschlagen:", error.message);
    }
    // Preise von Mistral: monatlich aktualisieren (nur wenn die KI des Bewerbungsmanagers eingerichtet ist)
    let aiPricesUpdated = false;
    if (String(process.env.AI_API_KEY ?? "").trim()) {
        try {
            const result = await aiPrices.updateIfDue();
            aiPricesUpdated = result.updated;
            if (result.updated) console.log(`[KI] Preise aktualisiert: ${result.info.eur.input} / ${result.info.eur.output} € je 1 Mio. Tokens (${result.info.model}).`);
            else if (result.info?.error) console.error("[KI] Preise nicht aktualisiert:", result.info.error);
        } catch (error) {
            console.error("[KI] Preise nicht aktualisiert:", error.message);
        }
    }
    return {
        aiPricesUpdated,
        paymentsPaid: payments.paid,
        paymentsCancelled: payments.cancelled,
        users: removed.length,
        accounts: accounts.length,
        encrypted: files.encrypted,
        unreadableDeleted: files.deleted,
        unencrypted: files.plain,
        keyMismatch: files.keyMismatch
    };
};
const cron = new CronHandler({ dataDir: path.join(__dirname, "data"), task: cleanupUsers });
await cron.key();
await userStore.crypto.key();   // Schlüssel für hochgeladene Dateien beim Start anlegen bzw. prüfen
const runCron = () => cron.run("intern").catch(error => console.error("[Benutzer] Aufräumen fehlgeschlagen:", error));
runCron();
setInterval(runCron, SecurityConstants.USER_CLEANUP_INTERVAL_MS).unref();

server.listen(PORT, HOST, () => {
    const shownHost = HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST;
    console.log(HOSTED
        ? `Bewerbungsmanager ${AppVersion.VERSION} (Server ${ServerVersion.VERSION}) - Server läuft (Webhosting/Plesk). Adminbereich: ${process.env.APP_URL || "<APP_URL>"}/admin/ - Schlüssel in data/admin-key.txt`
        : `Bewerbungsmanager ${AppVersion.VERSION} (Server ${ServerVersion.VERSION}) - Server läuft erfolgreich auf http://${shownHost}:${PORT}`);
});

process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
