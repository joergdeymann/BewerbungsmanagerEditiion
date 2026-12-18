// server/JobBoardHandler.js
import { AccessControl } from "./AccessControl.js";
import { RateLimiter } from "./RateLimiter.js";
import fs from "node:fs/promises";
import path from "node:path";
import { Logger } from "./Logger.js";
import { JobBoardConstants } from "../shared/JobBoardConstants.js";

/**
 * Stellenanzeigen der Arbeitsagentur über die öffentliche Schnittstelle ihrer Jobsuche (dieselbe, die die
 * Webseite der Jobbörse selbst nutzt; öffentlicher Schlüssel "jobboerse-jobsuche").
 * Route GET /api/jobboard/arbeitsagentur?refnr=<Referenznummer>:
 * - nur von der eigenen Seite, begrenzte Anzahl je Nutzer, nur diese eine feste Adresse (kein freier Abruf),
 * - eine einzelne Anzeige auf Wunsch des Benutzers (kein Massenabruf), Zeit- und Größengrenze,
 * - Antwort auf die Felder reduziert, die der Import braucht.
 */
export class JobBoardHandler {
    static BASE = "https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobdetails/";
    static API_KEY = "jobboerse-jobsuche";
    static TIMEOUT_MS = 15000;
    static MAX_BYTES = 2 * 1024 * 1024;

    // Felder, die der Import braucht - fehlen sie in einer echten Antwort, zeigt der Adminbereich das (Verbesserungen)
    static NEEDED = ["title", "company", "places", "description"];

    /**
     * @param {{fetch?: Function, rateLimiter?: RateLimiter, dataDir?: string, now?: Function}} [options]
     */
    constructor(options = {}) {
        this.fetch = options.fetch ?? globalThis.fetch;
        this.rateLimiter = options.rateLimiter ?? new RateLimiter();
        this.now = options.now ?? Date.now;
        // Stand der Schnittstelle (nur Zeitpunkte, Feldnamen und Fehlertext - keine Inhalte der Anzeigen)
        this.statusFile = options.dataDir ? path.join(path.resolve(options.dataDir), "jobboard-status.json") : null;
    }

    async status() {
        if (!this.statusFile) return this.memory ?? {};
        try {
            return JSON.parse(await fs.readFile(this.statusFile, "utf8"));
        } catch {
            return {};
        }
    }

    async note(change) {
        const current = await this.status();
        const next = { ...current, ...change, calls: (current.calls ?? 0) + 1 };
        this.memory = next;
        if (!this.statusFile) return;
        try {
            await fs.mkdir(path.dirname(this.statusFile), { recursive: true });
            await fs.writeFile(this.statusFile, JSON.stringify(next, null, 2), "utf8");
        } catch (error) {
            Logger.logError("JobBoardHandler.note", error);
        }
    }

