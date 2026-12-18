import { LocationConstants } from "../../constants/LocationConstants.js";
export class LocationExtractor {
    constructor(lines) {
        this.lines = lines;
    }

    extractLocation() {
        return this.extractByZipCity() ?? this.extractByKeyword();
    }

    // Stufe 1: PLZ + Ort (härtestes, eindeutigstes Muster)
    extractByZipCity() {
        const regex = new RegExp(LocationConstants.ZIP_CITY_REGEX.source, LocationConstants.ZIP_CITY_REGEX.flags);

        for (const line of this.lines) {
            regex.lastIndex = 0;
            let match;
            while ((match = regex.exec(line)) !== null) {
                // Zahlenspannen wie "5001-10000 Mitarbeiter:innen" sind keine Adresse -
                // die zweite Zahl sieht sonst wie eine PLZ aus.
                const prefix = line.slice(0, match.index);
                if (/\d+\s*-\s*$/.test(prefix)) continue;

                let country = LocationConstants.countryName(match[1]);
                let city = match[3].trim();

                // "26122 Lower Saxony": ein Bundesland ist kein Ort - dann den Ort vor der PLZ nehmen
                if (LocationConstants.isRegion(city)) {
                    const before = this.cityBefore(prefix);
                    if (!before) continue;
                    city = before;
                }

                // "Dieselstraße 6, Osnabrück, 49076, DE": hinter der PLZ steht das Land, der Ort davor
                const countryAfter = LocationConstants.countryOf(city);
                if (countryAfter) {
                    const before = this.cityBefore(prefix);
                    if (!before) continue;
                    country = countryAfter;
                    city = before;
                }

                return { country: country, zip: match[2], city: LocationConstants.germanName(city) };
            }
        }
        return null;
    }

    /**
     * Ort vor der PLZ ("..., Osnabrück, 49076"): letzter Abschnitt vor der PLZ ohne Ziffern.
     * @param {string} prefix Text vor der PLZ.
     * @returns {string} Ort oder "".
     */
    cityBefore(prefix) {
        const parts = prefix.split(",").map(part => part.trim()).filter(Boolean);
        // "Oldenburg, Lower Saxony 26122": das Bundesland steht zwischen Ort und PLZ - der Ort ist der Teil davor
        if (parts.length > 1 && LocationConstants.isRegion(parts[parts.length - 1])) parts.pop();
        const last = parts.pop() ?? "";
        if (!last || /\d/.test(last) || LocationConstants.countryOf(last)) return "";
        const match = last.match(new RegExp(`^${LocationConstants.CITY_NAME_REGEX.source}$`, "u"));
        return match ? match[0].trim() : "";
    }

    // Nur fuer Kopfzeilen von Jobboersen ("Osnabrück, Niedersachsen, Deutschland · Vor 2 Monaten").
    // Wird nicht in extractLocation() verwendet, sondern gezielt vom Aufrufer.
    extractByHeaderLine() {
        for (const line of this.lines) {
            const match = line.trim().match(LocationConstants.HEADER_LOCATION_REGEX);
            if (!match) continue;

            const country = LocationConstants.HEADER_COUNTRY_NAMES[match[2].toLowerCase()] ?? match[2];
            return { country, zip: null, city: LocationConstants.germanName(match[1]) };
        }
        return null;
    }

    // Stufe 2: Fallback über Signalwörter, ohne PLZ
    extractByKeyword() {
        for (const line of this.lines) {
            const keywordMatch = line.match(LocationConstants.LOCATION_KEYWORDS_REGEX);
            if (!keywordMatch) continue;

            const rest = line.slice(keywordMatch.index + keywordMatch[0].length);
            const cityMatch = rest.match(LocationConstants.CITY_NAME_REGEX);
            if (cityMatch) {
                return { country:LocationConstants.DEFAULT_COUNTRY,zip: null, city: cityMatch[0].trim() };
            }
        }
        return null;
    }
    

}