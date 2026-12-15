/**
 * Entfernt persönliche Angaben aus Texten, bevor sie an eine KI gehen.
 * - user(): Unterlagen des Benutzers (Lebenslauf ...): eigener Name, Anschrift, Telefon, E-Mail aus "Meine Angaben",
 *   dazu allgemein E-Mail-Adressen, Telefonnummern, Internetadressen, IBAN, Straßen mit Hausnummer, PLZ mit Ort und
 *   ganze Zeilen mit Geburtsdatum, Familienstand, Staatsangehörigkeit, Religion, Kindern, Anschrift ...
 * - company(): Angaben der Firma: Namen, E-Mail und Telefon der Ansprechpartner, Anschrift und Kontakt der Firma.
 *   Der Firmenname bleibt (er gehört zur Stelle).
 * Anrede mit Ansprechpartner und die Anschrift setzt die App später selbst ein. Reine Funktionen (auch in Node).
 */
export class PersonalDataFilter {
    static REMOVED = "[entfernt]";

    /** Zeilen, die ganz entfallen (Beschriftung am Zeilenanfang). */
    static LINE_LABELS = /^[ \t]*[-•*]?[ \t]*(geb(oren|\.)|geburtsdatum|geburtstag|geburtsort|geburtsname|alter|familienstand|staatsangeh(ö|oe)rigkeit|nationalit(ä|ae)t|religion|konfession|kinder|anschrift|adresse|wohnort|wohnhaft|telefon|tel\.?|mobil|handy|e-?mail|fax|linkedin|xing|website|homepage|steuer-?id|sozialversicherungsnummer|personalausweis|f(ü|ue)hrerschein-?nr)\b.*$/gim;

    static EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
    static URL = /\b(?:https?:\/\/|www\.)[^\s<>()]+/gi;
    static IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
    static STREET = /\b[\p{Lu}][\p{L}.-]*(?:stra(?:ß|ss)e|str\.|weg|allee|platz|ring|gasse|damm|ufer|chaussee|steig|pfad|markt)\s*\d+\s*[a-zA-Z]?\b/gu;
    static STREET_SPLIT = /\b(?:[\p{Lu}][\p{L}-]*\s)+(?:Stra(?:ß|ss)e|Str\.|Weg|Allee|Platz|Ring|Gasse|Damm)\s*\d+\s*[a-zA-Z]?\b/gu;
    static ZIP_CITY = /\b\d{5}\s+[\p{Lu}][\p{L}-]+(?:\s(?:an der|am|im|bei|ob der)\s[\p{Lu}][\p{L}-]+|\s\([\p{L} .]+\))?/gu;
    static PHONE = /(?:\+\d{1,3}|\b0)[\d \t()/.-]{5,}\d/g;

    /**
     * @param {string} text Text aus den Unterlagen.
     * @param {object} [profile] Meine Angaben (firstname, lastname, street, zip, city, phone, email).
     * @returns {string} Gefilterter Text.
     */
    static user(text, profile = {}) {
        let value = String(text ?? "");
        const own = [
            [profile.firstname, profile.lastname].filter(Boolean).join(" "),
            [profile.lastname, profile.firstname].filter(Boolean).join(", "),
            profile.street,
            [profile.zip, profile.city].filter(Boolean).join(" "),
            profile.email,
            profile.phone
        ];
        value = PersonalDataFilter.removeExact(value, own, PersonalDataFilter.REMOVED);
        // Einzelner Vor- oder Nachname (nicht zu kurz, damit keine normalen Wörter verschwinden)
        value = PersonalDataFilter.removeWords(value, [profile.firstname, profile.lastname].filter(name => String(name ?? "").trim().length >= 3));
        return PersonalDataFilter.generic(value, { lines: true });
    }

