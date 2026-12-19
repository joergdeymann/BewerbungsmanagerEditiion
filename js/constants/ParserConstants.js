import { SectionSortConstants } from "./SectionSortConstants.js";
import { ProfessionConstants } from "./ProfessionConstants.js";
/*
 * ParserConfig
 * ------------
 * Einzige Quelle für alle Text-Erkennungsregeln des Bewerbungs-Parsers.
 * Sowohl JobTextAnalyzer (Regex-basierte Einzelfelder) als auch
 * SectionParser (Überschriften-basierte Blöcke) lesen von hier -
 * eine Änderung an einem Begriff wirkt sich damit automatisch auf
 * beide aus.
 *
 * Aufbau einer Section-Definition:
 *   name       - Zielfeld, in das der gefundene Block einsortiert wird
 *                (mehrere Überschriften dürfen auf dasselbe Ziel zeigen,
 *                 siehe z.B. "companyInformation")
 *   titles     - Überschrift matched, wenn die Zeile GENAU einem Eintrag
 *                entspricht ODER mit ihm beginnt ("startsWith")
 *   allOf      - Liste von Begriffs-Gruppen; die Überschrift matched,
 *                wenn ALLE Begriffe einer Gruppe irgendwo in der
 *                Überschrift vorkommen (UND-Verknüpfung), z.B.
 *                ["erforderlich", "qualifikation"]
 *   multiple   - true (Default): kommt der Abschnitt mehrfach vor,
 *                werden alle Vorkommen zusammengehängt statt sich
 *                gegenseitig zu überschreiben
 */
export class ParserConstants {

    // Kopfzeilen am Seitenanfang (Firma, Titel, Ort), die vor der ersten Ueberschrift stehen.
    static HEADER_LINES = 12;

    static INVISIBLE_CHARS_REGEX =
        /[\u0000-\u0009\u000B-\u000C\u000E-\u001F\u007F-\u009F\p{Cf}]/gu;

    static BULLET_PREFIX_REGEX =
        /^[•●•✓✔\-–—]\s*/;

    static IGNORE_DOUBLE_LINE_MARKERS = {
        allOf: ["&","weitere kontakte","folgen"]
    }


    // Zeilen mit einer Zahl von Bewerbern/Kandidaten ("11 Bewerber:innen", "über 100 Bewerbungen", "25 Kandidat*innen")
    // sind Statistik der Jobbörse, nie Teil der Anzeige.
    static APPLICANT_COUNT_REGEX = /\b\d+\+?\s+(?:weitere\s+)?(?:bewerber(?::|\*|_|\/)?(?:innen)?|bewerbungen|kandidat(?::|\*|_|\/)?(?:innen)?|applicants?|candidates?)\b/i;

