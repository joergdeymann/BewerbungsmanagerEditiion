export class ContactConstants {

    // Anrede (inkl. Dativ "Herrn") mit dem Rest der Zeile als Namens-/Datenteil.
    static SALUTATION_START_REGEX = /\b(Herr|Frau)(?:n)?\.?\s+(.+)$/u;

    // Akademische Titel, die zwischen Anrede und Namen stehen können.
    static TITLE_REGEX = /^(?:Prof\.?\s*Dr\.?|Prof\.?|Dr\.?(?:\s*med\.?)?|Dipl\.-[\p{L}-]+|Dipl\.?|Ing\.?|MBA|M\.Sc\.?|B\.Sc\.?|lic\.?)$/u;

    // Ein Namensbestandteil: großgeschriebenes Wort mit optionalem Bindestrich/Punkt.
    static NAME_TOKEN_REGEX = /^[\p{Lu}][\p{L}\p{N}'’-]*$/u;

    // Ansprechpartner ohne Anrede: Der Name muss direkt hinter einem Auslöser stehen
    // ("Ihr Ansprechpartner: Max Mustermann", "Ihre Ansprechpartnerin ist Erika Beispiel", "Kontakt: ...").
    // Gruppe 1 ist der Text hinter dem Auslöser (leer, wenn der Name in der nächsten Zeile steht).
    /** Persönliche Einladung nach einem Namen ("bei mir melden", "melde dich gerne bei mir", "ich freue mich auf ..."). */
    static INVITE_REGEX = /\b(bei mir (?:melden|gerne melden)|melde dich|melden sie sich|meldet euch|schreib mir|schreiben sie mir|frag(?:e|t)? mich|ich freue mich auf (?:deine|ihre|eure)|ich bin (?:deine|ihre) ansprechpartner(?:in)?|kontakt aufnehmen)\b/i;
    static INVITE_LOOKAHEAD = 4;

    static TRIGGER_REGEX = /(?:^|[^\p{L}])(?:Ihr(?:e|en)?\s+)?(?:Ansprechpartner(?:in)?|Kontaktperson|Kontakt)(?![\p{L}])(?:\s+(?:ist|lautet|bei\s+uns|im\s+Haus))?\s*(?::|[-–—]|\bist\b)?\s*(.*)$/u;

    // Der Auslöser steht allein in der Zeile (der Name folgt in der nächsten Zeile).
    static TRIGGER_ALONE_REGEX = /^(?:Ihr(?:e|en)?\s+)?(?:Ansprechpartner(?:in)?|Kontaktperson|Kontakt)\s*:?$/iu;

    // Strenger Namensbestandteil ohne Anrede: Großbuchstabe, dann nur Kleinbuchstaben (auch mit Bindestrich).
    // Verwirft Großschreibung (MAX), Ziffern (M2M) und Wortreste.
    static STRICT_NAME_REGEX = /^\p{Lu}\p{Ll}+(?:[-'’]\p{Lu}?\p{Ll}+)*$/u;

    // Wörter, die kein Name sind (kleingeschrieben): Abteilungen, Beschriftungen, Rechtsformen, Anreden.
    // Vor dem Namen hinter dem Auslöser: "(#gerneperdu)", "#perdu" - wird übersprungen
    static LEADING_TAGS_REGEX = /^(?:\s*(?:\([^)]{0,40}\)|#[\p{L}\d_-]+))+\s*/u;
    // Ansprache per Du ("#gerneperdu", "gerne per Du", "wir duzen uns") - im Kontaktblock
    static DU_REGEX = /#\s?(?:gerne)?per\s?du\b|#duzen|\bgerne per du\b|\bper du\b|\bwir duzen\b|\bdu-kultur\b/iu;
    // E-Mail mit Vor- und Nachname ("jochen.vos@olb.de") -> Ansprechpartner, wenn sonst keiner erkannt ist
    static NAME_EMAIL_REGEX = /\b([a-zäöüß]{2,20})[._-]([a-zäöüß]{2,30})@[a-z0-9.-]+\.[a-z]{2,}\b/iu;
    static GENERIC_EMAIL_NAMES = ["info", "jobs", "job", "karriere", "career", "careers", "bewerbung", "bewerbungen", "hr", "personal", "recruiting", "kontakt", "contact", "mail", "service", "office", "team", "no", "noreply", "talent", "apply"];

    static NAME_STOP_WORDS = [
        "personalabteilung", "personal", "personalleitung", "recruiting", "recruitment", "bewerbermanagement", "human", "resources",
        "team", "abteilung", "zentrale", "empfang", "info", "kontakt", "ansprechpartner", "ansprechpartnerin", "bewerbung",
        "bewerbungen", "karriere", "service", "support", "vertrieb", "einkauf", "geschäftsführung", "geschäftsführer",
        "unternehmen", "firma", "telefon", "telefonnummer", "tel", "mobil", "fax", "mail", "email", "homepage", "website",
        "impressum", "datenschutz", "gmbh", "mbh", "ag", "kg", "ug", "ohg", "gbr", "co", "herr", "frau", "hr", "ceo", "cto"
    ];

    // Beschriftung einer Kontaktzeile ("E-Mail: ...", "Tel.: ..."): keine Position.
    static ROLE_LABEL_REGEX = /^\s*(?:e-?mail|mail|telefon|tel\.?|mobil|phone|fax|durchwahl)\b\s*[:.]/iu;

    // Harte Obergrenze fuer die Suche nach dem Namen (verhindert, dass der
    // Kontaktblock den gesamten restlichen Text einsammelt).
    static CONTACT_BLOCK_SIZE = 25;

    // Anzahl Zeilen, die nach einer Leerzeile noch zum Kontaktblock gezaehlt
    // werden (Anzeigen trennen Kontaktbloecke haeufig mit Leerzeilen).
    static CONTACT_TAIL_SIZE = 4;

    // Zeilen, die den Kontaktblock sicher beenden (Abschnittsueberschriften,
    // Firmenprofil, Bewerbungsablauf).
    static CONTACT_BLOCK_STOP_REGEX = /^(?:über uns|ueber uns|ihre vorteile|vorteile|warum wir|wer wir sind|bewerbung|bewerbungsformular|so bewerben|ihr ansprechpartner|ansprechpartner:?|kontakt:?|im detail|fazit|aufgaben|anforderungen|qualifikationen|benefits|über euch|euer team)\b/iu;

    // Beschriftungen, die eine Kontaktzeile eindeutig machen. Zugehoerige Werte
    // werden bevorzugt, wenn eine E-Mail oder Telefonnummer mehrfach vorkommt.
    static CONTACT_LABEL_REGEX = /(?:e-?mail|mail|telefon|tel\.?|mobil|phone|fax|kontakt|durchwahl)/iu;

    // Anrede-Normalisierung (Dativ -> Nominativ).
    static SALUTATION_MAP = {
        herr: "Herr",
        frau: "Frau"
    };

    // Eine Rollen-/Positionszeile ist kurz und enthält weder Ziffern noch URL/Rechtsform.
    static ROLE_MAX_LENGTH = 60;

    static LEGAL_FORM_HINT = /\b(gmbh|ohg|kg|ag|ug|gbr|ltd|inc|e\.?\s?v\.?)\b/i;
}
