import { LocalDB } from "./LocalDB.js";
import { AppModel } from "../models/AppModel.js";
import { ProfileModel } from "../models/ProfileModel.js";
import { SkillListModel } from "../models/SkillListModel.js";
import { StoreEvents } from "./StoreEvents.js";

export class AppDB {
    static storeName = "Bewerbungsmanager";

    constructor() {
        this.ready = LocalDB.create(AppDB.storeName);
    }

    // Wählt den Object Store erneut aus, falls LocalDB zwischenzeitlich für einen
    // anderen Store verwendet wurde. So bleibt der Store für jede Operation zuverlässig verfügbar.
    async ensureStore() {
        await this.ready;
        if (LocalDB.storeName !== AppDB.storeName) {
            await LocalDB.create(AppDB.storeName);
        }
    }

    async save(appModel) {
        await this.ensureStore();
        // Zeitpunkt der Änderung: beim Abgleich gewinnt die neuere Fassung
        appModel.updatedAt = new Date().toISOString();
        const id = await LocalDB.updateOrAdd(appModel.data);
        StoreEvents.emit("save", id);
        return id;
    }

    async get(id) {
        await this.ensureStore();
        const raw = await LocalDB.get(id);
        if (!raw) return null;

        const app = new AppModel();
        app.data = raw;
        return app;
    }

    async getAll() {
        await this.ensureStore();
        const rawList = await LocalDB.get();
        // "Meine Angaben" und die Liste der Kenntnisse liegen im selben Speicher, sind aber keine Bewerbungen
        return rawList.filter(raw => raw.id !== ProfileModel.ID && raw.id !== SkillListModel.GLOBAL_ID).map(raw => {
            const app = new AppModel();
            app.data = raw;
            return app;
        });
    }

    async delete(id) {
        await this.ensureStore();
        await LocalDB.delete(id);
        StoreEvents.markDeleted(id);
        StoreEvents.emit("delete", id);
    }
}
