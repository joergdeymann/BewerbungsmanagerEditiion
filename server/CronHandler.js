// server/CronHandler.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { FileLock } from "../payment/server/FileLock.js";

/**
 * Regelmäßige Aufgaben (Aufräumen, Zahlungserinnerungen, Löschen) - einmal für alle Prozesse.
 *
 * Auf dem eigenen Server läuft das alle 6 Stunden im Programm. Beim Webhosting (Plesk/Passenger) kann der
 * Prozess ruhen, wenn niemand die Seite nutzt; dann ruft Plesk ("Geplante Aufgaben" -> "URL abrufen") die
 * Adresse /api/cron?key=<Schlüssel> auf. Der Schlüssel liegt in data/cron-key.txt (wird erzeugt) und steht im
 * Adminbereich.
 *
 * Mehrere Prozesse/Aufrufe: Es läuft immer nur einer (Sperre), und höchstens einmal je minIntervalMs
 * (Zeitpunkt in data/cron.json).
 */
export class CronHandler {
    static PATH = "/api/cron";

    /**
     * @param {{dataDir: string, task: Function, minIntervalMs?: number, now?: Function, log?: Function}} options
     */
    constructor({ dataDir, task, minIntervalMs = 50 * 60 * 1000, now = Date.now, log = console.log }) {
        this.dataDir = path.resolve(dataDir);
        this.keyFile = path.join(this.dataDir, "cron-key.txt");
        this.stateFile = path.join(this.dataDir, "cron.json");
        this.task = task;
        this.minIntervalMs = minIntervalMs;
        this.now = now;
        this.log = log;
    }

    async key() {
        try {
            const key = (await fs.readFile(this.keyFile, "utf-8")).trim();
            if (key.length >= 20) return key;
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
        const key = crypto.randomBytes(24).toString("base64url");
        await fs.mkdir(this.dataDir, { recursive: true });
        try {
            await fs.writeFile(this.keyFile, `${key}\n`, { mode: 0o600, flag: "wx" });
            return key;
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            return (await fs.readFile(this.keyFile, "utf-8")).trim();
        }
    }

    async state() {
        try {
            return JSON.parse(await fs.readFile(this.stateFile, "utf-8"));
        } catch {
            return {};
        }
    }

    /**
     * Aufgabe ausführen, wenn sie länger als minIntervalMs nicht lief.
     * @returns {Promise<{ran: boolean, lastRun: string|null, result?: *}>}
     */
    async run(source = "intern", force = false) {
        return FileLock.with(this.stateFile, async () => {
            const state = await this.state();
            const last = state.lastRun ? Date.parse(state.lastRun) : 0;
            if (!force && this.now() - last < this.minIntervalMs) return { ran: false, lastRun: state.lastRun ?? null };
            const started = new Date(this.now()).toISOString();
            let result = null;
            let error = null;
            try {
                result = await this.task();
            } catch (failure) {
                error = failure.message;
                this.log(`[Cron] Fehler: ${failure.message}`);
            }
            const next = { lastRun: started, source, error, result };
            const temp = `${this.stateFile}.${process.pid}.tmp`;
            await fs.writeFile(temp, JSON.stringify(next), { mode: 0o600 });
            await fs.rename(temp, this.stateFile);
            return { ran: true, lastRun: started, result, error };
        });
    }

    /** GET /api/cron?key=... */
    async handle(req, res, url) {
        if (url.pathname !== CronHandler.PATH) return false;
        const given = String(url.searchParams.get("key") ?? "");
        const key = await this.key();
        const ok = given.length === key.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key));
        res.setHeader("Cache-Control", "no-store");
        if (!ok) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("404 - Seite oder Datei nicht gefunden");
            return true;
        }
        const result = await this.run("aufruf");
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, ran: result.ran, lastRun: result.lastRun }));
        return true;
    }
}