    static IGNORE_LINE_MARKERS = {
        anyOf: [
            // Werbung / LinkedIn-Premium-Rauschen
            "premium",
            "und vieles mehr zugreifen",
            "vieles mehr zugreifen",
            "kostenlose probeversion",
            "1-monatige kostenlose probeversion",
            "einfach kündbar",
            "sie erhalten 7 tage vor ablauf",
            "schnellere jobsuche mit premium",
            "auf unternehmenseinblicke",
            "premium für 0 € testen",
            "und zahlreiche weitere mitglieder nutzen premium",

            // Bewerbungs-Button-Umfeld
            "geklickt",
            "vom arbeitgeber gesponsert",
            "außerhalb von linkedin verwaltete antworten",
            "kandidat:innen haben auf",
            // LinkedIn: "Heben Sie sich von Ihren Mitbewerber:innen ab", "Seien Sie den Mitbewerber:innen einen Schritt voraus"
            "mitbewerber:innen",
            "ihr profil und lebenslauf",
            "lebenslauf erfüllen",
            // Vergleich mit anderen Bewerbern (LinkedIn): "Sehen Sie, wie Sie im Vergleich zu 11 Bewerber:innen abschneiden ..."
            "bewerber:innen abschneiden",
            "wahrscheinlichkeit höher ist, dass sie eine rückmeldung",

            // Eignungs-/Matching-Anzeige
            "ihr profil und lebenslauf erfüllen",
            "scheinen gut zu den",
            "details zur eignung anzeigen",
            "beta",
            "haben ihnen diese informationen weitergeholfen?",
            "erhalten sie exklusive einblicke für bewerber:innen",
            "es gibt qualifikationen, die wahrscheinlich",

            // Buttons
            "show less",
            "show more",

            // Quelle
            "linkedin",
            "verwaltete antworten",
            "mit ki ihre eignunge ermitteln",
            "follower",
            "auf linkedin",
            "folgen dieser Seite",

            // LinkedIn-Einblicke (Diagramme, Bewerberstatistik)
            "chart with",
            "the chart has",
            "end of interactive chart",
            "data ranges from",
            "von bewerber:innen",
            "von bewerbern",
            "haben folgenden abschluss",
            "haben folgende karrierestufe",
            "haben folgende berufserfahrung",
            // LinkedIn-Premium-Einblicke: "Einstellungsanalysen von VRG GmbH freischalten",
            // "Bewerber:innen mit Karrierestufe Berufseinsteiger"
            "einstellungsanalysen",
            "mit karrierestufe",
            "assoziierte mitglieder",
        ],

        allOf: [
            ["mehr als", "personen haben"]
        ],

        line: [
            // Reste der LinkedIn-Zeile "Ihr Profil und Lebenslauf erfüllen die erforderlichen Qualifikationen."
            "erfüllen",
            // LinkedIn-Eignung und Personalteam: "erfüllen manche" / "erforderliche Qualifikationen",
            // "Personen, die Sie kontaktieren können", "Lernen Sie das Personalteam kennen", "Jobinserent:in"
            "erfüllen manche",
            "fehlen bestimmte",
            "in ihrem profil und lebenslauf",
            "erfüllen alle",
            "erfüllen die meisten",
            "erforderliche qualifikationen",
            "personen, die sie kontaktieren können",
            "lernen sie das personalteam kennen",
            "jobinserent:in",
            "noch keine insights zu antworten verfügbar",
            "einfach bewerben",
            "details zum jobangebot",
            "die erforderlichen qualifikationen",
            "die erforderlichen qualifikationen.",
            "bewerben",
            "speichern",
            "nachricht",
            "info",
            "start",
            "beiträge",
            "jobs",
            "personen",
            "übersicht",
            "chart",
        ]

    };


    // Statistik der Jobbörse: Zeile nur mit Prozentzahl ("26%"); die kurze Beschriftung direkt danach
    // ("Personalentwicklung") gehört dazu und entfällt mit (höchstens PERCENT_LABEL_WORDS Wörter, ohne Satzzeichen).
    static PERCENT_LINE_REGEX = /^[<>~≈]?\s*\d{1,3}(?:[.,]\d+)?\s?%$/u;
    static PERCENT_LABEL_WORDS = 3;

    // Aufforderung zur Bewerbung am Ende der Anzeige - kein Inhalt (Benefits, Aufgaben, Anforderungen, Sonstiges).
    // Links zerlegen den Satz oft in Stücke: "Bewirb" / "dich und lerne uns kennen!" / "Noch mehr Infos findest du ->" / "hier"
    static CALL_TO_ACTION_REGEX = new RegExp([
        "^(?:neugierig|interessiert|interesse geweckt|haben wir (?:dein|ihr) interesse geweckt|lust bekommen|klingt (?:gut|spannend)|bist du dabei|überzeugt|bereit)\\s*[?!.]*$",
        // "Neugierig? Besuche uns auf ->" / "kununu" / "und schaue dir an, was unsere Mitarbeitenden über uns sagen!"
        "^neugierig\\?",
        "^.{0,60}\\b(?:bist du|sind sie) dabei\\?\\s*$",
        "^(?:besuche|besuchen sie) uns auf\\b",
        "^(?:kununu|xing|linkedin|instagram|facebook|youtube)\\s*[.!]?$",
        "was unsere mitarbeitenden über uns sagen",
        // "... Dann freuen wir uns darauf, dich kennenzulernen!" / "Wir freuen uns auf deine Bewerbung!"
        "\\b(?:dann )?freuen wir uns (?:darauf|auf (?:deine|ihre|dich|sie))",
        "^wir freuen uns auf (?:deine|ihre) bewerbung",
        "^(?:jetzt\\s+)?bewirb(?:\\s+dich)?(?:\\s+jetzt)?\\s*[!.]*$",
        "^(?:jetzt\\s+)?bewerben\\s*[!.]*$",
        // Knöpfe der Karriereseiten: "Auf diese Stelle bewerben", "Jetzt auf diese Stelle bewerben", "Zur Bewerbung"
        "^(?:jetzt\\s+)?(?:auf diese|für diese) (?:stelle|position|anzeige|job) bewerben\\s*[!.]*$",
        "^(?:zur bewerbung|zum bewerbungsformular|bewerbung starten|online bewerben|jetzt online bewerben)\\s*[!.]*$",
        "^(?:dich|sie)\\s+und\\s+lern(?:e|en sie)\\s+uns\\s+kennen",
        "^(?:noch\\s+)?mehr\\s+infos?(?:rmationen)?\\s+(?:findest du|finden sie|gibt es)",
        "^hier\\s*[.!]?$",
        "^(?:->|→|»)\\s*$",
        "\\s(?:->|→)\\s*$"
    ].join("|"), "iu");

