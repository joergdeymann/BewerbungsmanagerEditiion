import { AppDB } from "../store/AppDB.js";

// IndexedDB ist asynchron, Overview greift aber synchron auf getAll()/getById() zu.
// Deshalb: einmal beim Start laden, danach aus dem Speicher-Array bedienen.
export class AppCache {
    constructor(skillCache = null) {
        this.db = new AppDB();
        this.applications = [];
        this.skillCache = skillCache;
    }

    async load() {
        this.applications = await this.db.getAll();
    }

    /** Aktive Bewerbungen (ohne Papierkorb). */
    getAll() {
        return this.applications.filter(app => !app.trashedAt);
    }

    /** Bewerbungen im Papierkorb, zuletzt gelöschte zuerst. */
    getTrash() {
        return this.applications.filter(app => app.trashedAt).sort((a, b) => String(b.trashedAt).localeCompare(String(a.trashedAt)));
    }

    /** Alle, auch im Papierkorb (Datensicherung). */
    getEverything() {
        return this.applications;
    }

    /** Tage, die eine gelöschte Bewerbung im Papierkorb bleibt. */
    static TRASH_DAYS = 30;

    /** In den Papierkorb (wiederherstellbar bis zum endgültigen Löschen nach TRASH_DAYS Tagen). */
    async moveToTrash(id) {
        const app = this.getById(id);
        if (!app || app.trashedAt) return;
        app.trashedAt = new Date().toISOString();
        await this.save(app);
    }

    async restore(id) {
        const app = this.getById(id);
        if (!app || !app.trashedAt) return;
        app.trashedAt = "";
        await this.save(app);
    }

    /** Tag, an dem eine Bewerbung im Papierkorb endgültig gelöscht wird. */
    static purgeDate(app) {
        const at = Date.parse(app?.trashedAt ?? "");
        return Number.isFinite(at) ? new Date(at + AppCache.TRASH_DAYS * 24 * 60 * 60 * 1000) : null;
    }

    /** Was länger als TRASH_DAYS im Papierkorb liegt, endgültig löschen. @returns {Promise<number>} Anzahl */
    async purgeTrash(now = Date.now()) {
        const due = this.getTrash().filter(app => AppCache.purgeDate(app)?.getTime() <= now);
        for (const app of due) await this.delete(app.id);
        return due.length;
    }

    /**
     * Gleiche Bewerbung schon vorhanden (Firma und Stelle gleich, ohne Groß-/Kleinschreibung und Leerzeichen)?
     * @param {object} application Neue Bewerbung.
     * @returns {object|null} Vorhandene Bewerbung (auch aus dem Papierkorb).
     */
    findSame(application) {
        const key = app => {
            const name = String(app.company?.name ?? "").toLowerCase().replace(/\s+/g, " ").trim();
            const title = String(app.job?.title ?? "").toLowerCase().replace(/\s+/g, " ").trim();
            return name && title ? `${name}|${title}` : "";
        };
        const wanted = key(application);
        if (!wanted) return null;
        return this.applications.find(app => app !== application && app.id && app.id !== application.id && key(app) === wanted) ?? null;
    }

    getById(id) {
        return this.applications.find(app => app.id === id);
    }

    async save(application) {
        const id = await this.db.save(application);
        application.id = id;

        const index = this.applications.findIndex(app => app.id === id);
        if (index === -1) {
            this.applications.push(application);
        } else {
            this.applications[index] = application;
        }

        if (this.skillCache) {
            await this.skillCache.syncFromApplication(application);
        }

        return id;
    }

    async delete(id) {
        await this.db.delete(id);
        this.applications = this.applications.filter(app => app.id !== id);
    }
}
