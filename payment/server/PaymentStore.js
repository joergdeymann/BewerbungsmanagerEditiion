// payment/server/PaymentStore.js
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Zahlungen als JSON-Datei (<dataDir>/payments.json): { <Zahlungs-Id>: Zahlung }.
 * Eigener kleiner Speicher, damit der Baustein ohne das übrige Programm auskommt. Änderungen laufen
 * nacheinander und werden sicher geschrieben (Hilfsdatei, dann umbenennen). Für einen Node-Prozess gedacht.
 */
export class PaymentStore {
    static instances = new Map();

    /**
     * Ein Speicher je Datei - auch wenn der Baustein neu aufgebaut wird (geänderte Einstellungen), damit keine
     * zwei Zwischenspeicher dieselbe Datei schreiben.
     */
    static forDir(dataDir, fileName = "payments.json") {
        const key = path.join(path.resolve(dataDir), fileName);
        if (!PaymentStore.instances.has(key)) PaymentStore.instances.set(key, new PaymentStore(dataDir, fileName));
        return PaymentStore.instances.get(key);
    }

    /**
     * @param {string} dataDir Ordner.
     * @param {string} [fileName] payments.json (Zahlungen) oder withdrawals.json (Widerrufe).
     */
    constructor(dataDir, fileName = "payments.json") {
        this.file = path.join(path.resolve(dataDir), fileName);
        this.data = null;
        this.queue = Promise.resolve();
    }

    async read() {
        if (this.data) return this.data;
        try {
            this.data = JSON.parse(await fs.readFile(this.file, "utf-8"));
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
            this.data = {};
        }
        return this.data;
    }

    async get(id) {
        const data = await this.read();
        return data[id] ?? null;
    }

    async list(filter = () => true) {
        const data = await this.read();
        return Object.values(data).filter(filter).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    /**
     * @param {Function} change Bekommt alle Zahlungen (veränderbar).
     * @returns {Promise<*>} Ergebnis von change.
     */
    update(change) {
        const run = this.queue.then(async () => {
            const data = await this.read();
            const result = await change(data);
            await fs.mkdir(path.dirname(this.file), { recursive: true });
            const temp = `${this.file}.${process.pid}.tmp`;
            await fs.writeFile(temp, JSON.stringify(data, null, 1), { mode: 0o600 });
            await fs.rename(temp, this.file);
            return result;
        });
        this.queue = run.catch(() => {});
        return run;
    }
}
