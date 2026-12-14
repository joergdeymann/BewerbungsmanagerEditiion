import { LocalDB } from "./LocalDB.js";
import { AppDB } from "./AppDB.js";
import { StoreEvents } from "./StoreEvents.js";
import { ProfileModel } from "../models/ProfileModel.js";

/**
 * Lesen und Speichern von "Meine Angaben" (ProfileModel). Nutzt denselben Object Store wie die Bewerbungen,
 * damit der Abgleich mit dem Konto und die Datensicherung ihn mitnehmen.
 */
export class ProfileStore {

    async ensureStore() {
        if (LocalDB.storeName !== AppDB.storeName) {
            await LocalDB.create(AppDB.storeName);
        }
    }

    /** @returns {Promise<ProfileModel>} Gespeicherte Angaben oder leere mit Standardregeln. */
    async get() {
        await this.ensureStore();
        const profile = new ProfileModel();
        profile.data = await LocalDB.get(ProfileModel.ID);
        return profile;
    }

    /**
     * @param {ProfileModel} profile Angaben.
     * @returns {Promise<string>} Id.
     */
    async save(profile) {
        await this.ensureStore();
        profile.updatedAt = new Date().toISOString();
        const id = await LocalDB.update(profile.data);
        StoreEvents.emit("save", id);
        return id;
    }
}
