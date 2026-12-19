// js/io/PersonioFeed.js
import { JobBoardConstants } from "../../shared/JobBoardConstants.js";

/**
 * Personio-Karriereseiten (<firma>.jobs.personio.de) nennen den Firmennamen auf der Seite oft nicht (Titel nur
 * "Jobs bei", Impressum-Link "#") und verlinken die Website der Firma nicht. Personio veröffentlicht für jede
 * Karriereseite aber einen XML-Feed der Stellen (<host>/xml, für Jobbörsen und Websites gedacht): dort steht der
 * Firmenname (subcompany, z.B. "Lightpower GmbH"), Standorte und Abteilung.
 *
 * enrich(): holt den Feed (über /api/fetch-url), setzt result.facts.company (Stellendaten: zählt in der Firmen-
 * Erkennung stark, CompanyScorer) und sucht die Website der Firma: www.<name>.de / .com, nur übernommen, wenn die
 * Seite den Firmennamen nennt und ein Impressum verlinkt (dann lädt der Import dort Impressum, Kontakt, Karriere).
 */
export class PersonioFeed {
    static LEGAL_FORM = /\s*\b(gmbh\s*&\s*co\.?\s*kg|gmbh|ag|se|kg|ohg|ug|e\.?\s*v\.?|mbh|ltd|inc|co\.?\s*kg)\b\.?/gi;

    static isPersonio(url) {
        return JobBoardConstants.find(url)?.id === "personio";
    }

    static jobId(url) {
        try {
            return /\/job\/(\d{3,12})\b/.exec(new URL(url).pathname)?.[1] ?? "";
        } catch {
            return "";
        }
    }

    static feedUrl(url) {
        const target = new URL(url);
        return `${target.origin}/xml?language=de`;
    }

    static decode(value) {
        return String(value ?? "")
            .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
            .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&")
            .trim();
    }

    static tag(xml, name) {
        const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i").exec(xml);
        return match ? PersonioFeed.decode(match[1]) : "";
    }

    /**
     * Stelle aus dem Feed (ohne DOM, auch in Node nutzbar).
     * @returns {{company: string, offices: string[], department: string, schedule: string, employmentType: string, seniority: string, keywords: string[], title: string}|null}
     */
    static parse(xml, jobId) {
        const positions = String(xml ?? "").match(/<position>[\s\S]*?<\/position>/gi) ?? [];
        const position = positions.find(item => PersonioFeed.tag(item, "id") === String(jobId)) ?? (jobId ? null : positions[0]);
        if (!position) return null;
        const offices = [PersonioFeed.tag(position, "office"), ...[...(/<additionalOffices>([\s\S]*?)<\/additionalOffices>/i.exec(position)?.[1] ?? "").matchAll(/<office>([\s\S]*?)<\/office>/gi)].map(match => PersonioFeed.decode(match[1]))];
        return {
            company: PersonioFeed.tag(position, "subcompany"),
            offices: [...new Set(offices.filter(Boolean))],
            department: PersonioFeed.tag(position, "department"),
            schedule: PersonioFeed.tag(position, "schedule"),
            employmentType: PersonioFeed.tag(position, "employmentType"),
            seniority: PersonioFeed.tag(position, "seniority"),
            keywords: PersonioFeed.tag(position, "keywords").split(",").map(word => word.trim()).filter(Boolean),
            title: PersonioFeed.tag(position, "name")
        };
    }

    /**
     * Standort aus dem Feed als eigene Zeile hinter den Titel ("Standort: Paderborn"), damit der Arbeitsort erkannt
     * wird - die Seite zeigt ihn nur als "Remote, Paderborn". Vorhandene Angaben bleiben.
     */
    static addPlace(result, job) {
        const places = job.offices.filter(office => !/^(remote|homeoffice|home office|mobil)$/i.test(office));
        const lines = Array.isArray(result.lines) ? result.lines : String(result.text ?? "").split("\n");
        if (!places.length || lines.some(line => /^\s*(standort|arbeitsort|einsatzort)\b/i.test(line))) return;
        result.lines = [lines[0] ?? "", `Standort: ${places.join(", ")}`, ...lines.slice(1)];
        result.text = result.lines.join("\n");
    }

    /** "Lightpower GmbH" -> "lightpower" (für den Abgleich und die Adresse der Website). */
    static core(name) {
        return String(name ?? "").replace(PersonioFeed.LEGAL_FORM, " ").toLowerCase()
            .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
            .replace(/[^a-z0-9]+/g, "");
    }

    /** Mögliche Websites: aus der Subdomain der Karriereseite und aus dem Firmennamen, .de vor .com. */
    static websiteCandidates(url, company) {
        let label = "";
        try {
            label = new URL(url).hostname.split(".")[0].toLowerCase().replace(/-(gmbh|ag|se|kg|group|gruppe|jobs|karriere)$/g, "");
        } catch {
            label = "";
        }
        const names = [...new Set([label, PersonioFeed.core(company)].filter(name => /^[a-z0-9-]{2,40}$/.test(name)))];
        return names.flatMap(name => [`https://www.${name}.de/`, `https://www.${name}.com/`]);
    }

    /** Die Seite gehört zur Firma: nennt den Namen und verlinkt ein Impressum. */
    static matches(page, company, url) {
        const core = PersonioFeed.core(company) || new URL(url).hostname.split(".")[0];
        const html = String(page?.html ?? "").slice(0, 500000);
        const text = PersonioFeed.core(`${page?.text ?? ""} ${html.replace(/<[^>]+>/g, " ")}`);
        // Impressum oft nur im Fuß der Seite (gehört nicht zum erkannten Inhalt): im ganzen HTML suchen
        const imprint = (page?.links ?? []).some(link => /impressum|imprint|legal[-_ ]?notice/i.test(`${link.text ?? ""} ${link.href ?? ""}`))
            || /<a\b[^>]*href="[^"]*(impressum|imprint|legal-notice)[^"]*"/i.test(html);
        return Boolean(core) && text.includes(core) && imprint;
    }

    /**
     * @param {object} result Ergebnis des Imports (ImportJobPage).
     * @param {string} url Adresse der Anzeige.
     * @param {{getHtml: Function, fetch: Function}} importer UrlImporter (Abruf über den Server).
     * @returns {Promise<object>} result, ergänzt um facts.company, personio, companyWebsite.
     */
    static async enrich(result, url, importer) {
        if (!result || !PersonioFeed.isPersonio(url)) return result;
        let job = null;
        try {
            job = PersonioFeed.parse(await importer.getHtml(PersonioFeed.feedUrl(url)), PersonioFeed.jobId(url));
        } catch (error) {
            console.warn(`[Import] Personio-Feed nicht geladen: ${error.message}`);
        }
        if (job?.company) {
            result.facts = { ...(result.facts ?? {}), company: job.company };
            result.personio = job;
            PersonioFeed.addPlace(result, job);
            console.info(`[Import] Personio-Feed: Firma "${job.company}", Standorte ${job.offices.join(", ") || "-"}`);
        }
        for (const candidate of PersonioFeed.websiteCandidates(url, job?.company)) {
            try {
                const page = await importer.fetch(candidate);
                if (PersonioFeed.matches(page, job?.company, url)) {
                    result.companyWebsite = page.url || candidate;
                    console.info(`[Import] Website der Firma gefunden: ${result.companyWebsite}`);
                    break;
                }
            } catch {
                // nicht erreichbar oder keine Website: nächste Möglichkeit
            }
        }
        return result;
    }
}
