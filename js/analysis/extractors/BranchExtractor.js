import { LocationConstants } from "../../constants/LocationConstants.js";
import { BranchConstants } from "../../constants/BranchConstants.js";

/**
 * Ermittelt die Standorte eines Unternehmens: Liste als Text und Anzahl.
 * Quellen in dieser Reihenfolge: Adressliste ("Orte", LinkedIn-Info-Seite),
 * Aufzaehlung der Orte ("📍Garbsen, Bissendorf, Berlin"). Die Anzahl stammt aus Angaben
 * wie "an drei Standorten" oder aus der Laenge der Liste (der groessere Wert gilt).
 */
export class BranchExtractor {

    /**
     * @param {string[]} lines Zeilen der Firmenabschnitte.
     */
    constructor(lines) {
        this.lines = lines ?? [];
    }

    /**
     * @returns {{locations: string[], count: number, primary: object|null, blockLines: string[]}}
     *          primary = Adresse des Hauptstandorts (street, houseNumber, zip, city, country),
     *          blockLines = Zeilen der Adressliste (gehoeren nicht in die Firmenbeschreibung).
     */
    extract() {
        const block = this.readBlock();
        // Adressen in deutscher Schreibweise ("Straße Nr, PLZ Ort"), ohne doppelte Einträge
        const locations = block.entries.length
            ? [...new Set(block.entries.map(entry => BranchExtractor.formatGerman(entry)))]
            : this.readPinLine();
        const stated = this.readStatedCount();

        return {
            locations,
            count: Math.max(stated, locations.length),
            primary: block.primary ? this.parseAddress(block.primary) : null,
            blockLines: block.lines
        };
    }

    /**
     * Liest die Adressliste hinter einer Zeile wie "Orte". Eine Namenszeile vor der Adresse
     * ("Kohake Center") wird dem Eintrag vorangestellt; "Primär" markiert den Hauptstandort.
     */
    readBlock() {
        const start = this.lines.findIndex(line => BranchConstants.BLOCK_LABELS.includes(line.trim().toLowerCase()));
        const block = { entries: [], primary: null, lines: [] };
        if (start < 0) return block;

        block.lines.push(this.lines[start]);
        let name = "";
        let isPrimary = false;

        for (const raw of this.lines.slice(start + 1)) {
            const line = raw.trim();
            const lower = line.toLowerCase();
            if (!line) continue;

            if (BranchConstants.PRIMARY_MARKERS.includes(lower)) { isPrimary = true; block.lines.push(raw); continue; }
            if (BranchConstants.COUNTRY_LINES.has(lower)) { block.lines.push(raw); continue; }

            if (this.isAddressLine(line)) {
                // "15/17Stau, Oldenburg, Lower Saxony 26122, DE" -> "Stau 15/17, Oldenburg, Niedersachsen 26122, DE"
                const address = LocationConstants.normalizeAddressLine(line);
                block.entries.push(name ? `${name} – ${address}` : address);
                if (isPrimary && !block.primary) block.primary = address;
                block.lines.push(raw);
                name = "";
                isPrimary = false;
                continue;
            }

            if (!this.isNameLine(line)) break;
            name = line;
            block.lines.push(raw);
        }

        return block;
    }

    isAddressLine(line) {
        return line.length <= BranchConstants.MAX_ADDRESS_CHARS && BranchConstants.ADDRESS_LINE_REGEX.test(line);
    }

    isNameLine(line) {
        return line.split(/\s+/).length <= BranchConstants.MAX_NAME_WORDS && !/[.!?:]$/.test(line);
    }

    /** Orte aus einer Aufzaehlung ("📍Garbsen, Bissendorf, Berlin"). */
    readPinLine() {
        for (const line of this.lines) {
            const lower = line.toLowerCase();
            const marker = BranchConstants.PIN_MARKERS.find(item => lower.includes(item));
            if (!marker) continue;

            const rest = line.slice(lower.indexOf(marker) + marker.length);
            const places = rest.split(/\s*(?:,|&|\bund\b)\s*/i).map(place => place.trim()).filter(Boolean);
            if (places.length) return places;
        }
        return [];
    }

    /** Anzahl aus Angaben wie "an drei Standorten" (0, wenn keine genannt wird). */
    readStatedCount() {
        for (const line of this.lines) {
            const inParens = line.match(BranchConstants.COUNT_IN_PARENS_REGEX);
            if (inParens) return Number(inParens[1]);

            const match = line.match(BranchConstants.STATED_COUNT_REGEX);
            if (!match) continue;

            const word = match[1].toLowerCase();
            return Number(word) || BranchConstants.NUMBER_WORDS[word] || 0;
        }
        return 0;
    }