    // "Was dich erwartet" heißt mal Aufgaben, mal Angebot: steht die Überschrift nach Aufgaben oder Anforderungen,
    // ist es das Angebot (Benefits). VRG: "Deine Aufgaben" / "Dein Profil" / "Was dich erwartet: Moderner Tech-Stack ..."
    static OFFER_OR_TASK_TITLES = ["was dich erwartet", "was sie erwartet", "was erwartet dich", "was erwartet sie", "das erwartet dich", "das erwartet sie", "dich erwartet", "sie erwartet"];

    // Rechtliche Links im Firmentext (LinkedIn-Info): "Impressum: https://...", "Unsere Datenschutzerklärung finden Sie hier: ..."
    static LEGAL_LINK_REGEX = /^(?:impressum|datenschutz|unsere datenschutzerklärung|datenschutzerklärung|datenschutzhinweise)\b.*(?:https?:\/\/|www\.)/iu;
    // Trennzeile ("--", "———")
    static SEPARATOR_LINE_REGEX = /^[-–—_=*~]{2,}$/u;

    // Zeilen in Anforderungen/Aufgaben, die eigentlich Benefits sind ("Benefits darüber hinaus: Hansefit, ...").
    static BENEFIT_LINE_REGEX = /^(?:benefits?|vorteile|zusatzleistungen|extras|goodies|wir bieten|unser angebot|das bieten wir|darüber hinaus bieten wir)\b/iu;
    static BENEFIT_LINE_MIN_TAGS = 2;

    static IGNORE_SECTIONS = {
        anyOf: [
            "ähnliche job",
            "weitere job",
        ]
    };


