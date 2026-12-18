// server/admin/SampleStore.js
import fs from "node:fs/promises";
import path from "node:path";
import { JobBoardConstants } from "../../shared/JobBoardConstants.js";
import { ZipWriter } from "./ZipWriter.js";

/**
 * Beispielseiten der Jobbörsen, die beim Import des Admins automatisch gesammelt werden (Adminbereich →
 * Verbesserungen). Nur Seiten, die der Admin selbst übernommen hat - die App schickt sie nur, wenn sie im
 * Adminbereich angemeldet ist und das Sammeln eingeschaltet ist (Standard: an).
 *
 * Ablage: data/jobboard-samples/<portal>/<zeit>-<kurzname>.html und daneben .json (Adresse, Zeitpunkt, was die App
 * erkannt hat: Titel, Firma, Ort, Zeilen). Je Portal höchstens MAX_PER_BOARD Seiten (die ältesten fallen weg),
 * dieselbe Adresse ersetzt die vorige. Download als ZIP mit Pfaden jobboards/<portal>/... - entpackt in testdata/
 * prüft npm run test:jobboard sie automatisch.
 */
export class SampleStore {
    static MAX_PER_BOARD = 30;
    static MAX_HTML = 3 * 1024 * 1024;
    static MAX_LINES = 600;
    static MAX_LINE = 2000;
    static NAME = /^[a-z0-9][a-z0-9-]{0,80}$/;

    /**
     * @param {{dataDir: string, now?: Function, uploader?: import("./TestdataUploader.js").TestdataUploader}} options
     *        uploader: überträgt neue Seiten ins private Testdaten-Repository (wenn eingerichtet und eingeschaltet).
     */
    constructor({ dataDir, now = Date.now, uploader = null }) {
        this.dir = path.join(path.resolve(dataDir), "jobboard-samples");
        this.settingsFile = path.join(this.dir, "settings.json");
        this.now = now;
        this.uploader = uploader;
        this.uploading = Promise.resolve();
    }

    async settings() {
        try {
            return JSON.parse(await fs.readFile(this.settingsFile, "utf8"));
        } catch {
            return {};
        }
    }

    async enabled() {
        return (await this.settings()).enabled !== false;
    }

    /** Übertragung ins Testdaten-Repository: eingerichtet (Schlüssel da) und nicht abgeschaltet. */
    async uploadActive() {
        return Boolean(this.uploader?.configured) && (await this.settings()).uploadEnabled !== false;
    }

    async writeSettings(change) {
        await fs.mkdir(this.dir, { recursive: true });
        const next = { ...(await this.settings()), ...change };
        await fs.writeFile(this.settingsFile, JSON.stringify(next), "utf8");
        return next;
    }

    async setEnabled(enabled) {
        await this.writeSettings({ enabled: Boolean(enabled) });
        return Boolean(enabled);
    }

    async setUploadEnabled(enabled) {
        await this.writeSettings({ uploadEnabled: Boolean(enabled) });
        return Boolean(enabled);
    }

    /** Stand für den Adminbereich. */
    async state() {
        const settings = await this.settings();
        return {
            enabled: settings.enabled !== false,
            upload: { ...(this.uploader?.info() ?? { configured: false }), enabled: settings.uploadEnabled !== false }
        };
    }

    /** Eine Seite übertragen und das Ergebnis in ihrer .json vermerken. */
    async uploadOne(board, name) {
        const metaFile = path.join(this.boardDir(board), `${name}.json`);
        const meta = JSON.parse(await fs.readFile(metaFile, "utf8"));
        const { upload: _old, ...plain } = meta;
        try {
            const html = await fs.readFile(path.join(this.boardDir(board), `${name}.html`));
            const target = await this.uploader.upload(board, name, html, plain);
            meta.upload = { at: new Date(this.now()).toISOString(), path: target };
        } catch (error) {
            meta.upload = { error: String(error.message ?? error).slice(0, 200), triedAt: new Date(this.now()).toISOString() };
        }
        await fs.writeFile(metaFile, JSON.stringify(meta, null, 2), "utf8");
        return meta.upload;
    }

    /** Alle noch nicht übertragenen Seiten übertragen (nacheinander). */
    async uploadPending() {
        if (!(await this.uploadActive())) return { uploaded: 0, failed: 0, skipped: true };
        let uploaded = 0;
        let failed = 0;
        for (const [board, entries] of Object.entries(await this.list())) {
            for (const entry of entries.filter(item => !item.upload?.at)) {
                const result = await this.uploadOne(board, entry.name);
                if (result.at) uploaded++;
                else failed++;
            }
        }
        return { uploaded, failed };
    }

