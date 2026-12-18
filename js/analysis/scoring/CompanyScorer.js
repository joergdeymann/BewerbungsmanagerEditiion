import { CompanyConstants } from "../../constants/CompanyConstants.js";
import { AddressConstants } from "../../constants/AddressConstants.js";
import { LocationConstants } from "../../constants/LocationConstants.js";
import { ScoringConstants } from "../../constants/ScoringConstants.js";

/**
 * Punktesystem für Firmenname und Adresse über alle übernommenen Seiten (Anzeige, Info-Seite der Firma,
 * Firmen-Website mit Impressum). Jeder Fund ist ein Kandidat und sammelt Punkte (ScoringConstants):
 * - Stellendaten der Seite (schema.org JobPosting, Arbeitsagentur): sicherster Hinweis
 * - Impressum: dort steht der vollständige Name und die Anschrift
 * - Name mit Rechtsform (GmbH, AG ...), eigene Zeile, Kopfzeile der Anzeige
 * - je Seite, auf der derselbe Name / dieselbe PLZ vorkommt
 * - Abzüge: Satzteile vor dem Namen ("Einstellungsanalysen von ..."), zu lang, Bundesland statt Ort
 * Gewinnt der beste Kandidat. Reine Funktionen (auch in Node testbar).
 */
export class CompanyScorer {
    /**
     * @param {{text: string, url?: string, kind?: string}[]} pages Seiten (Text, Adresse, "main" oder "website").
     * @param {object[]} facts Stellendaten je Seite ({company, street, houseNumber, zip, city, country}).
     */
    constructor(pages = [], facts = []) {
        this.pages = pages.map(page => ({
            ...page,
            lines: String(page.text ?? "").split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean),
            impressum: ScoringConstants.IMPRESSUM_URL_REGEX.test(page.url ?? "")
        }));
        this.facts = facts.filter(Boolean);
    }

    /** Seiten aus dem zusammengesetzten Text der Analyse ("----" trennt die Einträge). */
    static pagesFromText(text) {
        return String(text ?? "").split(/\n\s*----\s*\n/).map(part => ({ text: part, kind: "main" }));
    }

    // ---------- Firmenname ----------

    static normalize(name) {
        return String(name ?? "").replace(/\s+/g, " ").trim();
    }

    /**
     * Namen mit Rechtsform in einer Zeile, in allen sinnvollen Längen: "Oldenburgische Landesbank AG" und
     * "Landesbank AG". Vor dem Namen endet er an Wörtern wie "von", "bei", "mit" (Satzanfang davor).
     */
    static legalFormCandidates(line) {
        const results = [];
        const pattern = new RegExp(CompanyConstants.COMPANY_TYPE_PATTERN.source, "gi");
        let match;
        while ((match = pattern.exec(line)) !== null) {
            const tokens = line.slice(0, match.index).trim().split(/\s+/).filter(Boolean);
            const name = [];
            for (let i = tokens.length - 1; i >= 0 && name.length < ScoringConstants.NAME_MAX_WORDS; i--) {
                const token = tokens[i].replace(/[,:;()"„“]+$/g, "");
                const lower = token.toLowerCase();
                if (ScoringConstants.NAME_STOP_WORDS.has(lower) || token !== tokens[i]) break;
                const capital = CompanyConstants.NAME_TOKEN_REGEX.test(token);
                const connector = ScoringConstants.NAME_CONNECTORS.has(lower);
                if (!capital && !connector) break;
                name.unshift(token);
                if (capital) results.push(`${name.join(" ")} ${match[0]}`);
            }
        }
        return results;
    }

    /** Punkte je Kandidat für den Firmennamen. */
    nameScores(current = "") {
        const scores = new Map();
        const add = (name, points, reason) => {
            const value = CompanyScorer.normalize(name);
            if (!value || value.length > ScoringConstants.NAME_MAX_CHARS) return;
            const key = value.toLowerCase();
            const entry = scores.get(key) ?? { name: value, score: 0, reasons: [] };
            entry.score += points;
            entry.reasons.push(reason);
            scores.set(key, entry);
        };

        for (const fact of this.facts) if (fact.company) add(fact.company, ScoringConstants.POINTS.structured, "Stellendaten");
        if (current) add(current, ScoringConstants.POINTS.extractor, "Texterkennung");

        for (const page of this.pages) {
            const seen = new Set();
            page.lines.forEach((line, index) => {
                const text = String(line).trim();
                // LinkedIn-Kasten: "Über dieses Unternehmen" / <Name> / "2.957 Follower:innen" / "Folgen"
                if (ScoringConstants.BOX_HEADING_REGEX.test(text)) {
                    const name = String(page.lines[index + 1] ?? "").trim();
                    const follows = page.lines.slice(index + 2, index + 5).some(next => ScoringConstants.BOX_FOLLOW_REGEX.test(String(next).trim()));
                    if (name && follows) add(name, ScoringConstants.POINTS.box, "LinkedIn-Firmenkasten");
                }
                const insights = text.match(ScoringConstants.INSIGHTS_NAME_REGEX);
                if (insights) add(insights[1], ScoringConstants.POINTS.insights, "LinkedIn-Einblicke");
                for (const candidate of CompanyScorer.legalFormCandidates(line)) {
                    const key = candidate.toLowerCase();
                    const own = line.toLowerCase() === key;
                    if (!seen.has(key)) {
                        add(candidate, ScoringConstants.POINTS.legalForm, "Rechtsform");
                        if (page.impressum) add(candidate, ScoringConstants.POINTS.impressum, "Impressum");
                        seen.add(key);
                    }
                    if (own) add(candidate, ScoringConstants.POINTS.ownLine, "eigene Zeile");
                    if (own && index <= ScoringConstants.HEADER_LINE_MAX) add(candidate, ScoringConstants.POINTS.header, "Kopfzeile");
                }
            });
        }

        // Auf wie vielen Seiten kommt der Name vor? (ganzes Wort, ohne Groß-/Kleinschreibung)
        for (const entry of scores.values()) {
            const needle = new RegExp(`(^|[^\\p{L}])${entry.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "iu");
            const pages = this.pages.filter(page => needle.test(page.lines.join("\n"))).length;
            const extra = Math.min(pages, ScoringConstants.MAX_PAGES_COUNTED);
            if (extra) {
                entry.score += extra * ScoringConstants.POINTS.perPage;
                entry.reasons.push(`${pages} Seite(n)`);
            }
            const words = entry.name.split(" ");
            if (words.length > ScoringConstants.NAME_LONG_WORDS) {
                entry.score += ScoringConstants.POINTS.tooLong;
                entry.reasons.push("lang");
            }
            if (ScoringConstants.GENERIC_FIRST_WORDS.has(words[0].toLowerCase()) || CompanyConstants.COMMON_WORDS.has(words[0].toLowerCase())) {
                entry.score += ScoringConstants.POINTS.genericStart;
                entry.reasons.push("beginnt mit allgemeinem Wort");
            }
        }
        return [...scores.values()].sort((a, b) => b.score - a.score || b.name.split(" ").length - a.name.split(" ").length);
    }

    /** Bester Firmenname oder der bisherige. Ein längerer Name, der mit dem besten endet, hat Vorrang. */
    bestName(current = "") {
        const scores = this.nameScores(current);
        const [best] = scores;
        if (!best || best.score <= 0) return current;
        const longer = scores
            .filter(entry => entry.name.toLowerCase().endsWith(` ${best.name.toLowerCase()}`) && entry.score >= best.score * ScoringConstants.LONGER_SHARE)
            .filter(entry => !entry.reasons.includes("beginnt mit allgemeinem Wort") && !entry.reasons.includes("lang"))
            .sort((a, b) => b.score - a.score)[0];
        if (longer) return longer.name;
        // Derselbe Name mit Rechtsform ("FERCHAU" aus dem LinkedIn-Kasten, "FERCHAU GmbH" im Text) hat Vorrang
        const withForm = scores.find(entry => entry !== best && entry.name.toLowerCase().startsWith(`${best.name.toLowerCase()} `)
            && CompanyConstants.matchLegalForm(entry.name) && entry.name.split(" ").length <= best.name.split(" ").length + 3);
        return (withForm ?? best).name;
    }

    // ---------- Adresse ----------

    static street(line) {
        const regex = new RegExp(AddressConstants.STREET_REGEX.source, AddressConstants.STREET_REGEX.flags);
        const match = regex.exec(line);
        if (!match || AddressConstants.YEAR_LIKE_REGEX.test(match[3])) return null;
        return { name: match[1] ?? match[2], houseNumber: match[3].trim() };
    }

    /**
     * Straße im Adressblock (direkt vor oder in der Zeile mit PLZ und Ort): dort zählt auch ein Name ohne
     * Grundwort ("Stau 15/17", "Neuer Wall 10") - höchstens drei Wörter und eine Hausnummer.
     */
    static blockStreet(text) {
        const known = CompanyScorer.street(text);
        if (known) return known;
        // LinkedIn: Hausnummer vorn, ohne Leerzeichen ("15/17Stau")
        const numberFirst = String(text ?? "").trim().match(ScoringConstants.NUMBER_FIRST_STREET_REGEX);
        if (numberFirst && !AddressConstants.YEAR_LIKE_REGEX.test(numberFirst[1])) return { name: numberFirst[2].trim(), houseNumber: numberFirst[1].replace(/\s+/g, "") };
        const match = String(text ?? "").trim().match(ScoringConstants.BLOCK_STREET_REGEX);
        if (!match || AddressConstants.YEAR_LIKE_REGEX.test(match[2])) return null;
        if (ScoringConstants.NOT_STREET_WORDS.has(match[1].split(/\s+/)[0].toLowerCase().replace(/[.:]$/, ""))) return null;
        return { name: match[1].trim(), houseNumber: match[2].trim() };
    }

    /** Sieht der Text wie ein Straßenname aus (kurz, Straßenmuster)? */
    static isStreetName(name, houseNumber = "1") {
        const value = String(name ?? "").trim();
        return Boolean(value) && value.split(/\s+/).length <= ScoringConstants.STREET_MAX_WORDS && Boolean(CompanyScorer.blockStreet(`${value} ${houseNumber || "1"}`));
    }

    /**
     * PLZ und Ort in einer Zeile: "49076 Osnabrück", "Oldenburg, Lower Saxony 26122, DE", "Osnabrück, 49076, DE".
     * Ein Bundesland ist nie der Ort.
     */
    static zipCity(line) {
        const regex = new RegExp(LocationConstants.ZIP_CITY_REGEX.source, LocationConstants.ZIP_CITY_REGEX.flags);
        let match;
        while ((match = regex.exec(line)) !== null) {
            const prefix = line.slice(0, match.index);
            if (/\d+\s*-\s*$/.test(prefix)) continue;
            let city = match[3].trim();
            let country = LocationConstants.countryName(match[1]) || "";
            const countryAfter = LocationConstants.countryOf(city);
            if (countryAfter || LocationConstants.isRegion(city)) {
                const parts = prefix.split(",").map(part => part.trim()).filter(Boolean);
                if (parts.length > 1 && LocationConstants.isRegion(parts[parts.length - 1])) parts.pop();
                const last = (parts.pop() ?? "").replace(/\s+\d.*$/, "");
                const name = last.match(new RegExp(`^${LocationConstants.CITY_NAME_REGEX.source}$`, "u"))?.[0]?.trim() ?? "";
                if (!name || LocationConstants.isRegion(name) || LocationConstants.countryOf(name)) continue;
                city = name;
                if (countryAfter) country = countryAfter;
            }
            if (LocationConstants.isRegion(city) || city.split(" ").length > 4) continue;
            return { zip: match[2], city: LocationConstants.germanName(city), country: country || LocationConstants.DEFAULT_COUNTRY };
        }
        return null;
    }

    /** Punkte je Adresse (PLZ + Ort, mit Straße, wenn sie dabeisteht). */
    addressScores(current = null) {
        const scores = new Map();
        const add = (address, points, reason) => {
            if (!address?.zip && !address?.city) return;
            const key = `${address.zip ?? ""}|${String(address.city ?? "").toLowerCase()}`;
            const entry = scores.get(key) ?? { zip: address.zip ?? "", city: address.city ?? "", country: address.country ?? "", street: null, score: 0, reasons: [], pages: new Set() };
            if (address.street?.name && !entry.street) entry.street = address.street;
            if (!entry.country && address.country) entry.country = address.country;
            entry.score += points;
            entry.reasons.push(reason);
            scores.set(key, entry);
            return entry;
        };

        for (const fact of this.facts) {
            if (!fact.city && !fact.zip) continue;
            add({ zip: fact.zip, city: fact.city, country: fact.country, street: fact.street ? { name: fact.street, houseNumber: fact.houseNumber ?? "" } : null }, ScoringConstants.POINTS.structured, "Stellendaten");
        }
        // Bisherige Erkennung ohne Straße: die Straße kann von einem anderen Standort stammen (siehe bestAddress)
        if (current?.location?.city) add({ zip: current.location.zip, city: current.location.city, country: current.location.country, street: null }, ScoringConstants.POINTS.extractor, "Texterkennung");

        this.pages.forEach((page, pageIndex) => {
            page.lines.forEach((line, index) => {
                const found = CompanyScorer.zipCity(line);
                if (!found) return;
                // Straße in derselben Zeile (vor dem ersten Komma: "Stau 15/17, Oldenburg, ...") oder in der Zeile davor
                const street = CompanyScorer.street(line)
                    ?? (line.includes(",") ? CompanyScorer.blockStreet(line.split(",")[0]) : null)
                    ?? (index > 0 ? CompanyScorer.blockStreet(page.lines[index - 1]) : null);
                const entry = add({ ...found, street }, ScoringConstants.POINTS.zipCity, "PLZ und Ort");
                if (street) {
                    entry.score += ScoringConstants.POINTS.withStreet;
                    entry.reasons.push("mit Straße");
                }
                if (page.impressum) {
                    entry.score += ScoringConstants.POINTS.impressum;
                    entry.reasons.push("Impressum");
                }
                entry.pages.add(pageIndex);
            });
        });

        for (const entry of scores.values()) {
            const extra = Math.min(entry.pages.size, ScoringConstants.MAX_PAGES_COUNTED);
            entry.score += extra * ScoringConstants.POINTS.perPage;
        }
        return [...scores.values()].sort((a, b) => b.score - a.score);
    }

    /** Steht die Straße in derselben oder der Zeile davor/danach wie PLZ oder Ort der Adresse? */
    nearAddress(streetName, address) {
        const street = String(streetName ?? "").toLowerCase();
        const marks = [address.zip, address.city].filter(Boolean).map(value => String(value).toLowerCase());
        return this.pages.some(page => page.lines.some((line, index) => {
            if (!line.toLowerCase().includes(street)) return false;
            const near = [page.lines[index - 1], line, page.lines[index + 1]].filter(Boolean).join(" ").toLowerCase();
            return marks.some(mark => near.includes(mark));
        }));
    }

    /**
     * Beste Adresse: {street, location} wie CompanyExtractor sie liefert, oder null (dann bleibt die bisherige).
     * Ohne Straße beim Gewinner bleibt eine bisherige Straße nur, wenn sie wie eine Straße aussieht.
     */
    bestAddress(current = null) {
        const [best] = this.addressScores(current);
        if (!best || best.score <= 0) return null;
        // Eine bisherige Straße bleibt nur, wenn sie wie eine Straße aussieht und auf einer Seite bei dieser PLZ/diesem
        // Ort steht (sonst gehört sie zu einem anderen Standort, z. B. "Marienstraße 1, Hannover")
        const currentStreet = CompanyScorer.isStreetName(current?.street?.name, current?.street?.houseNumber) && this.nearAddress(current.street.name, best) ? current.street : null;
        return {
            street: best.street ?? currentStreet ?? { name: "", houseNumber: "" },
            location: { country: best.country || LocationConstants.DEFAULT_COUNTRY, zip: best.zip || null, city: best.city }
        };
    }
}