    static SECTION_HEADLINES = [
        {
            name: "tasks",

            titles: [
                "dein aufgabengebiet",
                "deine aufgaben",
                "ihre aufgaben",
                "das erwartet dich",
                "aufgabenbereich",
                "darauf kannst du dich freuen",
                "das erwartet sie",
                "was sie erwartet",
                "was dich erwartet",
                "ihr aufgabengebiet",
                "ihre tätigkeiten",
                "deine tätigkeiten",
                "ihr aufgabenbereich",
                "dein aufgabenbereich",
                "ihre hauptaufgaben",
                "deine hauptaufgaben",
                "tätigkeitsbeschreibung",
                "aufgabenbeschreibung",
                "ihre verantwortung",
                "deine verantwortung",
                "das sind ihre aufgaben",
                "das sind deine aufgaben",
                "das machst du",
                "was du bei uns machst",
                "was sie bei uns tun"
            ]
        },

        {
            name: "qualifications",

            titles: [
                "womit du uns überzeugst",
                "dein profil",
                "ihr profil",
                "anforderungen",
                "qualifikationen",
                "das bringst du mit",
                "das bringen sie mit",
                "das ist dein erfolgsrezept",
                "was sie mitbringen",
                "was du mitbringst",
                "das solltest du mitbringen",
                "das sollten sie mitbringen",
                "voraussetzungen",
                "ihre qualifikation",
                "deine qualifikation",
                "anforderungsprofil",
                "wir erwarten",
                "was wir erwarten",
                "was wir von ihnen erwarten",
                "was wir von dir erwarten",
                "ihre kompetenzen",
                "deine kompetenzen",
                "ihre stärken",
                "deine stärken",
                "damit überzeugen sie uns",
                "damit überzeugst du uns"
            ],

            // Direkt benannte Erforderlich-/Wunsch-Überschriften landen ebenfalls
            // im selben Rohblock - die Feinsortierung übernimmt danach
            // QUALIFICATION_SUBFILTERS (Punkt g).
            allOf: [
                ["erforderlich", "qualifikation"],
                ["qualifikation", "wahrscheinlich"]
            ]
        },

        {
            name: "benefits",

            titles: [
                "im focus",
                "im fokus",
                "deine vorteile bei uns",
                "wir bieten",
                "was wir bieten",
                "das bieten wir",
                "deine benefits",
                "unsere benefits",
                "was wir dir bieten",
                "was wir ihnen bieten",
                "wir bieten ihnen",
                "wir bieten dir",
                "unser angebot",
                "unser angebot an sie",
                "unser angebot an dich",
                "ihre vorteile",
                "deine vorteile",
                "ihre benefits",
                "das bieten wir ihnen",
                "das bieten wir dir",
                "darauf können sie sich freuen"
            ]
        },

        {
            name: "weiterbildung",

            titles: [
                "programme",
                "berufliche weiterentwicklung"
            ]
        },

        {
            name: "companyInformation",

            titles: [
                "übersicht",
                "über dieses unternehmen",
                "über uns",
                "über die firma",
                "was wir machen",
                "unternehmen",
                "social impact",
                "wofür wir stehen",
                "über das unternehmen",
                "wer wir sind",
                "wir sind",
                "stellenbeschreibung",
                "unternehmensversprechen",
                // Firmenvorstellung - jede Firma nennt sie anders
                "wir über uns",
                "über unser unternehmen",
                "über den arbeitgeber",
                "unser unternehmen",
                "das unternehmen",
                "die firma",
                "firmenprofil",
                "unternehmensprofil",
                "arbeitgeberprofil",
                "firmenporträt",
                "unternehmensporträt",
                "porträt",
                "kurzporträt",
                "firmenvorstellung",
                "unternehmensvorstellung",
                "firmenbeschreibung",
                "unternehmensbeschreibung",
                "wir stellen uns vor",
                "das sind wir",
                // Personio u.a.: "Warum wir?" - Selbstbeschreibung der Firma (was sie ausmacht)
                "warum wir",
                "warum wir?",
                "warum zu uns",
                "warum uns",
                "wer sind wir",
                "ihr neuer arbeitgeber",
                "dein neuer arbeitgeber",
                "ihr arbeitgeber",
                "dein arbeitgeber",
                "unsere geschichte",
                "unsere mission",
                "unsere vision",
                "who we are",
                "about us",
                "about the company",
                "about the employer",
                "company profile",
                "company overview",
                "overview"
            ],

            // "Über OLB", "Über die Muster GmbH", "About Muster": kurze Überschrift "Über <Name>" - nicht
            // "Über dich", "Über Sie", "Über die Stelle" (das gehört zu Profil bzw. Aufgaben)
            patterns: [
                /^(?:über|about)\s+(?!(?:dich|sie|ihnen|dir|euch|ihr|ihre|dein|deine|die stelle|den job|die position|die rolle|die aufgabe|das team|uns hinaus|the role|the job|the position|you|this role)\b)(?!\d)[\p{L}\d&.\- ]{2,60}$/iu
            ]
        },

        {
            name: "contact",

            titles: [
                "kontakt",
                "ansprechpartner",
                "dein ansprechpartner",
                "ihre ansprechpartner",
                "wie können wir helfen",
                "wie können wir dir helfen",
                "wie können wir ihnen helfen",
                "kontaktieren sie uns",
                "so erreichen sie uns",
                "erreichbarkeit"
            ]
        },

        {
            name: "team",

            titles: [
                "unser team",
                "bewirb dich"
            ]
        },
        // Jobvorstellung (A) und Sonstiges (G, z. B. Vergütung, Bewerbungshinweise) - js/constants/SectionSortConstants.js
        ...SectionSortConstants.HEADINGS,
        { 
            name:"closing",
            titles: [
            ]
        }
    ];


    /*
     * Zusätzlich zur überschriftenbasierten Erkennung: einzelne Sätze,
     * die MITTEN im Fließtext stehen (ohne eigene Überschrift), aber
     * inhaltlich klar einem Zielfeld zuzuordnen sind - z.B. ein Satz
     * über die Firma innerhalb der Stellenbeschreibung. Wird von
     * SectionParser zusätzlich zu den Überschriften-Blöcken ausgewertet.
     */
    static INLINE_KEYWORD_RULES = [
        {
            target: "companyInformation",

            anyOf: [
                "familienunternehmen",
                "familienbetrieb",
                "traditionsunternehmen",
                "inhabergeführt"
            ]
        }
    ];


