// server/UserStore.js
import fs from "node:fs/promises";
import path from "node:path";
import { SecurityConstants } from "./SecurityConstants.js";
import { UserSession } from "./UserSession.js";
import { Logger } from "./Logger.js";

/**
 * Dateien der Benutzer ohne Anmeldung: je Benutzer ein Ordner documents/<Benutzer-Id>/ mit der Datei
 * .lastseen (Zeitpunkt der letzten Nutzung). Ordner, die länger als 30 Tage nicht genutzt wurden, werden
 * gelöscht. Dateien direkt in documents/ (aus der Zeit vor den Benutzern) gehören dem Admin.
 */
export class UserStore {
    static LAST_SEEN = ".lastseen";

    constructor(baseDir, now = Date.now) {
        this.documentsDir = path.join(path.resolve(baseDir), "documents");
        this.now = now;
        this.touched = new Map();
    }

    /**
     * @param {string} userId Benutzer-Id.
     * @returns {string} Ordner des Benutzers.
     */
    userDir(userId) {
        if (!UserSession.ID_REGEX.test(userId)) throw new Error("Ungültige Benutzer-Id.");
        return path.join(this.documentsDir, userId);
    }

    /**
     * Zerlegt einen Link /documents/... in Besitzer und Dateipfad.
     * @param {string} link Link der Datei.
     * @returns {{owner: string|null, legacy: boolean, filePath: string}|null} null bei ungültigem Link.
     */
    resolveLink(link) {
        const match = /^\/documents\/(?:([0-9a-f]{32})\/)?([A-Za-z0-9-]+\.[A-Za-z0-9]{1,10})$/.exec(String(link ?? ""));
        if (!match) return null;

        const [, owner = null, name] = match;
        const filePath = owner ? path.join(this.documentsDir, owner, name) : path.join(this.documentsDir, name);
        return { owner, legacy: !owner, filePath };
    }

    /**
     * Darf der Benutzer die Datei sehen bzw. löschen? Eigene Dateien ja; alte Dateien ohne Benutzer-Ordner nur
     * der Admin. Dateien anderer Benutzer nie, auch nicht für den Admin.
     * @param {string} userId Benutzer-Id der Anfrage.
     * @param {boolean} isAdmin Anfrage des Admins.
     * @param {{owner: string|null, legacy: boolean}} resolved Ergebnis von resolveLink.
     * @returns {boolean}
     */
    canAccess(userId, isAdmin, resolved) {
        if (!resolved) return false;
        if (resolved.legacy) return isAdmin;
        return resolved.owner === userId;
    }

    /**
     * Merkt die Nutzung (höchstens einmal je Stunde), nur wenn der Benutzer schon einen Ordner hat.
     * @param {string} userId Benutzer-Id.
     * @param {boolean} [create] Ordner anlegen (beim Upload).
     */
    async touch(userId, create = false) {
        const now = this.now();
        if (!create && now - (this.touched.get(userId) ?? 0) < SecurityConstants.USER_REFRESH_MS) return;

        const dir = this.userDir(userId);
        try {
            if (create) await fs.mkdir(dir, { recursive: true });
            else await fs.access(dir);
            await fs.writeFile(path.join(dir, UserStore.LAST_SEEN), new Date(now).toISOString());
            this.touched.set(userId, now);
        } catch (error) {
            if (error.code !== "ENOENT") Logger.logError("UserStore.touch", error);
        }
    }

    /**
     * Löscht die Ordner aller Benutzer, die länger als 30 Tage nicht da waren.
     * @returns {Promise<string[]>} Gelöschte Benutzer-Ids.
     */
    async cleanup() {
        const limit = this.now() - SecurityConstants.USER_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
        const removed = [];

        let entries = [];
        try {
            entries = await fs.readdir(this.documentsDir, { withFileTypes: true });
        } catch (error) {
            if (error.code !== "ENOENT") Logger.logError("UserStore.cleanup", error);
            return removed;
        }

        for (const entry of entries) {
            if (!entry.isDirectory() || !UserSession.ID_REGEX.test(entry.name)) continue;

            const dir = path.join(this.documentsDir, entry.name);
            if ((await this.lastSeen(dir)) >= limit) continue;

            await fs.rm(dir, { recursive: true, force: true });
            this.touched.delete(entry.name);
            removed.push(entry.name);
        }
        return removed;
    }

    async lastSeen(dir) {
        try {
            const text = await fs.readFile(path.join(dir, UserStore.LAST_SEEN), "utf-8");
            const time = Date.parse(text);
            if (Number.isFinite(time)) return time;
        } catch {
            // ohne .lastseen zählt die Änderungszeit des Ordners
        }
        return (await fs.stat(dir)).mtimeMs;
    }
}
