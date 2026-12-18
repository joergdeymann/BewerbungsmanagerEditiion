// server/admin/TestdataUploader.js
/**
 * Überträgt gesammelte Beispielseiten (SampleStore) in ein eigenes, privates GitHub-Repository nur für Testdaten
 * (Standard: joergdeymann/BewerbungsmanagerTestdata), damit sie für die Verbesserung der Erkennung lesbar sind.
 *
 * Sicherheit:
 * - Schlüssel nur aus der Umgebung (TESTDATA_GITHUB_TOKEN): ein "fine-grained token" nur für das Testdaten-
 *   Repository mit "Contents: Read and write" - nie für das App-Repository. Er wird nie ausgegeben oder protokolliert.
 * - Nur die feste Adresse api.github.com (GitHub-Schnittstelle "Contents", kein git auf dem Server).
 * - Übertragen werden nur die bereinigte Anzeige (.html, siehe SampleCollector) und was die App erkannt hat (.json).
 * Ohne Schlüssel passiert nichts.
 */
export class TestdataUploader {
    static API = "https://api.github.com";
    static DEFAULT_REPO = "joergdeymann/BewerbungsmanagerTestdata";
    static TIMEOUT_MS = 20000;
    static REPO_REGEX = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
    static PATH_PART = /^[a-z0-9][a-z0-9-]{0,80}$/;

    /**
     * @param {{env?: object, fetch?: Function}} [options]
     */
    constructor({ env = process.env, fetch = globalThis.fetch } = {}) {
        this.token = String(env.TESTDATA_GITHUB_TOKEN ?? "").trim();
        const repo = String(env.TESTDATA_GITHUB_REPO ?? TestdataUploader.DEFAULT_REPO).trim();
        this.repo = TestdataUploader.REPO_REGEX.test(repo) ? repo : TestdataUploader.DEFAULT_REPO;
        this.branch = String(env.TESTDATA_GITHUB_BRANCH ?? "main").trim() || "main";
        this.fetch = fetch;
    }

    get configured() {
        return Boolean(this.token);
    }

    /** Für den Adminbereich (ohne Schlüssel). */
    info() {
        return { configured: this.configured, repo: this.repo, branch: this.branch };
    }

    /**
     * Legt eine Datei an oder ersetzt sie.
     * @param {string} filePath Pfad im Repository (jobboards/<portal>/<name>.html).
     * @param {Buffer|string} content Inhalt.
     * @param {string} message Commit-Nachricht.
     */
    headers() {
        return {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Bewerbungsmanager"
        };
    }

    contentsUrl(filePath) {
        return `${TestdataUploader.API}/repos/${this.repo}/contents/${filePath.split("/").map(encodeURIComponent).join("/")}`;
    }

    /** Kennung (sha) einer vorhandenen Datei, sonst null. */
    async sha(url) {
        const existing = await this.fetch(`${url}?ref=${encodeURIComponent(this.branch)}`, { headers: this.headers(), signal: AbortSignal.timeout(TestdataUploader.TIMEOUT_MS) });
        if (existing.ok) return (await existing.json()).sha ?? null;
        if (existing.status === 404) return null;
        throw new Error(TestdataUploader.explain(existing.status));
    }

    async put(filePath, content, message) {
        const url = this.contentsUrl(filePath);
        const headers = this.headers();
        // Vorhandene Datei: ihre Kennung (sha) wird zum Ersetzen gebraucht
        const sha = await this.sha(url);
        const body = {
            message,
            content: Buffer.from(content).toString("base64"),
            branch: this.branch,
            ...(sha ? { sha } : {})
        };
        const response = await this.fetch(url, {
            method: "PUT",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(TestdataUploader.TIMEOUT_MS)
        });
        if (!response.ok) throw new Error(TestdataUploader.explain(response.status));
    }

