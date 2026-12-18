/**
 * Strukturierte Stellendaten einer Seite (schema.org "JobPosting" als JSON-LD). Fast alle Jobbörsen und
 * Karriereseiten liefern sie für die Google-Jobsuche mit. Daraus werden Kopfzeilen im Stil der übrigen Importe
 * ("Titel", "Firma", "Ort, Region, Land", "Remote", "Vollzeit", "Gehalt: ...") - die Analyse erkennt sie wie gewohnt.
 * Reine Funktionen (auch in Node mit jsdom testbar).
 */
export class JobPostingData {
    static EMPLOYMENT = {
        FULL_TIME: "Vollzeit",
        PART_TIME: "Teilzeit",
        CONTRACTOR: "Freelance / Honorarbasis",
        TEMPORARY: "Befristet",
        INTERN: "Praktikum",
        PER_DIEM: "Aushilfe",
        VOLUNTEER: "Ehrenamt"
    };

    static COUNTRIES = { DE: "Deutschland", AT: "Österreich", CH: "Schweiz", LI: "Liechtenstein", LU: "Luxemburg", NL: "Niederlande", BE: "Belgien", FR: "Frankreich", PL: "Polen", DK: "Dänemark" };

    static UNITS = { HOUR: "pro Stunde", DAY: "pro Tag", WEEK: "pro Woche", MONTH: "pro Monat", YEAR: "pro Jahr" };

    /** Erstes JobPosting der Seite oder null. */
    static find(doc) {
        for (const node of doc.querySelectorAll("script[type='application/ld+json']")) {
            let data;
            try {
                data = JSON.parse(node.textContent);
            } catch {
                continue;
            }
            const posting = JobPostingData.flatten(data).find(JobPostingData.isJobPosting);
            if (posting) return posting;
        }
        return null;
    }

    static flatten(data) {
        if (Array.isArray(data)) return data.flatMap(item => JobPostingData.flatten(item));
        if (data && typeof data === "object") return [data, ...JobPostingData.flatten(data["@graph"] ?? [])];
        return [];
    }

    static isJobPosting(item) {
        const type = item?.["@type"];
        return Array.isArray(type) ? type.includes("JobPosting") : type === "JobPosting";
    }

    /** Text ohne HTML und Entities (Titel und Namen sind manchmal kodiert). */
    static plain(value) {
        if (value === null || value === undefined) return "";
        if (typeof value === "object") return JobPostingData.plain(value.name ?? value["@value"] ?? "");
        const text = String(value);
        if (!/[<&]/.test(text) || typeof DOMParser === "undefined") return text.replace(/\s+/g, " ").trim();
        return new DOMParser().parseFromString(text, "text/html").body.textContent.replace(/\s+/g, " ").trim();
    }

    static list(value) {
        return (Array.isArray(value) ? value : [value]).filter(item => item !== undefined && item !== null && item !== "");
    }

    /** Erster Arbeitsort als "Ort, Region, Land" (wie LinkedIn) und vollständige Adresse. */
    static location(posting) {
        const place = JobPostingData.list(posting.jobLocation)[0];
        const address = place?.address ?? place ?? {};
        if (typeof address === "string") return { line: JobPostingData.plain(address), street: "", zip: "", city: "" };
        const country = JobPostingData.plain(address.addressCountry);
        const countryName = JobPostingData.COUNTRIES[country.toUpperCase()] ?? country;
        const city = JobPostingData.plain(address.addressLocality);
        const region = JobPostingData.plain(address.addressRegion);
        const parts = [city, region && region !== city ? region : "", countryName].filter(Boolean);
        return {
            line: parts.join(", "),
            street: JobPostingData.plain(address.streetAddress),
            zip: JobPostingData.plain(address.postalCode),
            city,
            country: countryName
        };
    }

    static remote(posting) {
        return JobPostingData.list(posting.jobLocationType).some(type => /telecommute|remote/i.test(String(type)));
    }

