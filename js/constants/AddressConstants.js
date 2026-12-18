import { GlobalUtils } from "../utils/GlobalUtils.js";

export class AddressConstants {
    // Grundwörter für Straßennamen, die direkt an den Namen angehängt werden
    // (z.B. "Bahnhofstraße") oder als eigenständiges Wort folgen (z.B. "Konrad-Adenauer-Allee")
    static STREET_SUFFIXES = [
        'straße', 'strasse', 'str.', 'weg', 'allee', 'gasse', 'ring',
        'platz', 'damm', 'ufer', 'steig', 'steg', 'markt', 'promenade',
        'graben', 'tor', 'chaussee', 'zeile'
    ];

    // Präpositionen für präpositional gebildete Straßennamen ohne Grundwort
    // (z.B. "Am Bahnhof", "Im Feld", "An der Halde")
    static STREET_PREPOSITIONS = [
        'am', 'im', 'an der', 'in der', 'auf der', 'vor dem',
        'hinter dem', 'zum', 'zur', 'beim'
    ];

    // Beginnt eine "Hausnummer" mit vier Ziffern, ist es eine Jahreszahl ("im Jahr 2004"), keine Hausnummer.
    static YEAR_LIKE_REGEX = /^\d{4}/;

    // Hausnummer-Formate laut DIN 5008:
    // 5 | 5a | 5 a | 10-20 | 10 - 20 | 16/18 | 12 // 3 (Wohnungsnr.) | 5a III (Etage, optional)
    static HOUSE_NUMBER_REGEX_SRC =
        '\\d+' +
        '\\s?[a-zA-Z]?' +
        '(?:\\s?[-/]\\s?\\d+\\s?[a-zA-Z]?)?' +
        '(?:\\s?\\/\\/\\s?\\S+)?' +
        '(?:\\s+(?:[IVXLC]+|OG|DG|EG))?';

    // Groß- und kleingeschrieben ("Bahnhofstraße", "Konrad-Adenauer-Allee"; "Am Bahnhof", "am Bahnhof").
    // Ohne i-Flag: mit i passt \\p{Lu} auch auf Kleinbuchstaben - dann wurde aus einem ganzen Satz
    // ("Zum Zeitpunkt des Closings zählen ... TOP 10") eine Straße.
    static bothCases(words) {
        return [...new Set(words.flatMap(word => [word, word.charAt(0).toUpperCase() + word.slice(1)]))]
            .map(GlobalUtils.escapeRegExp).join('|');
    }

    // Variante A: Wort(e) mit Grundwort-Endung, z.B. "Bahnhofstraße", "Konrad-Adenauer-Allee"
    static SUFFIX_STREET_SRC =
        `[\\p{Lu}][\\p{L}]*(?:-[\\p{Lu}][\\p{L}]*)*[-\\s]?` +
        `(?:${AddressConstants.bothCases(AddressConstants.STREET_SUFFIXES)})`;

    // Variante B: Präposition (großgeschrieben, wie im Straßennamen) + höchstens drei großgeschriebene Wörter,
    // z.B. "Am Bahnhof", "Im Feld", "An der Halde" - nicht "am Montag 5" im Fließtext
    static PREPOSITION_STREET_SRC =
        `(?:${AddressConstants.STREET_PREPOSITIONS.map(word => word.charAt(0).toUpperCase() + word.slice(1)).map(GlobalUtils.escapeRegExp).join('|')})` +
        `\\s+[\\p{Lu}][\\p{L}]+(?:\\s[\\p{Lu}][\\p{L}]+){0,2}`;

    // beide Varianten kombiniert, danach zwingend eine Hausnummer
    // match[1] = Suffix-Variante, match[2] = Präpositions-Variante, match[3] = Hausnummer
    static STREET_REGEX = new RegExp(
        `\\b(?:(${AddressConstants.SUFFIX_STREET_SRC})|(${AddressConstants.PREPOSITION_STREET_SRC}))` +
        `\\s+(${AddressConstants.HOUSE_NUMBER_REGEX_SRC})`,
        'gu'
    );
}