    /**
     * Verbindung prüfen, ohne etwas zu schreiben: Repository lesbar, Schreibrecht, Branch vorhanden.
     * @returns {Promise<{ok: boolean, message: string}>}
     */
    async check() {
        if (!this.configured) {
            return { ok: false, message: "Nicht eingerichtet: in Plesk bei Node.js die Umgebungsvariable TESTDATA_GITHUB_TOKEN setzen und die App neu starten." };
        }
        const headers = {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Bewerbungsmanager"
        };
        const get = url => this.fetch(url, { headers, signal: AbortSignal.timeout(TestdataUploader.TIMEOUT_MS) }).catch(() => null);
        const repo = await get(`${TestdataUploader.API}/repos/${this.repo}`);
        if (!repo) return { ok: false, message: "GitHub ist vom Server aus nicht erreichbar." };
        if (!repo.ok) return { ok: false, message: `${this.repo}: ${TestdataUploader.explain(repo.status === 403 ? 401 : repo.status)}` };
        const data = await repo.json().catch(() => ({}));
        const lines = [`✓ Repository ${this.repo} gefunden${data.private === false ? " - Achtung: es ist öffentlich, die Testdaten sollen privat bleiben" : " (privat)"}`];
        let ok = data.private !== false;
        if (data.permissions && !data.permissions.push) {
            lines.push("✗ Der Schlüssel darf nicht schreiben: bei GitHub unter Permissions \"Contents\" auf \"Read and write\" stellen.");
            ok = false;
        } else {
            lines.push("✓ Schreibrecht vorhanden");
        }
        const branch = await get(`${TestdataUploader.API}/repos/${this.repo}/branches/${encodeURIComponent(this.branch)}`);
        if (branch?.ok) lines.push(`✓ Branch ${this.branch} vorhanden`);
        else {
            lines.push(`✗ Branch ${this.branch} nicht gefunden - TESTDATA_GITHUB_BRANCH prüfen (oder im Repository einen ersten Commit anlegen).`);
            ok = false;
        }
        return { ok, message: lines.join("\n") };
    }

    static explain(status) {
        if (status === 401) return "GitHub lehnt den Schlüssel ab (abgelaufen oder falsch).";
        if (status === 403) return "Der Schlüssel darf nicht schreiben (Berechtigung \"Contents: Read and write\" für das Testdaten-Repository fehlt).";
        if (status === 404) return "Repository oder Branch nicht gefunden (oder der Schlüssel gilt nicht dafür).";
        if (status === 409 || status === 422) return "GitHub hat die Datei nicht angenommen (Konflikt) - bitte erneut übertragen.";
        return `GitHub antwortet mit ${status}.`;
    }

    /**
     * Eine Beispielseite im Repository löschen (.html und .json); fehlt sie dort schon, ist das in Ordnung.
     * @param {string} base Pfad ohne Endung (jobboards/<portal>/<name>), wie ihn upload() zurückgibt.
     */
    async remove(base) {
        if (!this.configured) return;
        const [folder, board, name, ...rest] = String(base ?? "").split("/");
        if (folder !== "jobboards" || rest.length || !TestdataUploader.PATH_PART.test(board ?? "") || !TestdataUploader.PATH_PART.test(name ?? "")) {
            throw new Error("Ungültiger Dateiname.");
        }
        for (const ending of [".html", ".json"]) {
            const url = this.contentsUrl(`${base}${ending}`);
            const sha = await this.sha(url);
            if (!sha) continue;
            const response = await this.fetch(url, {
                method: "DELETE",
                headers: { ...this.headers(), "Content-Type": "application/json" },
                body: JSON.stringify({ message: `Beispielseite gelöscht: ${board}/${name}`, sha, branch: this.branch }),
                signal: AbortSignal.timeout(TestdataUploader.TIMEOUT_MS)
            });
            if (!response.ok && response.status !== 404) throw new Error(TestdataUploader.explain(response.status));
        }
    }

    /**
     * Eine Beispielseite übertragen: .html und .json.
     * @returns {Promise<string>} Pfad im Repository.
     */
    /**
     * Eine JSON-Datei unter ki/<portal>/<name>.json (KI-Ergänzungen, server/ai/AiFillSamples.js).
     * @param {string} filePath ki/<portal>/<name>.json
     */
    async putJson(filePath, data, message) {
        if (!this.configured) return;
        const [folder, board, file, ...rest] = String(filePath ?? "").split("/");
        if (folder !== "ki" || rest.length || !TestdataUploader.PATH_PART.test(board ?? "") || !/^[0-9a-z-]{1,80}\.json$/.test(file ?? "")) {
            throw new Error("Ungültiger Dateiname.");
        }
        await this.put(filePath, `${JSON.stringify(data, null, 2)}\n`, message);
    }

    async upload(board, name, html, meta) {
        if (!this.configured) throw new Error("Nicht eingerichtet (TESTDATA_GITHUB_TOKEN fehlt).");
        if (!TestdataUploader.PATH_PART.test(board) || !TestdataUploader.PATH_PART.test(name)) throw new Error("Ungültiger Dateiname.");
        const base = `jobboards/${board}/${name}`;
        await this.put(`${base}.html`, html, `Beispielseite ${board}: ${name}`);
        await this.put(`${base}.json`, JSON.stringify(meta, null, 2), `Erkanntes ${board}: ${name}`);
        return base;
    }
}
