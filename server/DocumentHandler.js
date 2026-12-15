// server/DocumentHandler.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { Logger } from "./Logger.js";
import { FileConstants } from "../shared/FileConstants.js";
import { AccessControl } from "./AccessControl.js";
import { UserStore } from "./UserStore.js";
import { RateLimiter } from "./RateLimiter.js";
import { SecurityConstants } from "./SecurityConstants.js";
import { AccountConstants } from "./account/AccountConstants.js";

/**
 * Hochladen, Löschen und Prüfen von Dateien. Jede Datei liegt im Ordner ihres Benutzers
 * (documents/<Benutzer-Id>/, siehe UserSession/UserStore); jeder Benutzer sieht und löscht nur seine eigenen.
 * Die Benutzer-Id der Anfrage steht in req.userId (gesetzt in server.js). Dateien werden verschlüsselt
 * gespeichert (FileCrypto) und beim Ausliefern (StaticFileHandler) entschlüsselt.
 */
export class DocumentHandler {

    /**
     * @param {string} baseDir Projektordner.
     * @param {UserStore} [userStore] Ablage der Benutzer-Dateien.
     */
    constructor(baseDir, userStore = new UserStore(baseDir), options = {}) {
        this.baseDir = baseDir;
        this.userStore = userStore;
        this.maxFiles = options.maxFiles ?? SecurityConstants.USER_MAX_FILES;
        this.maxBytes = options.maxBytes ?? SecurityConstants.USER_MAX_BYTES;
        this.accountMaxFiles = options.accountMaxFiles ?? AccountConstants.ACCOUNT_MAX_FILES;
        this.accountMaxBytes = options.accountMaxBytes ?? AccountConstants.ACCOUNT_MAX_BYTES;
        this.userLimiter = options.userLimiter
            ?? new RateLimiter(SecurityConstants.UPLOAD_LIMIT_USER, SecurityConstants.UPLOAD_LIMIT_WINDOW_MS);
        this.ipLimiter = options.ipLimiter
            ?? new RateLimiter(SecurityConstants.UPLOAD_LIMIT_IP, SecurityConstants.UPLOAD_LIMIT_WINDOW_MS);
        this.replaceLimiter = options.replaceLimiter
            ?? new RateLimiter(SecurityConstants.REPLACE_LIMIT_USER, SecurityConstants.UPLOAD_LIMIT_WINDOW_MS);
    }

    /**
     * Datei-Upload: Prüft Herkunft, Endung und Dateigröße (auch während des Datenstroms).
     */
    async handleUploadDocument(req, res) {
        if (!AccessControl.isSameOrigin(req)) {
            this.sendJson(res, 403, { error: "Anfrage nicht erlaubt." });
            return;
        }

        const originalName = this.decodeName(req.headers["x-original-filename"]);
        if (!originalName) {
            this.sendJson(res, 400, { error: "Kein Dateiname übergeben (X-Original-Filename)." });
            return;
        }

        const extension = path.extname(originalName).toLowerCase();
        if (!FileConstants.UPLOAD_EXTENSIONS.includes(extension)) {
            this.sendJson(res, 415, { error: `Dateityp nicht erlaubt. Erlaubt sind: ${FileConstants.UPLOAD_EXTENSIONS.join(", ")}.` });
            return;
        }

        const contentLength = Number(req.headers["content-length"]);
        if (Number.isFinite(contentLength) && contentLength > FileConstants.MAX_UPLOAD_SIZE) {
            this.sendTooLarge(res);
            return;
        }

        if (!this.userLimiter.allow(req.userId) || !this.ipLimiter.allow(AccessControl.clientIp(req))) {
            this.sendJson(res, 429, { error: "Zu viele Uploads in kurzer Zeit. Bitte später erneut versuchen." });
            return;
        }

        try {
            const buffer = await this.readBody(req);
            if (!buffer) {
                this.sendTooLarge(res);
                return;
            }

            // Angemeldet (Konto): mehr Speicher als ohne Anmeldung
            const maxFiles = req.account ? this.accountMaxFiles : this.maxFiles;
            const maxBytes = req.account ? this.accountMaxBytes : this.maxBytes;
            const usage = await this.userStore.usage(req.userId);
            if (usage.files + 1 > maxFiles) {
                this.sendJson(res, 507, { error: `Höchstens ${maxFiles} Dateien möglich. Bitte zuerst nicht mehr benötigte Dateien löschen.` });
                return;
            }
            if (usage.bytes + buffer.length > maxBytes) {
                const megabytes = Math.round(maxBytes / 1024 / 1024);
                this.sendJson(res, 507, { error: `Speicherplatz voll (höchstens ${megabytes} MB). Bitte zuerst nicht mehr benötigte Dateien löschen.` });
                return;
            }

            const storedName = crypto.randomUUID() + extension;
            await this.userStore.touch(req.userId, true);
            // verschlüsselt ablegen (AES-256-GCM, siehe FileCrypto)
            await this.userStore.crypto.writeFile(path.join(this.userStore.userDir(req.userId), storedName), buffer);

            this.sendJson(res, 200, {
                link: `/documents/${req.userId}/${storedName}`,
                originalName
            });

        } catch (error) {
            Logger.logError("DocumentHandler.handleUploadDocument", error);

            const accessDenied = error.code === "EACCES" || error.code === "EPERM";
            const message = accessDenied
                ? "Zugriff verweigert - der Zielordner ist schreibgeschützt."
                : "Datei konnte nicht gespeichert werden.";
            this.sendJson(res, accessDenied ? 403 : 500, { error: message });
        }
    }