    /*
     * Branchen-Erkennung per Schlüsselwort, falls die Anzeige kein
     * explizites "Branche:"-Feld hat (z.B. "...ein Ziel: gutes Essen
     * für Jung und Alt zu kochen" -> Gastronomie).
     */
    static INDUSTRY_KEYWORD_RULES = [
        {
            industry: "Gastronomie",

            anyOf: [
                "kochen",
                "küche",
                "kulinarisch",
                "catering",
                "gastronomie"
            ]
        },

        {
            industry: "IT / Softwareentwicklung",

            anyOf: [
                "softwareentwicklung",
                "it-dienstleister",
                "software-unternehmen"
            ]
        },

        {
            industry: "Handwerk",

            anyOf: [
                "handwerksbetrieb",
                "handwerksunternehmen"
            ]
        }
    ];


    /*
     * Unterfilterung (g): Ein grober Rohblock (z.B. "qualifications" aus
     * "Womit du uns überzeugst") wird zeilenweise in Kategorien
     * aufgeteilt. Reihenfolge zählt - die erste passende Regel gewinnt,
     * alles Übrige fällt in den Default-Eimer ("required").
     */
    static QUALIFICATION_SUBFILTERS = [
        {
            target: "preferred",

            anyOf: [
                "idealerweise",
                "wünschenswert",
                "von vorteil",
                "ein plus",
                "ein pluspunkt",
                "gerne gesehen",
                "wäre schön",
                "nice to have",
                "interesse",
                "wahrscheinlich"
            ]
        },

        {
            target: "personal",

            anyOf: [
                "zuverlässig",
                "strukturiert",
                "teamfähig",
                "kommunikations",
                "eigenständig",
                "motiviert",
                "unterschiedlichen stärken",
                "team lebt von",
                "du begeisterst",
                "werde teil",
                "gestaltest du",
                "deine expertise",
                "eigenverantwortlich",
                "lösungsorientiert",
                "qualitätsbewusst",
                "zeichnen dich aus",
                "zeichnen sie aus",
                "belastbar",
                "freundlich",
                "flexibilität",
                "flexibel",
                "pünktlich",
                "sorgfältig",
                "einsatzbereitschaft",
                "empathie",
                "einfühlungsvermögen",
                "serviceorientiert",
                "kundenorientiert",
                "körperliche fitness",
                "körperlich belastbar",
                "gepflegtes erscheinungsbild",
                "hands-on"
            ]
        },

        {
            target: "required",

            anyOf: [
                "erfolg",
                "abgeschlossene ausbildung",
                "berufserfahrung",
                "expertenwissen",
                "du verfügst",
                "sehr gute",
                "überzeugst du",
                "bestens vertraut",
                "studium"
            ]
        }
    ];

    /*
     * Zeilen, die eine Anforderung (und keine Aufgabe) sind. Alle Begriffe einer Gruppe muessen
     * in der Zeile vorkommen (Kleinschreibung). Steht eine solche Zeile im Aufgabenabschnitt,
     * gehoert sie und alles danach zu den Anforderungen (RequirementSplitter).
     */
    static REQUIREMENT_MARKERS = [
        ["abgeschlossen", "studium"],
        ["abgeschlossen", "berufsausbildung"],
        ["erfahrung in"],
        ["verfügst"],
        ["fließende", "kenntnisse"],
        ["fliessende", "kenntnisse"],
        ["abgeschlossen", "ausbildung"],
        ["führerschein"],
        ["staatlich", "anerkannt"],
        ["examinierte"],
        ["berufserfahrung", "als"]
    ];

    // Kurze Zeilen ohne Satzende unter einer Zeile mit ":" ("Erfahrung in folgenden Gebieten:")
    // gelten als deren Unterpunkte; hoechstens so viele Woerter.
    static SUBLIST_MAX_WORDS = 8;

    /*
     * Kurze "Badges" auf Stellenanzeigen (Arbeitsmodell/Anstellungsart),
     * die mehrfach und nebeneinander auftreten koennen.
     */
    static JOB_TAG_WHERE = [
        {
            term: "remote",
            label: "Remote"
        },

        {
            term: "hybrid",
            label: "Hybrid"
        },

        {
            term: "vor ort",
            label: "Vor Ort"
        }
    ];