    /**
     * Eintrag der Standortliste in deutscher Schreibweise: "Berlin – Stralauer Allee 2a, Berlin, BE 10245"
     * -> "Stralauer Allee 2a, 10245 Berlin"; "Karlsruhe – Östliche Rheinbrückenstraße 50, Gebäude 5422, Karlsruhe,
     * 76187" -> "Östliche Rheinbrückenstraße 50, Gebäude 5422, 76187 Karlsruhe". Ein Name vor " – ", der nur den Ort
     * wiederholt, entfällt; ein anderer Name ("Kohake Center") bleibt davor. Unbekannter Aufbau bleibt unverändert.
     * @param {string} entry Eintrag ("Name – Adresse" oder "Adresse").
     * @returns {string}
     */
    static formatGerman(entry) {
        const text = String(entry ?? "").trim();
        const [name, address] = text.includes(" – ") ? [text.slice(0, text.indexOf(" – ")).trim(), text.slice(text.indexOf(" – ") + 3).trim()] : ["", text];
        const parts = address.split(",").map(part => part.trim()).filter(Boolean);
        let country = "";
        // "..., 49076, DE": Länderkürzel hinter der PLZ
        if (parts.length > 2 && /^\p{Lu}{2,3}$/u.test(parts.at(-1)) && /^(?:\p{L}[\p{L} -]*\s+)?\d{4,5}$/u.test(parts.at(-2))) country = parts.pop();
        const tail = (parts.at(-1) ?? "").match(/^(?:(\p{L}[\p{L} ]*?)\s+)?(\d{4,5})$/u);
        if (!tail || parts.length < 3) return text;
        parts.pop();
        const prefix = tail[1] ?? "";
        const rawCity = parts.pop();
        const city = LocationConstants.germanName(rawCity.replace(/\s*\([^)]*\)/g, "").trim());
        // Zusatz "(near Osnabrück)" bleibt als "(bei Osnabrück)" - der Arbeitsort wird daran erkannt (WorkLocationResolver)
        const near = rawCity.match(/\(\s*(?:near|bei|nahe)\s+([^)]+)\)/i);
        const cityText = near ? `${city} (bei ${LocationConstants.germanName(near[1].trim())})` : city;
        // Bundesland-Kürzel oder Region vor der PLZ ("BE 10245", "Niedersachsen 26122") entfällt; ein Land bleibt
        const countryName = BranchConstants.COUNTRY_NAMES[prefix.toLowerCase()] ?? (country ? LocationConstants.countryOf(country) : "");
        // "Gewerbepark, 9-11" -> "Gewerbepark 9-11" (Hausnummer als eigener Teil)
        const street = parts.reduce((list, part) => {
            if (list.length && /^\d+\s?[a-zA-Z]?(?:\s?[-–/]\s?\d+\s?[a-zA-Z]?)?$/.test(part)) list[list.length - 1] += ` ${part}`;
            else list.push(part);
            return list;
        }, []).join(", ");
        const place = `${tail[2]} ${cityText}`;
        const foreign = countryName && countryName !== LocationConstants.DEFAULT_COUNTRY ? `, ${countryName}` : "";
        const label = name && name.toLowerCase() !== city.toLowerCase() ? `${name} – ` : "";
        return `${label}${street ? `${street}, ` : ""}${place}${foreign}`;
    }

    /**
     * Zerlegt eine Adresszeile: "Berenbosteler Str. 76 B, Garbsen (near Hannover), Deutschland 30823".
     * @param {string} line Adresszeile mit Postleitzahl am Ende.
     * @returns {{street: string, houseNumber: string, zip: string, city: string, country: string}|null}
     */
    parseAddress(line) {
        const parts = line.split(",").map(part => part.trim()).filter(Boolean);
        // "..., Osnabrück, 49076, DE": Länderkürzel hinter der Postleitzahl
        let countryCode = "";
        if (parts.length > 2 && /^\p{L}{2,3}$/u.test(parts[parts.length - 1]) && /^\d{4,5}$/.test(parts[parts.length - 2])) {
            countryCode = parts.pop();
        }
        // Deutsche Schreibweise am Ende: "..., 90491 Nürnberg" (formatGerman), evtl. mit Land dahinter
        const last = parts.at(-1) ?? "";
        const foreignCountry = parts.length > 2 && LocationConstants.countryOf(last) && /^\d{4,5}\s+\p{L}/u.test(parts.at(-2)) ? parts.pop() : "";
        const german = (parts.at(-1) ?? "").match(/^(\d{4,5})\s+(\p{L}.*)$/u);
        if (german && parts.length >= 2) {
            parts.pop();
            // Straße mit Nummer im ersten Teil; weitere Teile sind Zusätze ("Gebäude 5422")
            const numbered = /^(.*?)[\s,]+(\d+(?:\s?[A-Za-z])?(?:\s?[-–/]\s?\d+)?)$/;
            const streetText = numbered.test(parts[0]) ? parts[0] : parts.join(" ");
            const split = streetText.match(numbered);
            return {
                street: split ? split[1].trim() : streetText,
                houseNumber: split ? split[2].trim() : "",
                zip: german[1],
                city: LocationConstants.germanName(german[2].replace(/\s*\([^)]*\)/g, "").trim()),
                country: foreignCountry ? LocationConstants.countryOf(foreignCountry) : ""
            };
        }
        const tail = (parts.pop() ?? "").match(/^(?:(.+?)\s+)?(\d{4,5})$/);
        if (!tail) return null;

        const city = LocationConstants.germanName((parts.pop() ?? "").replace(/\s*\([^)]*\)/g, "").trim());
        const streetText = parts.join(" ");
        const split = streetText.match(/^(.*?)[\s,]+(\d+(?:\s?[A-Za-z])?(?:\s?[-–/]\s?\d+)?)$/);

        return {
            street: split ? split[1].trim() : streetText,
            houseNumber: split ? split[2].trim() : "",
            zip: tail[2],
            city,
            country: BranchConstants.COUNTRY_NAMES[(tail[1] ?? "").toLowerCase()] ?? (countryCode ? LocationConstants.countryOf(countryCode) : "")
        };
    }
}
