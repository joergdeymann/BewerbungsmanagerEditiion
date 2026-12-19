import { IndustryConstants } from "../../constants/IndustryConstants.js";
import { ParserConstants } from "../../constants/ParserConstants.js";

/**
 * Erkennt eine Branchenangabe ohne Label: eine kurze Zeile, die ein Stichwort aus
 * IndustryConstants.INDUSTRIES enthaelt (z. B. "IT-Dienstleistungen und IT-Beratung").
 */
export class IndustryExtractor {
    /** Zeilen bis zu so vielen Wörtern werden wie geschrieben übernommen ("IT-Dienstleistungen und IT-Beratung"). */
    static LINE_AS_IS_WORDS = 5;
    static MAX_WORDS = 7;
    static MAX_CHARS = 60;

    /**
     * @param {string[]} lines Zeilen der Firmenabschnitte.
     */
    constructor(lines) {
        this.lines = lines ?? [];
    }

    /**
     * @returns {string} Text der ersten passenden Zeile oder "".
     */
    extractIndustry() {
        const line = this.lines.map(item => item.trim()).find(item => this.isCandidate(item) && IndustryConstants.match(item));
        // Lange Zeile (Werbespruch, Überschrift): die Bezeichnung der Branche statt der Zeile
        if (line) return line.split(/\s+/).length > IndustryExtractor.LINE_AS_IS_WORDS ? IndustryConstants.label(IndustryConstants.match(line)) : line;
        // Sonst eindeutige Fachbegriffe im Text ("Distributor für professionelle Bühnenbeleuchtung")
        return IndustryConstants.label(IndustryConstants.matchStrong(this.lines));
    }

    /**
     * Kurze Zeile ohne Satzende; keine Stellenbezeichnung, keine Anrede und keine URL.
     * @param {string} line Zu pruefende Zeile.
     * @returns {boolean} true, wenn die Zeile eine Branchenangabe sein kann.
     */
    isCandidate(line) {
        if (!line || line.length > IndustryExtractor.MAX_CHARS) return false;
        if (line.split(/\s+/).length > IndustryExtractor.MAX_WORDS) return false;
        if (/[.!?:]$/.test(line) || /^https?:|^www\./i.test(line)) return false;
        if (/^(du|sie|wir|ihr|ich)\s/i.test(line)) return false;
        // Angaben mit Bezeichnung ("Handelsregister: HRB ...", "Telefon: ...") und Pflichtangaben des Impressums
        if (line.includes(":") || /handelsregister|registergericht|amtsgericht|ust-?id|steuernummer|geschäftsführ|vertretungsberechtigt/i.test(line)) return false;
        // Adressen ("Industriestraße 5", "33106 Paderborn")
        if (/(stra(ß|ss)e|str\.|weg|platz|allee|gasse|ring|damm|ufer)\s*\d/i.test(line) || /\b\d{4,5}\s+\p{Lu}/u.test(line) || /\s\d{1,4}\s?[a-z]?$/i.test(line)) return false;
        // Werbesprüche und Überschriften: "Wenn Architektur und Licht verschmelzen", "Wie wir arbeiten"
        if (/^(wenn|wie|was|warum|weil|dass|ob|wo|wer|mit|für|so|hier|jetzt|unsere?|deine?|ihre?|euer|mehr|alles|gemeinsam|willkommen)\b/i.test(line)) return false;

        return !ParserConstants.JOB_TITLE_HINTS.some(pattern => pattern.test(line));
    }
}