    send(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(body));
    }

    async handle(req, res, url) {
        if (!AccessControl.isSameOrigin(req)) return this.send(res, 403, { error: "Anfrage nicht erlaubt." });
        if (!this.rateLimiter.allow(AccessControl.clientIp(req))) return this.send(res, 429, { error: "Zu viele Abrufe in kurzer Zeit. Bitte kurz warten." });
        const refnr = String(url.searchParams.get("refnr") ?? "");
        if (!JobBoardConstants.ARBEITSAGENTUR_REF_VALID.test(refnr)) return this.send(res, 400, { error: "Ungültige Referenznummer." });
        try {
            const data = await this.load(refnr);
            if (!data) {
                await this.note({ lastNotFoundAt: new Date(this.now()).toISOString() });
                return this.send(res, 404, { error: "Die Anzeige wurde bei der Arbeitsagentur nicht gefunden (vielleicht schon beendet)." });
            }
            const job = JobBoardHandler.reduce(data, refnr);
            const missing = JobBoardHandler.NEEDED.filter(key => (Array.isArray(job[key]) ? !job[key].length : !job[key]));
            await this.note({ lastSuccessAt: new Date(this.now()).toISOString(), fields: Object.keys(data ?? {}).sort().slice(0, 80), missing });
            return this.send(res, 200, { job });
        } catch (error) {
            await this.note({ lastErrorAt: new Date(this.now()).toISOString(), lastError: String(error.message ?? error).slice(0, 200) });
            Logger.logError("JobBoardHandler", error);
            return this.send(res, 502, { error: "Die Arbeitsagentur hat nicht geantwortet. Alternativ die Anzeige öffnen und das Lesezeichen \"Stelle importieren\" verwenden." });
        }
    }

    /** Rohdaten der Anzeige (oder null, wenn es sie nicht gibt). */
    async load(refnr) {
        const encoded = Buffer.from(refnr, "utf8").toString("base64");
        const response = await this.fetch(JobBoardHandler.BASE + encodeURIComponent(encoded), {
            headers: { "X-API-Key": JobBoardHandler.API_KEY, Accept: "application/json" },
            redirect: "error",
            signal: AbortSignal.timeout(JobBoardHandler.TIMEOUT_MS)
        });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`Arbeitsagentur antwortet mit ${response.status}`);
        const text = await response.text();
        if (Buffer.byteLength(text) > JobBoardHandler.MAX_BYTES) throw new Error("Antwort zu groß");
        return JSON.parse(text);
    }

    static text(value) {
        if (value === null || value === undefined) return "";
        if (typeof value === "object") return String(value.name ?? value.bezeichnung ?? value.text ?? "").trim();
        return String(value).trim();
    }

    /**
     * Nur die Felder, die der Import braucht. Die Feldnamen der Schnittstelle sind nicht offiziell beschrieben -
     * deshalb mehrere bekannte Schreibweisen.
     */
    static reduce(data, refnr) {
        const pick = (...keys) => keys.map(key => data?.[key]).find(value => value !== undefined && value !== null && value !== "");
        const places = [pick("stellenlokationen", "arbeitsorte", "arbeitsortListe") ?? [], pick("arbeitsort", "stellenlokation")]
            .flat().filter(Boolean)
            .map(place => place.adresse ?? place)
            .map(place => ({
                street: JobBoardHandler.text(place.strasse ?? place.strasseHausnummer),
                zip: JobBoardHandler.text(place.plz ?? place.postleitzahl),
                city: JobBoardHandler.text(place.ort ?? place.ortsname),
                region: JobBoardHandler.text(place.region ?? place.bundesland),
                country: JobBoardHandler.text(place.land)
            }))
            .filter(place => place.city || place.zip)
            .slice(0, 10);
        const times = [pick("arbeitszeitmodelle", "arbeitszeiten") ?? []].flat().map(JobBoardHandler.text);
        for (const [key, label] of [["arbeitszeitVollzeit", "VOLLZEIT"], ["arbeitszeitTeilzeitVormittag", "TEILZEIT"], ["arbeitszeitTeilzeitNachmittag", "TEILZEIT"], ["arbeitszeitTeilzeitAbend", "TEILZEIT"], ["arbeitszeitTeilzeitFlexibel", "TEILZEIT"], ["arbeitszeitHeimarbeitTelearbeit", "HEIM_TELEARBEIT"], ["arbeitszeitSchichtNachtarbeitWochenende", "SCHICHT_NACHTARBEIT_WOCHENENDE"]]) {
            if (data?.[key] === true) times.push(label);
        }
        return {
            refnr,
            title: JobBoardHandler.text(pick("stellenangebotsTitel", "titel", "stellenbezeichnung", "beruf")),
            occupation: JobBoardHandler.text(pick("hauptberuf", "beruf")),
            company: JobBoardHandler.text(pick("firma", "arbeitgeber", "arbeitgeberName", "unternehmen")),
            places,
            workTimes: [...new Set(times.filter(Boolean))],
            contract: JobBoardHandler.text(pick("vertragsdauer", "befristung")),
            entryDate: JobBoardHandler.text(pick("eintrittsdatum")),
            salary: JobBoardHandler.text(pick("verguetungsangabe", "verguetung", "gehalt")),
            description: String(pick("stellenangebotsBeschreibung", "stellenbeschreibung", "beschreibung") ?? "").slice(0, 60000),
            website: JobBoardHandler.text(pick("arbeitgeberHomepage", "homepage", "allianzpartnerUrl")),
            externalUrl: JobBoardHandler.text(pick("externeUrl", "externalUrl"))
        };
    }
}
