// server/StaticFileHandler.js
import fs from "node:fs/promises";
import path from "node:path";
import { MimeTypes } from "./MimeTypes.js";
import { Logger } from "./Logger.js";
import { AccessControl } from "./AccessControl.js";
import { SecurityConstants } from "./SecurityConstants.js";
import { UserStore } from "./UserStore.js";

/**
 * Liefert Dateien aus. Öffentlich nur, was die App braucht (SecurityConstants.PUBLIC_FILES/PUBLIC_DIRS);
 * alle übrigen Projektdateien (AI/, dok/, testdata/, patch/, admin/, server/, ...) nur für den Admin
 * (AccessControl.isAdmin). Hochgeladene Dateien (documents/) nur für ihren Benutzer (req.userId). Versteckte Dateien und Ordner (.git, .env, .chrome-profile, ...) und node_modules
 * nie. Nicht erlaubte Pfade antworten wie fehlende Dateien (404), damit nichts über das Projekt verraten wird.
 */
export class StaticFileHandler {
    constructor(baseDir, port, userStore = new UserStore(baseDir)) {
        this.baseDir = path.resolve(baseDir);
        this.port = port;
        this.userStore = userStore;
    }

    /**
     * @param {string} relativePath Pfad relativ zum Projektordner, mit "/" getrennt.
     * @param {boolean} isDirectory true, wenn der Pfad ein Ordner ist.
     * @returns {"public"|"admin"|"owner"|"never"} Freigabe des Pfads ("owner": hochgeladene Datei).
     */
    static access(relativePath, isDirectory = false) {
        const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
        const asDir = isDirectory && normalized ? `${normalized.replace(/\/$/, "")}/` : normalized;
        const segments = normalized.split("/").filter(Boolean);

        if (segments.some(segment => segment.startsWith("."))) return "never";
        if (SecurityConstants.NEVER_DIRS.some(dir => asDir === dir || asDir.startsWith(dir))) return "never";
        if (SecurityConstants.NEVER_FILES.includes(normalized)) return "never";

        if (asDir === "documents/" || asDir.startsWith("documents/")) return "owner";
        if (normalized === "" || SecurityConstants.PUBLIC_FILES.includes(normalized)) return "public";
        if (SecurityConstants.PUBLIC_DIRS.some(dir => asDir.startsWith(dir))) return "public";
        return "admin";
    }

    /**
     * @param {import("node:http").IncomingMessage} req Anfrage (req.userId).
     * @param {string} relativePath Pfad relativ zum Projektordner.
     * @returns {boolean} true, wenn die Datei dem Benutzer der Anfrage gehört.
     */
    canReadDocument(req, relativePath) {
        const resolved = this.userStore.resolveLink(`/${relativePath}`);
        const allowed = this.userStore.canAccess(req.userId, AccessControl.isAdmin(req), resolved);
        if (allowed && !resolved.legacy) this.userStore.touch(req.userId);
        return allowed;
    }

    async serveStaticFile(req, res) {
        try {
            const url = new URL(req.url, `http://localhost:${this.port}`);
            const requestedPath = decodeURIComponent(url.pathname);
            const relativePath = requestedPath.replace(/^\/+/, "");
            const filePath = path.resolve(this.baseDir, relativePath);

            if (filePath !== this.baseDir && !filePath.startsWith(this.baseDir + path.sep)) {
                res.writeHead(403);
                res.end("403 - Zugriff verweigert");
                return true;
            }

            const stats = await fs.stat(filePath);

            // Ordner ohne "/" am Ende (z.B. /admin): auf /admin/ umleiten, damit relative Pfade der Seite stimmen
            if (stats.isDirectory() && relativePath !== "" && !requestedPath.endsWith("/")) {
                const access = StaticFileHandler.access(relativePath, true);
                if (access === "never" || (access === "admin" && !AccessControl.isAdmin(req))) return false;
                res.writeHead(301, { Location: `${url.pathname}/${url.search}`, "Cache-Control": "no-store" });
                res.end();
                return true;
            }

            const resolvedPath = stats.isDirectory()
                ? path.join(filePath, "index.html")
                : filePath;

            const relativeResolved = path.relative(this.baseDir, resolvedPath).split(path.sep).join("/");
            const access = StaticFileHandler.access(relativeResolved);
            if (access === "never" || (access === "admin" && !AccessControl.isAdmin(req))) {
                return false;
            }
            if (access === "owner" && !this.canReadDocument(req, relativeResolved)) {
                return false;
            }

            // Hochgeladene Dateien liegen verschlüsselt (FileCrypto), alte unverschlüsselte kommen unverändert
            let file = access === "owner" ? await this.userStore.crypto.readFile(resolvedPath) : await fs.readFile(resolvedPath);
            // Startseite: eigene CSS-/JS-Dateien mit ?v=<App-Version>, damit auch ein Zwischenspeicher vor dem Server
            // (z.B. nginx bei Plesk) nach einem Update die neuen Dateien liefert
            if (relativeResolved === "index.html") file = await StaticFileHandler.versioned(file, this.baseDir);
            const contentType = MimeTypes.getContentType(resolvedPath);

            // Entwicklungsserver: keine Browser-Caches, damit ES-Module nach
            // Codeaenderungen nicht veraltet ausgeliefert werden.
            res.writeHead(200, {
                "Content-Type": contentType,
                "Cache-Control": "no-store, must-revalidate",
                "X-Content-Type-Options": "nosniff"
            });
            res.end(file);
            return true;

        } catch (error) {
            if (error.code === "ENOENT" || error.code === "EISDIR" || error.code === "ENOTDIR" || error instanceof URIError) {
                return false;
            }

            // Non-blocking Logger
            Logger.logError("StaticFileHandler", error);
            
            res.writeHead(500);
            res.end("500 - Interner Serverfehler");
            return true;
        }
    }

    /**
     * index.html: lokale href/src auf .css/.js um ?v=<Version aus js/constants/AppVersion.js> ergänzen.
     * @param {Buffer|string} file Inhalt.
     * @param {string} baseDir Wurzel der App.
     * @returns {Promise<string>}
     */
    static async versioned(file, baseDir) {
        let version = "";
        try {
            version = (await fs.readFile(path.join(baseDir, "js", "constants", "AppVersion.js"), "utf8")).match(/VERSION\s*=\s*"([^"]+)"/)?.[1] ?? "";
        } catch {
            version = "";
        }
        const html = String(file);
        if (!version) return html;
        return html.replace(/\b(href|src)="(?!https?:|\/\/|data:)([^"?#]+\.(?:css|js))"/g, (match, attribute, url) => `${attribute}="${url}?v=${encodeURIComponent(version)}"`);
    }
}
