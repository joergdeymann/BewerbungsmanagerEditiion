// server.js
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Klassen-Imports
import { StaticFileHandler } from "./server/StaticFileHandler.js";
import { ProxyHandler } from "./server/ProxyHandler.js";
import { DocumentHandler } from "./server/DocumentHandler.js";
import { BrowserSession } from "./server/BrowserSession.js";
import { BrowserHandler } from "./server/BrowserHandler.js";
import { BrowserConstants } from "./shared/BrowserConstants.js";
import { AccessControl } from "./server/AccessControl.js";
import { UserSession } from "./server/UserSession.js";
import { UserStore } from "./server/UserStore.js";
import { SecurityConstants } from "./server/SecurityConstants.js";

// Port und Adresse über Umgebungsvariablen; Standard nur lokal erreichbar (ein Webserver davor leitet weiter).
// Im eigenen Netz erreichbar machen: HOST=0.0.0.0
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Instanziierung der Klassen
const userSession = new UserSession();
const userStore = new UserStore(__dirname);
const staticFileHandler = new StaticFileHandler(__dirname, PORT, userStore);
const proxyHandler = new ProxyHandler();
const documentHandler = new DocumentHandler(__dirname, userStore);
const browserSession = new BrowserSession(__dirname, { log: message => console.log(`[Browser] ${message}`) });
const browserHandler = new BrowserHandler(browserSession);

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, `http://localhost:${PORT}`);
        const pathname = url.pathname;
        const method = req.method.toUpperCase();

        // Benutzer ohne Anmeldung (Cookie auf dem Rechner des Nutzers)
        req.userId = userSession.resolve(req, res);

        // 1. API-Routing
        if (pathname === "/api/fetch-url" && method === "GET") {
            await proxyHandler.handleFetchUrl(req, res, url);
            return;
        }

        if (pathname === BrowserConstants.API_PATH && method === "GET") {
            await browserHandler.handleBrowserFetch(req, res, url);
            return;
        }

        // Zustand des Server-Chrome (Pfade, Versionen) nur für den Admin
        if (pathname === BrowserConstants.STATUS_PATH && method === "GET" && AccessControl.isAdmin(req)) {
            await browserHandler.handleBrowserStatus(req, res);
            return;
        }

        if (pathname === "/api/upload" && method === "POST") {
            await documentHandler.handleUploadDocument(req, res);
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
const cleanupUsers = () => userStore.cleanup()
    .then(removed => removed.length && console.log(`[Benutzer] ${removed.length} unbenutzte Benutzer-Ordner gelöscht.`))
    .catch(error => console.error("[Benutzer] Aufräumen fehlgeschlagen:", error));
cleanupUsers();
setInterval(cleanupUsers, SecurityConstants.USER_CLEANUP_INTERVAL_MS).unref();

server.listen(PORT, HOST, () => {
    const shownHost = HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST;
    console.log(`Server läuft erfolgreich auf http://${shownHost}:${PORT}`);

    browserSession.status().then(status => {
        console.log(status.executable
            ? `[Browser] Chrome/Edge gefunden: ${status.executable} (Node ${status.node}, WebSocket: ${status.webSocket ? "ja" : "NEIN"})`
            : `[Browser] ACHTUNG: ${status.executableError}`);
    });
});

// Einen vom Server gestarteten Chrome beim Beenden des Servers mit schliessen.
process.on("exit", () => browserSession.killNow());
process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
