// server/ai/AiFillSamples.js
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Beispiele aus "Fehlende Felder mit KI ergänzen" (data/ai-fill-samples/<stamp>-<id>.json), ohne Bezug zu einem Konto:
 * { at, url, board, text (Anzeigentext, wie er an die KI ging), missing (fehlende Felder), values (Antwort der KI) }.
 * Für die Verbesserung der automatischen Erkennung (Adminbereich → Verbesserungen, Testdaten-Repository ki/...).
 * Höchstens MAX_FILES, ältere als KEEP_DAYS werden beim Speichern gelöscht.
 */
export class AiFillSamples {
    static MAX_FILES = 500;
    static KEEP_DAYS = 90;
    static MAX_TEXT = 40000;

    /** @param {{dataDir: string, uploader?: object, now?: Function}} options */
    constructor({ dataDir, uploader = null, now = Date.now }) {
        this.dir = path.join(dataDir, "ai-fill-samples");
        this.uploader = uploader;
        this.now = now;
        this.uploading = Promise.resolve();
    }

    static board(value) {
        const text = String(value ?? "").toLowerCase();
        return /^[a-z0-9][a-z0-9-]{0,40}$/.test(text) ? text : "sonstige";
    }

    static cleanUrl(value) {
        try {
            const url = new URL(String(value ?? ""));
            if (!/^https?:$/.test(url.protocol)) return "";
            // Nur Adresse der Anzeige, keine Such- oder Sitzungsparameter außer der Kennung der Anzeige
            const keep = ["currentJobId", "jk", "id", "jobId"];
            const params = new URLSearchParams();
            keep.forEach(key => { if (url.searchParams.has(key)) params.set(key, url.searchParams.get(key)); });
            return `${url.origin}${url.pathname}${params.size ? `?${params}` : ""}`.slice(0, 500);
        } catch {
            return "";
        }
    }

    async save({ url, board, text, missing, values }) {
        await fs.mkdir(this.dir, { recursive: true });
        const at = new Date(this.now()).toISOString();
        const name = `${at.replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}-${crypto.randomBytes(4).toString("hex")}`;
        const sample = {
            at,
            url: AiFillSamples.cleanUrl(url),
            board: AiFillSamples.board(board),
            text: String(text ?? "").slice(0, AiFillSamples.MAX_TEXT),
            missing: (missing ?? []).map(String).slice(0, 40),
            values: values && typeof values === "object" ? values : {}
        };
        await fs.writeFile(path.join(this.dir, `${name}.json`), JSON.stringify(sample, null, 2), "utf8");
        await this.cleanup();
        if (this.uploader?.configured) {
            this.uploading = this.uploading
                .then(() => this.uploader.putJson(`ki/${sample.board}/${name}.json`, sample, `KI-Ergänzung: ${sample.board}/${name}`))
                .catch(() => {});
        }
        return name;
    }

    /** Älter als KEEP_DAYS oder über MAX_FILES: löschen. */
    async cleanup() {
        const files = (await fs.readdir(this.dir).catch(() => [])).filter(file => file.endsWith(".json")).sort();
        const limit = this.now() - AiFillSamples.KEEP_DAYS * 24 * 60 * 60 * 1000;
        const remove = [];
        for (const file of files) {
            const stamp = /^(\d{4})(\d{2})(\d{2})-/.exec(file);
            if (stamp && Date.parse(`${stamp[1]}-${stamp[2]}-${stamp[3]}T00:00:00Z`) < limit) remove.push(file);
        }
        const rest = files.filter(file => !remove.includes(file));
        if (rest.length > AiFillSamples.MAX_FILES) remove.push(...rest.slice(0, rest.length - AiFillSamples.MAX_FILES));
        await Promise.all(remove.map(file => fs.rm(path.join(this.dir, file), { force: true })));
    }

    /** Für den Adminbereich: Anzahl und die letzten Einträge (ohne Text). */
    async list(max = 30) {
        const files = (await fs.readdir(this.dir).catch(() => [])).filter(file => file.endsWith(".json")).sort().reverse();
        const entries = [];
        for (const file of files.slice(0, max)) {
            try {
                const sample = JSON.parse(await fs.readFile(path.join(this.dir, file), "utf8"));
                entries.push({ name: file.slice(0, -5), at: sample.at, url: sample.url, board: sample.board, missing: sample.missing, found: Object.keys(sample.values ?? {}) });
            } catch {
                // defekte Datei überspringen
            }
        }
        return { count: files.length, entries };
    }

    /** Eine Datei (Adminbereich: ansehen/herunterladen). */
    async read(name) {
        if (!/^\d{8}-\d{6}-[0-9a-f]{8}$/.test(String(name))) return null;
        return JSON.parse(await fs.readFile(path.join(this.dir, `${name}.json`), "utf8"));
    }
}