    static employment(posting) {
        return [...new Set(JobPostingData.list(posting.employmentType)
            .flatMap(type => String(type).split(/[,\s]+/))
            .map(type => JobPostingData.EMPLOYMENT[type.trim().toUpperCase().replace(/-/g, "_")])
            .filter(Boolean))];
    }

    static money(value) {
        const number = Number(value);
        return Number.isFinite(number) && number > 0 ? number.toLocaleString("de-DE", { maximumFractionDigits: 2 }) : "";
    }

    /** "Gehalt: 50.000 - 60.000 EUR pro Jahr" oder "". */
    static salary(posting) {
        const salary = posting.baseSalary ?? posting.estimatedSalary;
        const entry = JobPostingData.list(salary)[0];
        if (!entry) return "";
        if (typeof entry !== "object") return JobPostingData.money(entry) ? `Gehalt: ${JobPostingData.money(entry)}` : "";
        const value = entry.value ?? entry;
        const currency = String(entry.currency ?? value.currency ?? "EUR").toUpperCase();
        const sign = currency === "EUR" ? "€" : currency;
        const min = JobPostingData.money(value.minValue);
        const max = JobPostingData.money(value.maxValue);
        const single = JobPostingData.money(typeof value === "object" ? value.value : value);
        const unit = JobPostingData.UNITS[String(value.unitText ?? entry.unitText ?? "").toUpperCase()] ?? "";
        const amount = min && max && min !== max ? `${min} ${sign} - ${max} ${sign}` : (min || max || single) ? `${min || max || single} ${sign}` : "";
        return amount ? `Gehalt: ${[amount, unit].filter(Boolean).join(" ")}` : "";
    }

    /** Kopfzeilen: Titel, Firma, Ort, Remote, Anstellungsart(en), Gehalt. Erste Zeile ist immer der Titel ([] ohne Titel). */
    static headerLines(posting) {
        const title = JobPostingData.plain(posting.title ?? posting.name);
        if (!title) return [];
        const company = JobPostingData.plain(posting.hiringOrganization);
        const location = JobPostingData.location(posting).line;
        return [
            title,
            company,
            location,
            JobPostingData.remote(posting) ? "Remote" : "",
            ...JobPostingData.employment(posting),
            JobPostingData.salary(posting)
        ].filter(Boolean);
    }

    /**
     * Sichere Angaben für das Punktesystem der Analyse (js/analysis/scoring/CompanyScorer.js): Firma und Anschrift.
     * "Hafenstraße 1" wird in Straße und Hausnummer geteilt.
     */
    static facts(posting) {
        const location = JobPostingData.location(posting);
        const street = location.street.match(/^(.*?)\s+(\d+\s?[a-zA-Z]?(?:\s?[-/]\s?\d+\s?[a-zA-Z]?)?)$/);
        return {
            company: JobPostingData.plain(posting.hiringOrganization),
            street: street ? street[1].trim() : location.street,
            houseNumber: street ? street[2].trim() : "",
            zip: location.zip,
            city: location.city,
            country: location.country
        };
    }

    /** Kurzfassung für die App (z. B. Protokoll, spätere Verbesserungen). */
    static summary(posting) {
        const location = JobPostingData.location(posting);
        const org = typeof posting.hiringOrganization === "object" ? posting.hiringOrganization : {};
        return {
            title: JobPostingData.plain(posting.title ?? posting.name),
            company: JobPostingData.plain(posting.hiringOrganization),
            companyUrl: JobPostingData.plain(org.sameAs ?? org.url ?? ""),
            street: location.street,
            zip: location.zip,
            city: location.city,
            remote: JobPostingData.remote(posting),
            employment: JobPostingData.employment(posting),
            salary: JobPostingData.salary(posting),
            datePosted: JobPostingData.plain(posting.datePosted),
            validThrough: JobPostingData.plain(posting.validThrough)
        };
    }
}