    static JOB_TAG_WHAT = [
        {
            term: "vollzeit",
            label: "Vollzeit"
        },

        {
            term: "teilzeit",
            label: "Teilzeit"
        },

        {
            term: "minijob",
            label: "Minijob"
        },

        {
            term: "Werkstudent",
            label: "Werkstudent"
        },

        {
            term: "Praktikum",
            label: "Praktikum"
        },

        {
            term: "Freelance",
            label: "Freelance"
        }
    ];


    static JOB_TAG_HOW = [
        {
            term: "Befristet",
            label: "Befristet"
        },

        {
            term: "Unbefristet",
            label: "Unbefristet"
        }
    ];


    // Überschriften Teiler
    static SEARCH_HELPERS = {
        Karriere: [
            "karriere",
            "jobs",
            "stellenangebote",
            "stellenanzeigen",
            "offene stellen"
        ]
    };


    static APPLICATION_TYPE = [
        {
            term: "bewerbung online",
            label: "Online"
        },

        {
            term: "per mail",
            label: "Mail"
        },

        {
            term: "per posrt",
            label: "Brief"
        },

        {
            term: "per whatsappposrt",
            label: "WhatsApp"
        }
    ];


    static IMPORTANT_APPLICATION_INFORMATION = {
        allOf: [
            [
                "können",
                "nicht akzeptieren"
            ],

            [
                "datenschutzgründe"
            ]
        ]
    };


    // Betrag nur mit Währung ("Weihnachtsgeld von 500 €", "Urlaubsgeld: EUR 300") - sonst ist die Zahl oft etwas
    // anderes ("Urlaubs- und Weihnachtsgeld, 30 Tage Urlaub"). Beim Gehalt keine Tage, Prozent oder Stunden.
    static MONEY = {
        "Weihnachtsgeld": [
            "(13. Monatsgehalt)",
            "weihnachtsgeld[^\\n]{0,20}?(?<![\\d.,])(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,6}(?:[.,]\\d{1,2})?)\\s*(?:€|eur\\b|euro|,-)",
            "weihnachtsgeld[^\\n]{0,20}?(?:€|eur\\b|euro)\\s*(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,6}(?:[.,]\\d{1,2})?)"
        ],

        "Urlaubsgeld": [
            "urlaubsgeld[^\\n]{0,20}?(?<![\\d.,])(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,6}(?:[.,]\\d{1,2})?)\\s*(?:€|eur\\b|euro|,-)",
            "urlaubsgeld[^\\n]{0,20}?(?:€|eur\\b|euro)\\s*(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,6}(?:[.,]\\d{1,2})?)"
        ],

        "Gehalt": [
            "gehalt.{0,20}?(\\d{1,6}(?:[.,]\\d{1,2})?)(?!\\s*(?:tage|urlaubstage|%|prozent|stunden|std\\b|wochen|monate|jahre))"
        ]
    };


    // Anteile eines Gehalts, wenn die Anzeige keinen Betrag, sondern einen
    // Bruchteil nennt ("mit einem halben Gehalt Urlaubsgeld im Gepäck").
    static MONEY_FRACTIONS = {
        "Urlaubsgeld": [
            /halben?\s+gehalt/iu,
            /0[.,]5\s*(?:monats?)?\s*gehalt/iu,
            /1\s*\/\s*2\s*(?:monats?)?\s*gehalt/iu,
            /50\s*%\s*(?:des\s+)?(?:monats?)?\s*gehalts?/iu,
            /drittel\s+gehalt/iu,
            /1\s*\/\s*3\s*(?:monats?)?\s*gehalt/iu,
            /zwei\s+drittel\s+gehalt/iu
        ]
    };

    // Zuordnung des erkannten Textes zum anteiligen Gehaltsbetrag.
    static MONEY_FRACTION_VALUES = [
        { pattern: /drittel|1\s*\/\s*3|33\s*%/iu, factor: 1 / 3 },
        { pattern: /zwei\s+drittel|2\s*\/\s*3|66\s*%/iu, factor: 2 / 3 },
        { pattern: /halben?|1\s*\/\s*2|0[.,]5|50\s*%/iu, factor: 0.5 }
    ];


