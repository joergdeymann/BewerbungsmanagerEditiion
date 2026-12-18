/**
 * Punkte für Firmenname und Adresse (js/analysis/scoring/CompanyScorer.js). Höher = sicherer.
 * Zum Feinabstimmen an echten Seiten (Adminbereich → Verbesserungen, testdata/jobboards).
 */
export class ScoringConstants {
    // LinkedIn: Überschrift des Firmenkastens und Zeile mit dem Namen in den Einblicken
    static BOX_HEADING_REGEX = /^über (?:dieses|das) unternehmen$/i;
    static BOX_FOLLOW_REGEX = /^(?:folgen|[\d.]+\s+follower(?::innen)?)$/i;
    static INSIGHTS_NAME_REGEX = /^einstellungsanalysen von (.+?) freischalten$/i;

    static POINTS = {
        structured: 12,   // Stellendaten der Seite (schema.org JobPosting, Arbeitsagentur)
        impressum: 4,     // Fund auf einer Impressum-Seite
        legalForm: 3,     // Name mit Rechtsform (je Seite einmal)
        ownLine: 3,       // Name steht allein in einer Zeile
        header: 3,        // ... und das in den ersten Zeilen einer Seite (Kopf der Anzeige)
        extractor: 2,     // bisherige Texterkennung (CompanyExtractor)
        perPage: 2,       // je Seite, auf der der Name / die Adresse vorkommt (höchstens MAX_PAGES_COUNTED)
        zipCity: 3,       // PLZ und Ort in einer Zeile
        withStreet: 2,    // ... mit Straße und Hausnummer in derselben oder der Zeile davor
        box: 10,          // LinkedIn-Kasten "Über dieses Unternehmen": Name direkt darunter (vor "Folgen")
        insights: 6,      // LinkedIn "Einstellungsanalysen von <Name> freischalten"
        tooLong: -4,      // Name mit mehr als NAME_LONG_WORDS Wörtern
        genericStart: -6  // Name beginnt mit einem allgemeinen Wort ("Karriere", "Einstellungsanalysen" ...)
    };

    static MAX_PAGES_COUNTED = 4;
    static HEADER_LINE_MAX = 3;
    static NAME_MAX_WORDS = 6;
    static NAME_LONG_WORDS = 5;
    static NAME_MAX_CHARS = 80;
    // Ein längerer Name, der mit dem besten endet ("Oldenburgische Landesbank AG" zu "Landesbank AG"), gewinnt,
    // wenn er mindestens diesen Anteil der Punkte hat.
    static LONGER_SHARE = 0.6;

    /** Vor dem Firmennamen endet er an diesen Wörtern ("Einstellungsanalysen von Oldenburgische Landesbank AG"). */
    static NAME_STOP_WORDS = new Set(["von", "vom", "bei", "beim", "mit", "zu", "zur", "zum", "über", "durch", "als", "an", "am", "in", "im", "auf", "aus", "seit", "nach", "ist", "sind", "wird", "wir", "sie", "die", "das"]);
    /** Erlaubt innerhalb eines Namens ("Bank für Sozialwirtschaft AG", "Müller & Söhne GmbH", "GmbH & Co. KG"). */
    static NAME_CONNECTORS = new Set(["und", "&", "für", "der", "des", "+"]);
    /** Allgemeine Wörter, mit denen kein Firmenname beginnt. */
    static GENERIC_FIRST_WORDS = new Set(["karriere", "jobs", "job", "stellenangebote", "stellenangebot", "stellenanzeige", "einstellungsanalysen", "arbeitgeber", "arbeitgeberin", "unternehmen", "über", "impressum", "kontakt", "bewerbung", "willkommen", "home", "startseite", "firma", "firmenname", "anbieter", "betreiber", "herausgeber", "verantwortlich", "copyright", "©"]);

    /** Straße im Adressblock ohne Grundwort: bis zu drei großgeschriebene Wörter + Hausnummer ("Stau 15/17"). */
    static BLOCK_STREET_REGEX = /^([\p{Lu}][\p{L}.\-]*(?:\s[\p{Lu}][\p{L}.\-]*){0,2})\s+(\d{1,4}\s?[a-zA-Z]?(?:\s?[-/]\s?\d{1,4}\s?[a-zA-Z]?)?)$/u;
    /** LinkedIn: Hausnummer vor dem Straßennamen, oft ohne Leerzeichen ("15/17Stau"). */
    static NUMBER_FIRST_STREET_REGEX = /^(\d{1,4}\s?[a-zA-Z]?(?:\s?[-/]\s?\d{1,4}\s?[a-zA-Z]?)?)\s*([\p{Lu}][\p{L}.\-]*(?:\s[\p{Lu}][\p{L}.\-]*){0,2})$/u;
    static STREET_MAX_WORDS = 5;
    static NOT_STREET_WORDS = new Set(["postfach", "telefon", "tel", "fax", "mobil", "raum", "gebäude", "etage", "haus", "zimmer", "vorstand", "hrb", "hra", "ust", "seite", "top", "platz"]);

    static IMPRESSUM_URL_REGEX = /impressum|imprint|legal-notice|rechtliche/i;
}
