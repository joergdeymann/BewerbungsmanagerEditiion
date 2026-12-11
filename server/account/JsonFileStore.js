// server/account/JsonFileStore.js
import fs from "node:fs/promises";
import path from "node:path";
import { FileLock } from "../../payment/server/FileLock.js";

/**
 * Kleine JSON-Datei als Speicher. Wird im Speicher gehalten und neu gelesen, sobald sich die Datei geändert hat
 * (z.B. durch einen zweiten Node-Prozess, wie ihn Plesk/Passenger starten kann). Änderungen laufen unter einer
 * Sperre über Prozessgrenzen (FileLock), lesen vorher den aktuellen Stand und werden sicher geschrieben
 * (erst Hilfsdatei, dann umbenennen).
 */
export class JsonFileStore {
    constructor(filePath, createDefault = () => ({})) {
        this.filePath = filePath;
        this.createDefault = createDefault;
        this.data = null;
        this.stamp = null;
    }

    async read() {
        const stamp = await FileLock.stamp(this.filePath);
        if (this.data && stamp === this.stamp) return this.data;
        try {
            this.data = JSON.parse(await fs.readFile(this.filePath, "utf-8"));
            this.stamp = stamp;
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
            this.data = this.createDefault();
            this.stamp = null;
        }
        return this.data;
    }

    /**
     * Ändert die Daten und schreibt sie.
     * @param {Function} change Bekommt die Daten (veränderbar), darf ein Ergebnis zurückgeben.
     * @returns {Promise<*>} Ergebnis von change.
     */
    update(change) {
        return FileLock.with(this.filePath, async () => {
            const data = await this.read();
            const result = await change(data);
            await JsonFileStore.writeAtomic(this.filePath, data);
            this.stamp = await FileLock.stamp(this.filePath);
            return result;
        });
    }

    static async writeAtomic(filePath, data) {
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const temp = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
        await fs.writeFile(temp, JSON.stringify(data), { mode: 0o600 });
        await fs.rename(temp, filePath);
    }
}