    static TAGS = {
        // Daten, KI, Unternehmenssoftware und klassische Systeme (Banken, Versicherungen, Großrechner)
        "Daten, KI & Systeme": [
            "EIM", "Enterprise Information Management", "ECM", "Enterprise Content Management", "DMS", "Dokumentenmanagement",
            "KI", "Künstliche Intelligenz", "Generative KI", "GenAI", "LLM", "RAG", "Machine Learning", "Deep Learning",
            "LLMs", "Prompt Engineering", "NLP", "Data Science", "Data Engineering", "Data Warehouse", "Business Intelligence", "Power BI",
            "Cloud", "Cloud Computing", "Automatisierung", "RPA",
            "COBOL", "PL/I", "JCL", "Mainframe", "z/OS", "Kernbanksysteme", "Kernbanksystem",
            "SEPA", "SEPA-Zahlungsverkehr", "Zahlungsverkehr", "KORDOBA", "KORDOBA Core24", "Core24",
            "Oracle", "Oracle SQL", "PL/SQL", "DB2", "MS SQL", "SQL Server", "MySQL", "MariaDB", "PostgreSQL", "MongoDB",
            "Unix", "Bash", "PowerShell", "Windows Server",
            "Python", "Golang", "Rust", "Kotlin", "Scala", ".NET", "ASP.NET", "Spring", "Spring Boot", "Angular", "React", "TypeScript", "Node.js",
            "SAP", "SAP S/4HANA", "ABAP", "Salesforce", "ServiceNow",
            "Informatik", "Wirtschaftsinformatik", "Scrum", "Kanban", "ITIL", "Microservices"
        ],
        "Developer": [
            "Frontend Developer",
            "Backend Developer",
            "Fullstack Developer",
            "Fullstack Engineer",
            "Full Stack Developer",
            "Full Stack Engineer",
            "Frontend Engineer",
            "Backend Engineer"
        ],

        "TecS-Stack": [
            "HTML",
            "CSS",
            "Deutsch",
            "JavaScript",
            "Vue 3",
            "responsive Design",
            "API-Anbindung",
            "REST-API",
            "REST-APIs",
            "REST API",
            "REST APIs",
            "RESTful",
            "RESTful API",
            "RESTful APIs",
            "Statemangaement",
            "Mocks",
            "Unit-Test",
            "UC",
            "GTM",
            "GA4",
            "Azure",
            "DevOps",
            "CI/CD",
            "Git",
            "GitHub",
            "Bitbucket",
            "AWS",
            "GCP",
            "Azure",
            "Kubernetes",
            "Docker",
            "Terraform",
            "Ansible",
            "Jenkins",
            "CircleCI",
            "TravisCI",
            "Gitlab",
            "Gitea",
            "GitHub",
            "Bitbucket Server",
            "Jira",
            "Confluence",
            "Trello",
            "Asana",
            "Slack",
            "Discord",
            "MS Teams",
            "Zoom",
            "Google Meet",
            "Microsoft Teams",
            "Google Calendar",
            "Microsoft Calendar",
            "Google Drive",
            "Microsoft Drive",
            "Google Docs",
            "Microsoft Docs",
            "Gmail",
            "Outlook",
            "Yahoo Mail",
            "Protonmail",
            "C#",
            "C-Sharp",
            "C++",
            "Java",
            "PHP",
            "SQL",
            "NoSQL",
            "Confluence",
            "Frontend",
            "Backend",
            "Fullstack",
            "Node.js", 
            "Gulp", 
            "Angular",
            "Linux",
            "Cypress",
            "Playwright",
            "Adobe",
            "TypeScript",
            "E2E Testing",
            "Ionic"
        ],
        

        "IT": [
            "product owner",
            "scrum master",
            "scrum",
            "agile",
            "kanban",
            "lean",
            "devops",
            "testautomation",
            "automatisierung",
            "software development",
            "software engineering"
        ],

        // Kenntnisse aller anderen Berufsfelder, gruppiert (ProfessionConstants)
        ...ProfessionConstants.tagGroups()
    };


    static TRANSLATIONS = {
        "DE": {
            "task": "Deine Aufgaben",
            "qualifications": "erforderlich Qualifiaktionen",
            "benefits": "Vorteile / Benefits"
        }
    };

    //TEMPORÄR 
     // ... bestehende Konstanten

    // Begriffe, unter denen Anzeigen Adresse/Kontaktblock des Ansprechpartners
    // platzieren. Reihenfolge = Priorität für die Adresssuche.
    static ADDRESS_HINTS = [
        "zu erreichen",
        "schreib uns an",
        "schreiben sie an",
        "ansprechpartner vor ort",
        "anschrift",
        "adresse",
        "kontakt",
        "standort",
        "arbeitsort",
        "dienstsitz"
    ];

