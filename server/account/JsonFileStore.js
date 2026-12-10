// server/account/JsonFileStore.js
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Kleine JSON-Datei als Speicher: wird einmal gelesen und im Speicher gehalten; Änderungen laufen
 * nacheinander (keine gleichzeitigen Schreibvorgänge) und werden sicher geschrieben (erst Hilfsdatei, dann
 * umbenennen). Für einen einzelnen Node-Prozess gedacht.
 */
export class JsonFileStore {
    constructor(filePath, createDefault = () => ({})) {
        this.filePath = filePath;
        this.createDefault = createDefault;
        this.data = null;
        this.queue = Promise.resolve();
    }

    async read() {
        if (this.data) return this.data;
        try {
            this.data = JSON.parse(await fs.readFile(this.filePath, "utf-8"));
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
            this.data = this.createDefault();
        }
        return this.data;
    }

    /**
     * Ändert die Daten und schreibt sie.
     * @param {Function} change Bekommt die Daten (veränderbar), darf ein Ergebnis zurückgeben.
     * @returns {Promise<*>} Ergebnis von change.
     */
    update(change) {
        const run = this.queue.then(async () => {
            const data = await this.read();
            const result = await change(data);
            await JsonFileStore.writeAtomic(this.filePath, data);
            return result;
        });
        this.queue = run.catch(() => {});
        return run;
    }

    static async writeAtomic(filePath, data) {
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const temp = `${filePath}.${process.pid}.tmp`;
        await fs.writeFile(temp, JSON.stringify(data), { mode: 0o600 });
        await fs.rename(temp, filePath);
    }
}
