/**
 * Einsortieren der Absätze einer Anzeige in die Gruppen (js/analysis/parser/SectionSorter.js):
 *   A Jobvorstellung (intro)   B Aufgaben (tasks)          C Firmenbeschreibung (companyInformation)
 *   D Muss-Anforderungen       E Wünschenswert             H Persönlich   (alle drei: qualifications)
 *   F Benefits (benefits)      G Sonstiges (other, z. B. Vergütung/Tarif)
 * Überschriften legen den Abschnitt fest; Fließtext, der darin nicht passt, wird nach Punkten umsortiert.
 */
export class SectionSortConstants {
    /** Ab so vielen Wörtern ist eine Zeile Fließtext (keine Aufzählung). */
    static PROSE_MIN_WORDS = 14;

    // Hinweise je Gruppe (Kleinschreibung, Teil des Textes). Jeder Treffer zählt einen Punkt (Gewicht).
    static CUES = {
        intro: [
            [/^als\s+\S+(?!.*\b(?:wir|unser\w*)\b)/, 4],       // "Als Softwareentwickler (m/w/d) entwickelst du ..." (nicht "Als IoT Pioniere entwickeln wir ...")
            [/\b(?:du|dich|dir|dein\w*|sie erwartet|ihre rolle|deine rolle)\b/, 1],
            [/\b(?:stelle|position|rolle|team|bereich|abteilung|projekt\w*|aufgaben?)\b/, 1],
            [/\b(?:genau daran arbeiten|gemeinsam|freiraum|mitgestalten|verstärkung|suchen wir|wir suchen)\b/, 2],
            [/\b(?:software|entwicklung|technolog\w*|architektur|kunden|produkte?)\b/, 1]
        ],
        companyInformation: [
            [/\b(?:wir sind|unser unternehmen|das unternehmen|gegründet|seit \d{4}|mitarbeitende|mitarbeiter(?:innen)?|beschäftigte|standorte?|marktführer|familienunternehmen|konzern|tochter\w*|niederlassung\w*|umsatz|jahrhundert)\b/, 2],
            [/\b(?:bank|versicherung|hersteller|dienstleister|anbieter)\b/, 1],
            // "... entwickeln wir mit über 40 Kollegen*innen", "Unsere Kompetenz liegt", "Aktuell sind weltweit über 750.000 Geräte"
            [/\b(?:(?:entwickeln|bieten|betreiben|vernetzen|beraten|begleiten|betreuen|liefern|sind) wir|unsere (?:kompetenz|kunden|lösungen|produkte|erfahrung)|kolleg\w*|weltweit|pionier\w*|marken?|kundinnen und kunden|geschäftsfeld\w*|gehört (?:die|der|das|zur|zum)|bankengruppe\w*|unternehmensgruppe)\b/, 2]
        ],
        other: [
            [/\b(?:vergütung|eingruppierung|tarifgruppe|entgeltgruppe|gehaltsgruppe|außertariflich\w*|at-bereich|tarifbereich|gehälter|gehaltsband|gehaltsspanne|bruttojahresgehalt|jahresgehalt|bezahlung)\b/, 4],
            [/\b(?:bewerbung(?:sunterlagen)?|bewirb dich|bewerben sie sich|ansprechpartner\w*|chancengleichheit|schwerbehindert\w*|diversity|vielfalt)\b/, 2]
        ],
        qualifications: [
            [/^(?:du hast|du bist|du bringst|du verfügst|sie haben|sie sind|sie bringen|sie verfügen|ihr|dein|abgeschlossen\w*|fundierte?|erste|mehrjährige|gute|sehr gute|sichere?|ausgeprägte?|kenntnisse|erfahrung|studium|ausbildung|neugier|bereitschaft|führerschein)\b/, 3],
            [/\b(?:kenntnisse|erfahrung|abschluss|studium|ausbildung|qualifikation|deutsch|englisch|sprachkenntnisse|niveau [abc][12]|führerschein|bereitschaft|lernbereitschaft)\b/, 2]
        ],
        tasks: [
            [/^(?:du |sie )?(?:entwickelst|entwickeln|betreust|betreuen|verantwortest|verantworten|planst|planen|übernimmst|übernehmen|unterstützt|unterstützen|gestaltest|gestalten|arbeitest|arbeiten|analysierst|analysieren|konzipierst|konzipieren|koordinierst|koordinieren|steuerst|steuern|führst|führen)\b/, 3],
            [/\b(?:entwicklung von|betreuung|konzeption|umsetzung|pflege|wartung|weiterentwicklung|implementierung|analyse|dokumentation)\b/, 1]
        ]
    };

    /** Neue Abschnitte per Überschrift (zusätzlich zu ParserConstants.SECTION_HEADLINES). */
    static HEADINGS = [
        { name: "intro", titles: ["über die stelle", "über die rolle", "zur stelle", "die stelle", "deine rolle", "ihre rolle", "die rolle", "zur position", "die position", "worum es geht", "about the role", "the role", "deine neue rolle", "ihre neue rolle"] },
        { name: "other", titles: ["deine vergütung", "ihre vergütung", "vergütung", "dein gehalt", "ihr gehalt", "gehalt", "bezahlung", "salary", "compensation", "sonstiges", "weitere informationen", "hinweise", "gut zu wissen", "noch fragen", "fragen?", "kontakt und bewerbung", "so bewirbst du dich", "so bewerben sie sich", "bewerbungsprozess", "dein weg zu uns", "ihr weg zu uns"] }
    ];

    /** Tarif / Eingruppierung ("Tarifgruppe 6 bis außertariflich", "Entgeltgruppe E 11 TV-L", "TVöD"). */
    static TARIFF_REGEX = /\b(?:(?:tarif|entgelt|gehalts|vergütungs)gruppe\s*[a-z]?\s?\d+[a-z]?(?:\s*(?:bis|-|–)\s*(?:[a-z]?\s?\d+[a-z]?|außertariflich|at))?(?:\s*(?:tvöd|tv-l|tv-v|tv-h|tv-ärzte))?|(?:tvöd|tv-l|tv-v|tv-h)(?:[-\s]\w+)?\s*(?:e|eg|entgeltgruppe)?\s*\d+|bankentarif\w*|außertarifliche vergütung)\b/i;
}
