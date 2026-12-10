// server/DocumentHandler.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { Logger } from "./Logger.js";
import { FileConstants } from "../shared/FileConstants.js";
import { AccessControl } from "./AccessControl.js";
import { UserStore } from "./UserStore.js";

/**
 * Hochladen, Löschen und Prüfen von Dateien. Jede Datei liegt im Ordner ihres Benutzers
 * (documents/<Benutzer-Id>/, siehe UserSession/UserStore); jeder Benutzer sieht und löscht nur seine eigenen.
 * Die Benutzer-Id der Anfrage steht in req.userId (gesetzt in server.js).
 */
export class DocumentHandler {

    /**
     * @param {string} baseDir Projektordner.
     * @param {UserStore} [userStore] Ablage der Benutzer-Dateien.
     */
    constructor(baseDir, userStore = new UserStore(baseDir)) {
        this.baseDir = baseDir;
        this.userStore = userStore;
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

        try {
            const buffer = await this.readBody(req);
            if (!buffer) {
                this.sendTooLarge(res);
                return;
            }

            const storedName = crypto.randomUUID() + extension;
            await this.userStore.touch(req.userId, true);
            await fs.writeFile(path.join(this.userStore.userDir(req.userId), storedName), buffer);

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
