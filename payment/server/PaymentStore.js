// payment/server/PaymentStore.js
import fs from "node:fs/promises";
import path from "node:path";
import { FileLock } from "./FileLock.js";

/**
 * Zahlungen als JSON-Datei (<dataDir>/payments.json): { <Zahlungs-Id>: Zahlung }.
 * Eigener kleiner Speicher, damit der Baustein ohne das übrige Programm auskommt. Änderungen laufen unter einer
 * Sperre über Prozessgrenzen (FileLock) und werden sicher geschrieben (Hilfsdatei, dann umbenennen); hat ein
 * anderer Prozess die Datei geändert, wird sie neu gelesen.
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
        this.stamp = null;
    }

    async read() {
        const stamp = await FileLock.stamp(this.file);
        if (this.data && stamp === this.stamp) return this.data;
        try {
            this.data = JSON.parse(await fs.readFile(this.file, "utf-8"));
            this.stamp = stamp;
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
            this.data = {};
            this.stamp = null;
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
        return FileLock.with(this.file, async () => {
            const data = await this.read();
            const result = await change(data);
            await fs.mkdir(path.dirname(this.file), { recursive: true });
            const temp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
            await fs.writeFile(temp, JSON.stringify(data, null, 1), { mode: 0o600 });
            await fs.rename(temp, this.file);
            this.stamp = await FileLock.stamp(this.file);
            return result;
        });
    }
}
