import { PersonalDataFilter } from "./PersonalDataFilter.js";

/**
 * Liest Absenderangaben (Name, Anschrift, Telefon, E-Mail) aus dem Text eines Lebenslaufs - im Browser, nichts geht
 * an eine KI. Gesucht wird nur im Kopfbereich (die ersten Zeilen), damit Angaben aus Referenzen oder früheren
 * Arbeitgebern nicht übernommen werden. fill() trägt nur leere Felder ein, vorhandene Angaben bleiben unverändert.
 * Reine Funktionen (auch in Node).
 */
export class ProfileFromText {
    static HEAD_LINES = 40;

    static LABELS = { firstname: "Vorname", lastname: "Nachname", street: "Straße", zip: "PLZ", city: "Ort", phone: "Telefon", email: "E-Mail" };

    /** Zeilen, die kein Name sind (Überschriften im Kopf eines Lebenslaufs). */
    static NOT_NAME = /^(lebenslauf|curriculum|vitae|tabellarischer|bewerbung|bewerbungsunterlagen|pers(ö|oe)nliche|daten|angaben|kontakt|kontaktdaten|profil|kurzprofil|(ü|ue)ber|mich|anschrift|adresse|berufserfahrung|beruflicher|werdegang|ausbildung|schulbildung|kenntnisse|f(ä|ae)higkeiten|sprachen|hobbys|interessen|referenzen|seite|und|der|die|das|zur|zum|mein|meine)$/i;
    static NAME_WORD = /^[\p{Lu}][\p{Ll}]+(?:-[\p{Lu}][\p{Ll}]+)?$/u;
    static PARTICLE = /^(von|van|de|der|den|zu|vom|zum|di|da|del|le|la)$/i;
    static TITLE = /^(dr\.|prof\.|dipl\.-?[\p{L}.]*|b\.?\s?sc\.?|m\.?\s?sc\.?|ing\.)$/iu;

    static ZIP_CITY = /\b(\d{5})[ \t]+([\p{Lu}][\p{L}-]+(?:[ \t](?:an der|am|im|bei|ob der|in der)[ \t][\p{Lu}][\p{L}-]+|[ \t]\([\p{L} .]+\))?)/u;
    static STREET = /([\p{Lu}][\p{L}.-]*(?:[ \t][\p{L}.-]+){0,3}[ \t]*\d+[ \t]?[a-zA-Z]?)(?![\d\p{L}])/u;
    static STREET_WORD = /(stra(ß|ss)e|str\.|weg|allee|platz|ring|gasse|damm|ufer|chaussee|steig|pfad|markt|hof|feld|berg|garten|winkel|kamp|esch|wall|graben|landstr)/i;
    static PHONE_LABEL = /(?:^|[\s|·,;])(?:tel(?:efon)?|mobil|handy|fon|phone)\.?[ \t]*(?:nr\.?)?[ \t]*[:.]?[ \t]*((?:\+|0)[\d \t()/.-]{5,}\d)/i;
    static NAME_LABEL = /^(?:name|vor-? und (?:zu|nach)name)[ \t]*[:.][ \t]*(.+)$/i;
    static FIRST_LABEL = /^vorname[ \t]*[:.][ \t]*(.+)$/i;
    static LAST_LABEL = /^(?:nach|familien)name[ \t]*[:.][ \t]*(.+)$/i;

    /** Sieht der Text nach einem Lebenslauf aus (Dateiname oder Überschrift)? */
    static isResume(text, fileName = "") {
        if (/lebenslauf|curriculum|\bcv\b|resume|r(é|e)sum(é|e)|vita/i.test(String(fileName))) return true;
        const head = ProfileFromText.lines(text).slice(0, 15).join("\n");
        return /lebenslauf|curriculum\s+vitae|tabellarischer|pers(ö|oe)nliche\s+daten/i.test(head);
    }

