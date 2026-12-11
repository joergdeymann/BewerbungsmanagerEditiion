// payment/server/FileLock.js
import fs from "node:fs/promises";

/**
 * Sperre über Prozessgrenzen hinweg (mehrere Node-Prozesse, z.B. wenn Plesk/Passenger mehr als einen Prozess
 * startet): Ein Ordner "<Datei>.lock" wird angelegt (mkdir ist atomar) und nach der Arbeit entfernt.
 * Bleibt eine Sperre nach einem Absturz liegen, gilt sie nach STALE_MS als verwaist und wird übernommen.
 * Innerhalb eines Prozesses laufen Aufrufe zusätzlich nacheinander (Warteschlange je Datei).
 */
export class FileLock {
    static STALE_MS = 15000;
    static WAIT_MS = 15000;
    static queues = new Map();

    /**
     * @param {string} file Datei, die geschützt wird.
     * @param {Function} work async () => Ergebnis.
     */
    static async with(file, work) {
        const previous = FileLock.queues.get(file) ?? Promise.resolve();
        const run = previous.then(() => FileLock.locked(file, work));
        FileLock.queues.set(file, run.catch(() => {}));
        return run;
    }

    static async locked(file, work) {
        const lock = `${file}.lock`;
        const start = Date.now();
        for (;;) {
            try {
                await fs.mkdir(lock);
                break;
            } catch (error) {
                if (error.code === "ENOENT") {
                    // Ordner der Datei fehlt noch
                    await fs.mkdir(lock.slice(0, Math.max(lock.lastIndexOf("/"), lock.lastIndexOf("\\"))), { recursive: true });
                    continue;
                }
                if (error.code !== "EEXIST") throw error;
                const stats = await fs.stat(lock).catch(() => null);
                if (stats && Date.now() - stats.mtimeMs > FileLock.STALE_MS) {
                    await fs.rm(lock, { recursive: true, force: true });
                    continue;
                }
                if (Date.now() - start > FileLock.WAIT_MS) throw new Error(`Datei ist gesperrt: ${file}`);
                await new Promise(resolve => setTimeout(resolve, 15 + Math.random() * 35));
            }
        }
        try {
            return await work();
        } finally {
            await fs.rm(lock, { recursive: true, force: true }).catch(() => {});
        }
    }

    /**
     * Inhalt neu lesen, wenn die Datei sich geändert hat (z.B. durch einen anderen Prozess).
     * @returns {Promise<string|null>} Stempel "inode:mtime:size" oder null, wenn die Datei fehlt.
     */
    static async stamp(file) {
        // Inode wechselt bei jedem sicheren Schreiben (neue Datei + umbenennen)
        const stats = await fs.stat(file, { bigint: true }).catch(() => null);
        return stats ? `${stats.ino}:${stats.mtimeNs}:${stats.size}` : null;
    }
}