    // Zeilen, die eine Stellenanzeige eindeutig als Header kennzeichnen: diese
    // Begriffe stehen nie in einer Stellenbezeichnung.
    static TITLE_BLOCK_HINTS = [
        "about the job",
        "dein aufgabengebiet",
        "deine aufgaben",
        "aufgaben",
        "anforderungen",
        "qualifikationen",
        "vorteile",
        "benefits",
        "über uns",
        "kontakt",
        "ansprechpartner",
        "apply",
        "bewerben",
        "hybrid",
        "vollzeit",
        "teilzeit"
    ];

    // Zusammengesetzte Zeile: Eine lange Zeile (z. B. die Firmenbeschreibung der LinkedIn-Info-Seite als ein Absatz),
    // die zu mindestens minCoverage aus anderen, kuerzeren Zeilen besteht (z. B. dieselben Saetze und Punkte aus der
    // Stellenanzeige), ist doppelt und entfaellt. minWords = kuerzeste Zeile, minPieces = Mindestanzahl Teilzeilen.
    static AGGREGATE_LINE = { minWords: 4, minPieces: 2, minCoverage: 0.9 };

    // Muster fuer eine Stellenbezeichnung (Jobtitel).
    static JOB_TITLE_HINTS = [
        /\(\s*m\s*\/\s*w\s*\/\s*[dx]\s*\)/iu,
        /\(m\/?w\/?[dx]\)/iu,
        /[-–/]\s*:innen\b/iu,
        /\b(?:entwickler|entwicklerin|engineer|ingenieur|ingenieurin|spezialist|spezialistin|manager|berater|beraterin|analyst|designer|architekt|architektin|techniker|sachbearbeiter|teamleiter|referent|referentin|geschäftsführer|geschäftsführerin)\b/iu,
        /\b(?:praktikum|ausbildung|werkstudent|werkstudentin|trainee|referendariat)\b/iu,
        // Stellenbezeichnungen aller Berufsfelder (Pflegefachkraft, Elektriker, Lagerist, Koch ...)
        ProfessionConstants.ALL_TITLES_PATTERN
    ];

    // Muster fuer eine Kennziffer / Referenznummer des Arbeitgebers.
    static REFERENCE_HINTS = [
        /kennziffer/iu,
        /kennzeichen/iu,
        /referenz(?:nummer|n)/iu,
        /job-?id/iu,
        /anzeigen-?nummer/iu,
        /job-?nummer/iu,
        /req(?:uisition)?-?(?:id|no|nummer)/iu
    ];

    // Muster fuer eine konkrete Kennziffer wie "LI50-20192-K" oder "JR-123456".
    static REFERENCE_VALUE_REGEX = /\b([A-Z]{1,4}[0-9][A-Z0-9]{1,4}(?:-[A-Z0-9]{1,8}){1,3})\b/u;

    // typische "Badge"-Begriffe in Stellenanzeigen: Arbeitsmodell,
    // Anstellungsart und Befristung - werden oft als mehrere separate
    // Buttons/Tags nebeneinander angezeigt, nicht als Fließtext
    static JOB_TAG_KEYWORDS = [
        // Arbeitsmodell
        'Remote', 'Homeoffice', 'Home Office', 'Mobiles Arbeiten',
        'Hybrid', 'Vor Ort', 'Onsite',

        // Anstellungsart
        'Vollzeit', 'Teilzeit', 'Minijob', 'Werkstudent',
        'Werkstudentin', 'Freelance', 'Freiberuflich',
        'Praktikum', 'Ausbildung', 'Duales Studium', 'Trainee',

        // Befristung
        'Befristet', 'Unbefristet', 'Festanstellung',

        // Arbeitszeitmodell
        'Schichtdienst', 'Gleitzeit', 'Flexible Arbeitszeiten',

        // Sonstiges, häufig als eigenes Badge
        'Führungsposition', 'Neu', 'Dringend gesucht'
    ];
}

// IT-Kenntnisse für die Zuordnung zum Berufsfeld IT (ProfessionConstants.detect)
["Developer", "TecS-Stack", "IT"].forEach(group => (ParserConstants.TAGS[group] ?? []).forEach(tag => ProfessionConstants.IT_TAGS.add(tag.toLowerCase())));
ProfessionConstants.IT_TAGS.delete("deutsch");