    /**
     * @returns {Promise<Buffer|null>} Inhalt oder null, wenn die Datei zu groß ist.
     */
    async readBody(req) {
        const chunks = [];
        let currentSize = 0;
        let tooLarge = false;

        // Fallback, falls Content-Length fehlt (z.B. chunked encoding) oder gefälscht war
        for await (const chunk of req) {
            currentSize += chunk.length;
            if (currentSize > FileConstants.MAX_UPLOAD_SIZE) {
                tooLarge = true;
                continue;
            }
            chunks.push(chunk);
        }

        return tooLarge ? null : Buffer.concat(chunks);
    }

    decodeName(header = "") {
        try {
            return path.basename(decodeURIComponent(String(header))).trim();
        } catch {
            return "";
        }
    }

    /**
     * Löscht eine zuvor hochgeladene Datei des eigenen Benutzers.
     */
    async handleDeleteDocument(req, res, url) {
        if (!AccessControl.isSameOrigin(req)) {
            this.sendJson(res, 403, { error: "Anfrage nicht erlaubt." });
            return;
        }

        const resolved = this.userStore.resolveLink(url.searchParams.get("link"));
        if (!this.userStore.canAccess(req.userId, AccessControl.isAdmin(req), resolved)) {
            this.sendJson(res, 403, { error: "403 - Zugriff verweigert" });
            return;
        }

        try {
            await fs.unlink(resolved.filePath);
            if (!resolved.legacy) await this.userStore.touch(req.userId);
            this.sendJson(res, 200, { success: true, message: "Datei erfolgreich gelöscht." });
        } catch (error) {
            if (error.code === "ENOENT") {
                this.sendJson(res, 404, { error: "Datei nicht gefunden." });
            } else {
                Logger.logError("DocumentHandler.handleDeleteDocument", error);
                this.sendJson(res, 500, { error: "Fehler beim Löschen der Datei." });
            }
        }
    }

    /**
     * Ersetzt den Inhalt einer eigenen, bereits hochgeladenen Textdatei (gleicher GUID-Name, wieder verschlüsselt).
     * Dient den gespeicherten KI-Texten des Anschreibens, die sich beim Bearbeiten oft ändern - ohne jedes Mal eine
     * neue Datei anzulegen. Nur eigene Dateien (auch nicht der Admin), nur SecurityConstants.REPLACE_EXTENSIONS.
     */
    async handleReplaceDocument(req, res, url) {
        if (!AccessControl.isSameOrigin(req)) {
            this.sendJson(res, 403, { error: "Anfrage nicht erlaubt." });
            return;
        }
        const resolved = this.userStore.resolveLink(url.searchParams.get("link"));
        if (!resolved || resolved.legacy || !this.userStore.canAccess(req.userId, false, resolved)) {
            this.sendJson(res, 403, { error: "403 - Zugriff verweigert" });
            return;
        }
        if (!SecurityConstants.REPLACE_EXTENSIONS.includes(path.extname(resolved.filePath).toLowerCase())) {
            this.sendJson(res, 415, { error: "Diese Datei kann nicht ersetzt werden." });
            return;
        }
        const contentLength = Number(req.headers["content-length"]);
        if (Number.isFinite(contentLength) && contentLength > FileConstants.MAX_UPLOAD_SIZE) {
            this.sendTooLarge(res);
            return;
        }
        if (!this.replaceLimiter.allow(req.userId)) {
            this.sendJson(res, 429, { error: "Zu viele Änderungen in kurzer Zeit. Bitte später erneut versuchen." });
            return;
        }
        try {
            const old = await fs.stat(resolved.filePath);
            const buffer = await this.readBody(req);
            if (!buffer) {
                this.sendTooLarge(res);
                return;
            }
            const maxBytes = req.account ? this.accountMaxBytes : this.maxBytes;
            const usage = await this.userStore.usage(req.userId);
            if (usage.bytes - old.size + buffer.length > maxBytes) {
                const megabytes = Math.round(maxBytes / 1024 / 1024);
                this.sendJson(res, 507, { error: `Speicherplatz voll (höchstens ${megabytes} MB). Bitte zuerst nicht mehr benötigte Dateien löschen.` });
                return;
            }
            await this.userStore.touch(req.userId, true);
            await this.userStore.crypto.writeFile(resolved.filePath, buffer);
            this.sendJson(res, 200, { link: url.searchParams.get("link") });
        } catch (error) {
            if (error.code === "ENOENT") {
                this.sendJson(res, 404, { error: "Datei nicht gefunden." });
                return;
            }
            Logger.logError("DocumentHandler.handleReplaceDocument", error);
            this.sendJson(res, 500, { error: "Datei konnte nicht gespeichert werden." });
        }
    }

    /**
     * Prüft rein, ob eine Datei existiert (analog zu File.Exists) - antwortet immer mit 200, das Ergebnis
     * steckt im Body. Dateien anderer Benutzer gelten als nicht vorhanden.
     */
    async handleCheckDocument(req, res, url) {
        const resolved = this.userStore.resolveLink(url.searchParams.get("link"));
        let exists = false;

        if (this.userStore.canAccess(req.userId, AccessControl.isAdmin(req), resolved)) {
            try {
                await fs.access(resolved.filePath);
                exists = true;
                if (!resolved.legacy) await this.userStore.touch(req.userId);
            } catch {
                exists = false;
            }
        }

        this.sendJson(res, 200, { exists });
    }

    sendTooLarge(res) {
        this.sendJson(res, 413, { error: `Datei zu groß. Maximal zulässig sind ${FileConstants.MAX_UPLOAD_SIZE_MB} MB.` });
    }

    sendJson(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(body));
    }
}