    static lines(text) {
        return String(text ?? "").split(/\r?\n/).map(line => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
    }

    /**
     * @param {string} text Text des Lebenslaufs.
     * @returns {{firstname?: string, lastname?: string, street?: string, zip?: string, city?: string, phone?: string, email?: string}}
     */
    static extract(text) {
        const head = ProfileFromText.lines(text).slice(0, ProfileFromText.HEAD_LINES);
        const result = {};

        const email = head.join("\n").match(PersonalDataFilter.EMAIL);
        if (email) result.email = email[0];

        for (const line of head) {
            const labeled = line.match(ProfileFromText.PHONE_LABEL);
            if (labeled && PersonalDataFilter.isPhone(labeled[1])) {
                result.phone = labeled[1].trim();
                break;
            }
        }
        if (!result.phone) {
            for (const line of head) {
                const match = [...line.matchAll(PersonalDataFilter.PHONE)].map(found => found[0]).find(value => PersonalDataFilter.isPhone(value) && !/^\d{5}\b/.test(value.trim()));
                if (match) {
                    result.phone = match.trim();
                    break;
                }
            }
        }

        let addressIndex = -1;
        for (let index = 0; index < head.length; index++) {
            const line = head[index].replace(/^(anschrift|adresse|wohnort)[ \t]*[:.]?[ \t]*/i, "");
            const zipCity = line.match(ProfileFromText.ZIP_CITY);
            if (!zipCity || /\b(19|20)\d{2}\s*[-–]/.test(line)) continue;
            result.zip = zipCity[1];
            result.city = zipCity[2].trim();
            addressIndex = index;
            const before = line.slice(0, zipCity.index).replace(/[,|·\s-]+$/, "");
            const street = ProfileFromText.street(before.split(/[|·]/).pop()) || ProfileFromText.street(head[index - 1] ?? "");
            if (street) result.street = street;
            break;
        }

        const name = ProfileFromText.name(head, addressIndex);
        if (name) Object.assign(result, name);
        return result;
    }

    static street(text) {
        const value = String(text ?? "").replace(/^(anschrift|adresse|wohnort)[ \t]*[:.]?[ \t]*/i, "").trim();
        const match = value.match(ProfileFromText.STREET);
        if (!match) return "";
        const street = match[1].trim();
        if (!ProfileFromText.STREET_WORD.test(street) && street.split(" ").length < 2) return "";
        return street;
    }

    static name(head, addressIndex) {
        let first = "";
        let last = "";
        for (const line of head) {
            const full = line.match(ProfileFromText.NAME_LABEL);
            if (full) {
                const split = ProfileFromText.split(full[1]);
                if (split) return split;
            }
            const firstMatch = line.match(ProfileFromText.FIRST_LABEL);
            if (firstMatch) first = firstMatch[1].trim();
            const lastMatch = line.match(ProfileFromText.LAST_LABEL);
            if (lastMatch) last = lastMatch[1].trim();
        }
        if (first && last) return { firstname: first, lastname: last };

        // Erste Zeilen, dann die Zeilen über der Anschrift, dann weitere Zeilen ("Lebenslauf von Max Mustermann", "Max Mustermann")
        const candidates = [...head.slice(0, 5)];
        if (addressIndex > 0) candidates.push(head[addressIndex - 1], head[addressIndex - 2]);
        candidates.push(...head.slice(5, 12));
        for (const candidate of candidates) {
            if (!candidate) continue;
            const text = candidate.replace(/^(lebenslauf|curriculum vitae|bewerbung)[ \t]*(von|[-–:])?[ \t]*/i, "");
            const split = ProfileFromText.split(text);
            if (split) return split;
        }
        return null;
    }

    /** "Max Mustermann", "Dr. Anna von Berg", "Mustermann, Max" -> { firstname, lastname } oder null. */
    static split(value) {
        let text = String(value ?? "").trim();
        if (/\d|@/.test(text)) return null;
        let words;
        if (/^[^,]+,[^,]+$/.test(text)) {
            const [lastPart, firstPart] = text.split(",").map(part => part.trim());
            words = [...firstPart.split(" "), "|", ...lastPart.split(" ")];
        } else {
            words = text.split(" ");
        }
        words = words.filter(word => !ProfileFromText.TITLE.test(word));
        const bar = words.indexOf("|");
        const plain = words.filter(word => word !== "|");
        if (plain.length < 2 || plain.length > 4) return null;
        if (plain.some(word => ProfileFromText.NOT_NAME.test(word))) return null;
        if (!plain.every(word => ProfileFromText.NAME_WORD.test(word) || ProfileFromText.PARTICLE.test(word))) return null;
        if (!ProfileFromText.NAME_WORD.test(plain[0]) || !ProfileFromText.NAME_WORD.test(plain[plain.length - 1])) return null;
        let cut = bar >= 0 ? bar : plain.length - 1;
        if (bar < 0) {
            while (cut > 1 && ProfileFromText.PARTICLE.test(plain[cut - 1])) cut--;
        }
        return { firstname: plain.slice(0, cut).join(" "), lastname: plain.slice(cut).join(" ") };
    }

    /**
     * Leere Felder des Profils füllen. Vor- und Nachname sowie PLZ und Ort nur gemeinsam.
     * @returns {string[]} Beschriftungen der eingetragenen Felder.
     */
    static fill(profile, found) {
        const filled = [];
        const empty = key => !String(profile[key] ?? "").trim();
        const set = key => {
            if (found[key] && empty(key)) {
                profile[key] = found[key];
                filled.push(ProfileFromText.LABELS[key]);
            }
        };
        if (found.firstname && found.lastname && empty("firstname") && empty("lastname")) {
            set("firstname");
            set("lastname");
        }
        set("street");
        if (found.zip && found.city && empty("zip") && empty("city")) {
            set("zip");
            set("city");
        }
        set("phone");
        set("email");
        return filled;
    }
}