    /**
     * @param {string} text Text aus den Firmendaten.
     * @param {object} [app] Bewerbung (Ansprechpartner, Firma).
     * @returns {string} Gefilterter Text.
     */
    static company(text, app = {}) {
        let value = String(text ?? "");
        const contacts = (app.contacts ?? []).map(contact => contact?.data ?? contact).filter(Boolean);
        const names = [];
        contacts.forEach(contact => {
            const name = contact.name ?? {};
            const first = String(name.firstname ?? "").trim();
            const last = String(name.lastname ?? "").trim();
            if (first && last) names.push(`${first} ${last}`, `${last}, ${first}`);
            if (last) names.push(...["Frau", "Herr", "Herrn"].map(prefix => `${prefix} ${name.title ? `${name.title} ` : ""}${last}`), last.length >= 4 ? last : "");
            names.push(contact.email, contact.phone, contact.mobile);
        });
        const company = app.company ?? {};
        const address = company.address?.data ?? company.address ?? {};
        names.push(company.email, company.phone);
        value = PersonalDataFilter.removeExact(value, names, PersonalDataFilter.REMOVED);
        value = PersonalDataFilter.removeExact(value, [PersonalDataFilter.streetLine(address), [address.zip, address.city].filter(Boolean).join(" ")], PersonalDataFilter.REMOVED);
        return PersonalDataFilter.generic(value, { lines: false });
    }

    /** Straße und Hausnummer aus einer Anschrift (AddressModel.data: street, houseNumber). */
    static streetLine(address) {
        const street = typeof address?.street === "string" ? address.street : address?.street?.name;
        return [street, address?.houseNumber ?? address?.street?.houseNumber].filter(Boolean).join(" ");
    }

    /** Allgemeine Muster: E-Mail, Internetadresse, IBAN, Telefon, Straße mit Nummer, PLZ mit Ort; optional Zeilen. */
    static generic(text, { lines = true } = {}) {
        let value = String(text ?? "");
        if (lines) value = value.replace(PersonalDataFilter.LINE_LABELS, "");
        value = value
            .replace(PersonalDataFilter.EMAIL, PersonalDataFilter.REMOVED)
            .replace(PersonalDataFilter.URL, PersonalDataFilter.REMOVED)
            .replace(PersonalDataFilter.IBAN, PersonalDataFilter.REMOVED)
            .replace(PersonalDataFilter.STREET, PersonalDataFilter.REMOVED)
            .replace(PersonalDataFilter.STREET_SPLIT, PersonalDataFilter.REMOVED)
            .replace(PersonalDataFilter.ZIP_CITY, PersonalDataFilter.REMOVED)
            .replace(PersonalDataFilter.PHONE, match => PersonalDataFilter.isPhone(match) ? PersonalDataFilter.REMOVED : match);
        return value
            .replace(/(\[entfernt\][ \t,;·|/-]*){2,}/g, `${PersonalDataFilter.REMOVED} `)
            .split("\n")
            .filter(line => line.replace(/\[entfernt\]/g, "").replace(/[\s,;·|/:-]/g, "") !== "" || !line.includes(PersonalDataFilter.REMOVED))
            .join("\n")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }

    /** Telefonnummer, aber kein Datum und kein Zeitraum (01.02.2020, 03/2019 - 05/2021). */
    static isPhone(match) {
        if (match.replace(/\D/g, "").length < 6) return false;
        if (/\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d{1,2}[./](19|20)\d{2}/.test(match)) return false;
        return true;
    }

    static escape(value) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    /** Genaue Treffer (Groß-/Kleinschreibung egal) ersetzen. */
    static removeExact(text, values, replacement) {
        let result = text;
        [...new Set(values.map(value => String(value ?? "").trim()).filter(value => value.length >= 3))]
            .sort((a, b) => b.length - a.length)
            .forEach(value => {
                const pattern = value.split(/\s+/).map(PersonalDataFilter.escape).join("\\s+");
                result = result.replace(new RegExp(pattern, "gi"), replacement);
            });
        return result;
    }

    /** Einzelne Wörter (z.B. Vorname) nur als ganzes Wort ersetzen. */
    static removeWords(text, words) {
        let result = text;
        words.forEach(word => {
            result = result.replace(new RegExp(`(?<![\\p{L}])${PersonalDataFilter.escape(String(word).trim())}(?![\\p{L}])`, "giu"), PersonalDataFilter.REMOVED);
        });
        return result;
    }
}
