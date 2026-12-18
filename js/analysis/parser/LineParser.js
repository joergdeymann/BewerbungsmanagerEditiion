import { ParserConstants } from "../../constants/ParserConstants.js";
import { CompanyConstants } from "../../constants/CompanyConstants.js";
export class LineParser {
    // Patterns bleiben statisch: teuer zu bauen, ändern sich nie pro Zeile
    static TAG_PATTERNS = (() => {
        const escapeRegExp = str => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

        return Object.values(ParserConstants.TAGS)
            .flatMap(tags => tags.map(tag => tag.toLowerCase()))
            .map(tag => [
                tag,
                new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(tag)}(?![\\p{L}\\p{N}])`, 'u')
            ]);
    })();


    constructor(line) {
        this.line = line;
        this.lineLower = line.toLowerCase(); // einmal berechnet, mehrfach genutzt
    }

    getTags() {
        const known = LineParser.TAG_PATTERNS
            .filter(([, pattern]) => pattern.test(this.lineLower))
            .map(([tag]) => tag);
        // Unbekannte Abkürzungen, die der Text selbst erklärt: "Enterprise Information Management (EIM)" -> EIM
        const explained = this.explainedAcronyms().filter(acronym => !known.includes(acronym.toLowerCase()));
        return [...new Set([...known, ...explained])];
    }

    /**
     * Abkürzung in Klammern hinter einem Begriff aus großgeschriebenen Wörtern, deren Anfangsbuchstaben sie bilden
     * ("Enterprise Information Management (EIM)", "Customer Relationship Management (CRM)"). Nur dann - so entstehen
     * keine Zufallstreffer.
     * @returns {string[]} Abkürzungen in ihrer Schreibweise.
     */
    explainedAcronyms() {
        const found = [];
        for (const match of this.line.matchAll(/((?:[\p{Lu}][\p{L}-]*\s+){1,5}[\p{Lu}][\p{L}-]*)\s*\(([A-ZÄÖÜ]{2,6})\)/gu)) {
            const words = match[1].trim().split(/[\s-]+/);
            const acronym = match[2];
            const initials = words.map(word => word.charAt(0).toUpperCase()).join("");
            if (initials.endsWith(acronym)) found.push(acronym);
        }
        return found;
    }

    // Wird eigentlich nicht verwendet daher sollte ich sie inaktiv setzten
    // getPhoneNumbers() {
    //     return [...this.line.matchAll(CompanyConstants.PHONE_PATTERN_G)].map(m => m[0].trim());
    // }

    // getEmails() {
    //     return [...this.line.matchAll(CompanyConstants.EMAIL_PATTERN_G)].map(m => m[0].trim());
    // }
}