    static slug(url) {
        try {
            const parsed = new URL(url);
            // Suchergebnis mit geöffneter Anzeige (LinkedIn: currentJobId) - nach der Anzeige benennen
            const jobId = (parsed.searchParams.get("currentJobId") ?? parsed.searchParams.get("jk") ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 30);
            if (jobId) return `job-${jobId.toLowerCase()}`;
            // letzter Teil der Adresse, sonst Suchteil ("stellenangebote--koch-osnabrueck--77-inline")
            const last = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
            const part = (last || parsed.search).toLowerCase().replace(/\.html?$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
            return part.slice(0, 50).replace(/-+$/, "") || "seite";
        } catch {
            return "seite";
        }
    }

    boardDir(board) {
        return path.join(this.dir, board);
    }

    /** Alle Beispielseiten je Portal (neueste zuerst). */
    async list() {
        const boards = {};
        for (const board of JobBoardConstants.BOARDS) {
            let names = [];
            try {
                names = (await fs.readdir(this.boardDir(board.id))).filter(name => name.endsWith(".json"));
            } catch {
                continue;
            }
            const entries = [];
            for (const name of names) {
                try {
                    const meta = JSON.parse(await fs.readFile(path.join(this.boardDir(board.id), name), "utf8"));
                    const { text: _text, ...rest } = meta;
                    entries.push({ name: name.slice(0, -5), ...rest, textLines: Array.isArray(meta.text) ? meta.text.length : 0 });
                } catch {
                    // defekte Beschreibung überspringen
                }
            }
            if (entries.length) boards[board.id] = entries.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
        }
        return boards;
    }

    async count(board) {
        try {
            return (await fs.readdir(this.boardDir(board))).filter(name => name.endsWith(".html")).length;
        } catch {
            return 0;
        }
    }

    /**
     * @param {{url: string, board: string, html: string, recognized?: object}} input
     */
    async save(input) {
        const board = JobBoardConstants.find(input?.url ?? "");
        if (!board || board.id !== input.board) throw Object.assign(new Error("Unbekannte Jobbörse."), { status: 400 });
        const html = String(input.html ?? "");
        if (!html || html.length > SampleStore.MAX_HTML) throw Object.assign(new Error("Keine oder zu große Seite."), { status: 400 });
        const dir = this.boardDir(board.id);
        await fs.mkdir(dir, { recursive: true });
        const existing = (await this.list())[board.id] ?? [];
        // Dieselbe Anzeige noch einmal (auch über eine andere Suche, LinkedIn currentJobId): alte Fassung ersetzen
        const slug = SampleStore.slug(input.url);
        const same = item => item.url === input.url || (slug.startsWith("job-") && SampleStore.slug(item.url) === slug);
        for (const entry of existing.filter(same)) await this.remove(board.id, entry.name, { remote: true });
        const stamp = new Date(this.now()).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
        const name = `${stamp}-${slug}`;
        const recognized = input.recognized && typeof input.recognized === "object" ? input.recognized : {};
        const meta = {
            url: String(input.url).slice(0, 2000),
            savedAt: new Date(this.now()).toISOString(),
            recognized: {
                title: String(recognized.title ?? "").slice(0, 200),
                company: String(recognized.company ?? "").slice(0, 200),
                city: String(recognized.city ?? "").slice(0, 100),
                lines: Number(recognized.lines) || 0
            },
            // Zeilen, wie die App sie gelesen hat (ohne Profil-Hinweise) - damit lässt sich die Erkennung auch
            // ohne die Seite nachstellen
            text: (Array.isArray(input.text) ? input.text : [])
                .map(line => String(line ?? "").slice(0, SampleStore.MAX_LINE))
                .filter(line => line.trim())
                .slice(0, SampleStore.MAX_LINES)
        };
        await fs.writeFile(path.join(dir, `${name}.html`), html, "utf8");
        await fs.writeFile(path.join(dir, `${name}.json`), JSON.stringify(meta, null, 2), "utf8");
        const all = (await this.list())[board.id] ?? [];
        for (const entry of all.slice(SampleStore.MAX_PER_BOARD)) await this.remove(board.id, entry.name);
        // Im Hintergrund ins Testdaten-Repository (nacheinander, Fehler stehen in der .json)
        if (await this.uploadActive()) {
            this.uploading = this.uploading.then(() => this.uploadOne(board.id, name)).catch(() => {});
        }
        return { board: board.id, name };
    }

    valid(board, name) {
        return JobBoardConstants.BOARDS.some(item => item.id === board) && SampleStore.NAME.test(String(name ?? ""));
    }

    /**
     * @param {{remote?: boolean}} [options] remote: auch im Testdaten-Repository löschen (wenn dorthin übertragen).
     */
    async remove(board, name, { remote = false } = {}) {
        if (!this.valid(board, name)) throw Object.assign(new Error("Ungültige Datei."), { status: 400 });
        if (remote && this.uploader?.configured) {
            const metaFile = path.join(this.boardDir(board), `${name}.json`);
            const target = await fs.readFile(metaFile, "utf8").then(text => JSON.parse(text).upload?.path).catch(() => null);
            if (target) this.uploading = this.uploading.then(() => this.uploader.remove(target)).catch(() => {});
        }
        await fs.rm(path.join(this.boardDir(board), `${name}.html`), { force: true });
        await fs.rm(path.join(this.boardDir(board), `${name}.json`), { force: true });
    }

    async file(board, name) {
        if (!this.valid(board, name)) throw Object.assign(new Error("Ungültige Datei."), { status: 400 });
        return fs.readFile(path.join(this.boardDir(board), `${name}.html`));
    }

    /** Alle Seiten als ZIP: jobboards/<portal>/<name>.html (+ .json mit dem, was die App erkannt hat). */
    async zip() {
        const files = [];
        for (const [board, entries] of Object.entries(await this.list())) {
            for (const entry of entries) {
                files.push({ name: `jobboards/${board}/${entry.name}.html`, content: await fs.readFile(path.join(this.boardDir(board), `${entry.name}.html`)) });
                files.push({ name: `jobboards/${board}/${entry.name}.json`, content: await fs.readFile(path.join(this.boardDir(board), `${entry.name}.json`)) });
            }
        }
        return ZipWriter.build(files);
    }
}
