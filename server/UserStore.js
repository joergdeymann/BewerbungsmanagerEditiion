// server/UserStore.js
import fs from "node:fs/promises";
import path from "node:path";
import { SecurityConstants } from "./SecurityConstants.js";
import { UserSession } from "./UserSession.js";
import { Logger } from "./Logger.js";
import { FileCrypto } from "./FileCrypto.js";

/**
 * Dateien der Benutzer ohne Anmeldung: je Benutzer ein Ordner documents/<Benutzer-Id>/ mit der Datei
 * .lastseen (Zeitpunkt der letzten Nutzung). Ordner, die länger als 30 Tage nicht genutzt wurden, werden
 * gelöscht. Dateien direkt in documents/ (aus der Zeit vor den Benutzern) gehören dem Admin.
 */
export class UserStore {
    static LAST_SEEN = ".lastseen";
    // Ordner eines Kontos (Anmeldung): wird nicht nach 30 Tagen gelöscht
    static ACCOUNT_MARKER = ".account";

    /**
     * @param {string} baseDir Projektordner.
     * @param {Function} [now] Uhr (Tests).
     * @param {{ crypto?: FileCrypto }} [options] Verschlüsselung der Dateien (Standard: Schlüssel in data/).
     */
    constructor(baseDir, now = Date.now, options = {}) {
        this.documentsDir = path.join(path.resolve(baseDir), "documents");
        this.crypto = options.crypto ?? new FileCrypto({ dataDir: path.join(path.resolve(baseDir), "data"), documentsDir: this.documentsDir });
        this.crypto.documentsDir ??= this.documentsDir;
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
     * Belegter Speicher des Benutzers (ohne .lastseen).
     * @param {string} userId Benutzer-Id.
     * @returns {Promise<{files: number, bytes: number}>}
     */
    async usage(userId) {
        const usage = { files: 0, bytes: 0 };
        let entries = [];
        try {
            entries = await fs.readdir(this.userDir(userId), { withFileTypes: true });
        } catch (error) {
            if (error.code === "ENOENT") return usage;
            throw error;
        }

        for (const entry of entries) {
            if (!entry.isFile() || entry.name.startsWith(".")) continue;
            const file = path.join(this.userDir(userId), entry.name);
            const stats = await fs.stat(file);
            usage.files++;
            // verschlüsselte Dateien: die eigentliche Größe zählt (ohne Kopf und Prüfsumme der Verschlüsselung)
            usage.bytes += stats.size - (await FileCrypto.overhead(file, stats.size));
        }
        return usage;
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
            if (await this.isAccount(dir)) continue;
            if ((await this.lastSeen(dir)) >= limit) continue;

            await fs.rm(dir, { recursive: true, force: true });   // mit dem Schlüssel des Benutzers (.key)
            this.touched.delete(entry.name);
            this.crypto.forget(entry.name);
            removed.push(entry.name);
        }
        return removed;
    }

    async isAccount(dir) {
        return fs.access(path.join(dir, UserStore.ACCOUNT_MARKER)).then(() => true, () => false);
    }

    /**
     * Kennzeichnet den Ordner als Konto-Ordner (legt ihn bei Bedarf an).
     * @param {string} userId Benutzer-Id des Kontos (documentsId).
     */
    async markAccount(userId) {
        const dir = this.userDir(userId);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, UserStore.ACCOUNT_MARKER), "");
    }

    /**
     * Verschiebt alle Dateien eines Benutzers zu einem anderen (Anmeldung: Dateien dieses Browsers ins Konto).
     * @param {string} fromId Bisherige Benutzer-Id.
     * @param {string} toId Neue Benutzer-Id.
     * @returns {Promise<number>} Anzahl verschobener Dateien.
     */
    async moveFiles(fromId, toId) {
        const from = this.userDir(fromId);
        const to = this.userDir(toId);
        let entries = [];
        try {
            entries = await fs.readdir(from, { withFileTypes: true });
        } catch (error) {
            if (error.code === "ENOENT") return 0;
            throw error;
        }

        await fs.mkdir(to, { recursive: true });
        let moved = 0;
        for (const entry of entries) {
            if (!entry.isFile() || entry.name.startsWith(".")) continue;
            // Jeder Benutzer hat seinen eigenen Schlüssel: mit dem alten entschlüsseln, mit dem neuen verschlüsseln
            const source = path.join(from, entry.name);
            await this.crypto.writeFile(path.join(to, entry.name), await this.crypto.readFile(source));
            await fs.unlink(source);
            moved++;
        }
        if (!(await this.isAccount(from))) {
            await fs.rm(from, { recursive: true, force: true });
            this.crypto.forget(fromId);
        }
        this.touched.delete(fromId);
        return moved;
    }

    /**
     * Löscht alle Dateien eines Benutzers (Konto löschen).
     * @param {string} userId Benutzer-Id.
     */
    async removeUser(userId) {
        // löscht auch den Schlüssel des Benutzers (.key): Kopien der Dateien in Sicherungen sind danach unlesbar
        await fs.rm(this.userDir(userId), { recursive: true, force: true });
        this.crypto.forget(userId);
        this.touched.delete(userId);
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
