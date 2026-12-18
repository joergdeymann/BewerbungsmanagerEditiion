import { JobBoardConstants } from "../../shared/JobBoardConstants.js";

/**
 * Stellenanzeige der Arbeitsagentur über die Schnittstelle ihrer Jobsuche (Server: /api/jobboard/arbeitsagentur).
 * Die Webseite der Jobbörse lädt die Anzeige erst im Browser nach - die Schnittstelle liefert sie vollständig.
 * Ergebnis im Format des UrlImporter (Zeilen im Stil der übrigen Importe: Titel, Firma, Ort, Anstellungsart, Text).
 */
export class ArbeitsagenturImporter {
    static WORK_TIMES = {
        VOLLZEIT: "Vollzeit",
        TEILZEIT: "Teilzeit",
        HEIM_TELEARBEIT: "Remote",
        HOMEOFFICE: "Remote",
        SCHICHT_NACHTARBEIT_WOCHENENDE: "Schichtarbeit",
        MINIJOB: "Minijob"
    };

    async load(refnr, url) {
        let response;
        try {
            response = await fetch(`${JobBoardConstants.ARBEITSAGENTUR_PATH}?refnr=${encodeURIComponent(refnr)}`);
        } catch (error) {
            throw new Error(`Der Server ist nicht erreichbar (${error.message}).`);
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `HTTP-Fehler ${response.status}`);
        return ArbeitsagenturImporter.toResult(data.job, url);
    }

    /** Beschreibung (Text oder HTML) in Zeilen. */
    static descriptionLines(description) {
        const value = String(description ?? "");
        const text = /<[a-z][\s\S]*>/i.test(value) && typeof DOMParser !== "undefined"
            ? (() => {
                const doc = new DOMParser().parseFromString(value.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n"), "text/html");
                doc.querySelectorAll("li").forEach(li => { li.prepend("• "); });
                return doc.body.textContent;
            })()
            : value;
        return text.split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
    }

    static splitStreet(value) {
        const match = String(value ?? "").trim().match(/^(.*?)\s+(\d+\s?[a-zA-Z]?(?:\s?[-/]\s?\d+\s?[a-zA-Z]?)?)$/);
        return match ? { name: match[1].trim(), houseNumber: match[2].trim() } : { name: String(value ?? "").trim(), houseNumber: "" };
    }

    /** "Musterstraße 1, 49074 Osnabrück, Niedersachsen, Deutschland" -> Zeilen wie bei den übrigen Importen. */
    static toResult(job, url) {
        const place = job.places?.[0];
        const location = place ? [place.city, place.region && place.region !== place.city ? place.region : "", place.country || "Deutschland"].filter(Boolean).join(", ") : "";
        const address = place && (place.street || place.zip) ? [place.street, [place.zip, place.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
        const times = [...new Set((job.workTimes ?? []).map(time => ArbeitsagenturImporter.WORK_TIMES[String(time).toUpperCase()] ?? "").filter(Boolean))];
        const more = (job.places?.length ?? 0) > 1 ? `Weitere Arbeitsorte: ${job.places.slice(1).map(p => p.city).filter(Boolean).join(", ")}` : "";
        const lines = [
            job.title,
            job.company,
            location,
            ...times,
            job.salary ? `Gehalt: ${job.salary}` : "",
            job.contract ? `Vertragsdauer: ${job.contract}` : "",
            job.entryDate ? `Eintritt: ${job.entryDate}` : "",
            more,
            "",
            ...ArbeitsagenturImporter.descriptionLines(job.description),
            "",
            address ? `Arbeitsort: ${address}` : "",
            job.website ? `Website: ${job.website}` : "",
            `Referenznummer: ${job.refnr}`
        ].filter((line, index, all) => line !== "" || (index > 0 && all[index - 1] !== ""));
        const links = [job.website, job.externalUrl].filter(Boolean).map(href => ({ href, label: href === job.website ? "Website" : "Externe Anzeige", type: "extern" }));
        return {
            url, source: "Arbeitsagentur: Schnittstelle der Jobsuche", lines, text: lines.join("\n"), links, images: [],
            board: "arbeitsagentur", posting: null, companyAboutUrl: "", companyUrl: "",
            // Sichere Angaben für das Punktesystem der Analyse
            facts: { company: job.company ?? "", street: ArbeitsagenturImporter.splitStreet(place?.street).name, houseNumber: ArbeitsagenturImporter.splitStreet(place?.street).houseNumber, zip: place?.zip ?? "", city: place?.city ?? "", country: place?.country || "Deutschland" },
            blocked: !job.title && !job.description, html: ""
        };
    }
}
