/**
 * Berufsfelder für den Import von Stellenanzeigen - gruppiert, damit Kenntnisse und Stellenbezeichnungen aller
 * Berufe erkannt werden (nicht nur IT) und eine Anzeige später einem Berufsfeld zugeordnet werden kann.
 *
 * Je Berufsfeld:
 * - key / label: Schlüssel (englisch) und Anzeige (deutsch)
 * - titles: Wortstämme von Stellenbezeichnungen, kleingeschrieben. Treffen auch zusammengesetzte Wörter
 *   ("pfleger" -> "Altenpfleger") und die weibliche Form ("-in", "-innen").
 * - skills: Kenntnisse, wie sie in Anzeigen stehen (Schreibweise = Anzeige in "Kenntnisse"). Erkannt als ganzes
 *   Wort/ganze Wortgruppe, Groß-/Kleinschreibung egal. Nur eindeutige Begriffe - keine Allerweltswörter.
 *
 * Die IT-Kenntnisse stehen weiterhin in ParserConstants.TAGS (Developer, TecS-Stack, IT); hier nur die
 * IT-Stellenbezeichnungen. ParserConstants.TAGS übernimmt alle skills dieser Datei als eigene Gruppen.
 */
export class ProfessionConstants {
    static FIELDS = [
        {
            key: "IT", label: "IT und Softwareentwicklung",
            titles: ["entwickler", "developer", "programmierer", "softwareentwickler", "fachinformatiker", "informatiker", "administrator", "systemadministrator", "devops", "software engineer", "data scientist", "data engineer", "it-consultant", "it-berater", "it-spezialist", "webdesigner", "frontend", "backend", "fullstack", "scrum master", "product owner", "it-support", "netzwerkadministrator", "datenbankadministrator"],
            skills: []
        },
        {
            key: "OFFICE", label: "Büro und Verwaltung",
            titles: ["kaufmann für büromanagement", "kauffrau für büromanagement", "bürokaufmann", "bürokauffrau", "büromanagement", "sachbearbeiter", "verwaltungsfachangestellte", "verwaltungsangestellte", "sekretär", "assistenz", "office manager", "teamassistenz", "empfangskraft", "rezeption", "bürokraft", "verwaltungsmitarbeiter"],
            skills: ["MS Office", "Microsoft Office", "Word", "PowerPoint", "Outlook", "Excel", "SAP", "SAP R/3", "SAP S/4HANA", "Lexware", "Dokumentenmanagement", "DMS", "Korrespondenz", "Terminkoordination", "Ablage", "Zehn-Finger-System", "Telefonzentrale", "Postbearbeitung", "Reisekostenabrechnung", "Protokollführung"]
        },
        {
            key: "FINANCE", label: "Finanzen, Rechnungswesen und Steuern",
            titles: ["buchhalter", "finanzbuchhalter", "bilanzbuchhalter", "lohnbuchhalter", "steuerfachangestellte", "steuerberater", "controller", "steuerfachwirt", "kreditorenbuchhalter", "debitorenbuchhalter", "finanzbuchhaltung", "bankkaufmann", "bankkauffrau", "finanzanalyst", "wirtschaftsprüfer", "accountant"],
            skills: ["DATEV", "DATEV Unternehmen online", "Finanzbuchhaltung", "Lohnbuchhaltung", "Lohn- und Gehaltsabrechnung", "Entgeltabrechnung", "Kreditorenbuchhaltung", "Debitorenbuchhaltung", "Jahresabschluss", "Monatsabschluss", "Umsatzsteuervoranmeldung", "Bilanzierung", "HGB", "IFRS", "Controlling", "Kostenrechnung", "Mahnwesen", "Zahlungsverkehr", "Anlagenbuchhaltung", "SAP FI", "SAP CO", "Addison", "Steuererklärungen"]
        },
        {
            key: "SALES", label: "Vertrieb, Verkauf und Marketing",
            titles: ["vertriebsmitarbeiter", "verkäufer", "außendienst", "innendienst", "account manager", "key account manager", "sales manager", "vertriebsleiter", "kundenberater", "kundenbetreuer", "marketing manager", "online-marketing", "social media manager", "content manager", "industriekaufmann", "industriekauffrau", "groß- und außenhandel", "kaufmann im einzelhandel", "kauffrau im einzelhandel", "einzelhandelskaufmann", "filialleiter", "kassierer", "verkaufsberater", "immobilienmakler", "vertriebsinnendienst", "marketingmanager"],
            skills: ["CRM", "Salesforce", "HubSpot", "Microsoft Dynamics", "Kaltakquise", "Neukundenakquise", "Kundenakquise", "Angebotserstellung", "Verkaufsgespräche", "Kassensystem", "Warenwirtschaftssystem", "Warenpräsentation", "Visual Merchandising", "SEO", "SEA", "Google Ads", "Google Analytics", "Social Media Marketing", "Content Marketing", "Newsletter", "Online-Marketing", "Marktanalyse", "Shopify", "Shopware", "Amazon Seller Central"]
        },
        {
            key: "HR", label: "Personal und Recruiting",
            titles: ["personalreferent", "personalsachbearbeiter", "personalberater", "recruiter", "hr manager", "hr business partner", "personalleiter", "personaldisponent", "talent acquisition", "personalfachkaufmann", "personalfachkauffrau", "personalentwickler"],
            skills: ["Recruiting", "Active Sourcing", "Bewerbermanagement", "Personalplanung", "Arbeitsrecht", "Personalentwicklung", "Onboarding", "Zeugniserstellung", "Arbeitsverträge", "Personio", "SAP HCM", "Zeiterfassung", "Lohn- und Gehaltsabrechnung"]
        },
        {
            key: "CRAFT", label: "Handwerk und Bau",
            titles: ["tischler", "schreiner", "maurer", "zimmerer", "dachdecker", "maler", "lackierer", "fliesenleger", "trockenbauer", "installateur", "anlagenmechaniker", "sanitär", "heizungsbauer", "klempner", "bauhelfer", "bauleiter", "polier", "estrichleger", "straßenbauer", "tiefbauer", "gerüstbauer", "glaser", "bodenleger", "stuckateur", "raumausstatter", "baumaschinenführer", "vorarbeiter", "handwerker", "hausmeister"],
            skills: ["SHK", "Sanitär", "Heizung", "Lüftungstechnik", "Trockenbau", "Fliesenarbeiten", "Malerarbeiten", "Holzbearbeitung", "Baustellenerfahrung", "Bauzeichnungen", "Aufmaß", "VOB", "Gesellenbrief", "Meisterbrief", "Baumaschinen", "Bagger", "Radlader", "Kran", "Kranschein", "Arbeiten in der Höhe"]
        },
        {
            key: "ELECTRICAL", label: "Elektro und Mechatronik",
            titles: ["elektriker", "elektroniker", "elektroinstallateur", "mechatroniker", "elektrotechniker", "elektromeister", "elektrofachkraft", "servicetechniker", "techniker", "industrieelektriker", "energieelektroniker", "systemelektroniker"],
            skills: ["SPS", "Siemens S7", "TIA Portal", "Elektroinstallation", "Schaltschrankbau", "Steuerungstechnik", "Automatisierungstechnik", "Messtechnik", "Regelungstechnik", "Hydraulik", "Pneumatik", "DGUV V3", "VDE", "Elektrofachkraft", "Photovoltaik", "KNX", "Hochvolt", "Fehlersuche", "Schaltpläne", "Inbetriebnahme"]
        },
        {
            key: "PRODUCTION", label: "Produktion, Metall und Industrie",
            titles: ["produktionsmitarbeiter", "produktionshelfer", "maschinenbediener", "maschinenführer", "anlagenführer", "industriemechaniker", "zerspanungsmechaniker", "cnc-fräser", "cnc-dreher", "schweißer", "schlosser", "metallbauer", "konstruktionsmechaniker", "werkzeugmechaniker", "verfahrensmechaniker", "fertigungsmitarbeiter", "schichtleiter", "produktionsleiter", "qualitätsprüfer", "werker", "montagehelfer", "monteur", "kunststoff", "fachkraft für metalltechnik"],
            skills: ["CNC", "CNC-Programmierung", "Heidenhain", "Sinumerik", "Fräsen", "Schweißen", "WIG-Schweißen", "MAG-Schweißen", "MIG-Schweißen", "Schweißschein", "Technische Zeichnungen", "Qualitätskontrolle", "Qualitätssicherung", "Lean Management", "5S", "Six Sigma", "Kaizen", "Schichtarbeit", "Messmittel", "ISO 9001", "Instandhaltung", "Wartung", "Maschinenbedienung"]
        },
        {
            key: "AUTOMOTIVE", label: "Kfz und Fahrzeugtechnik",
            titles: ["kfz-mechatroniker", "kfz-mechaniker", "kraftfahrzeugmechatroniker", "karosseriebauer", "fahrzeuglackierer", "zweiradmechatroniker", "landmaschinenmechaniker", "nutzfahrzeugmechaniker", "serviceberater", "kfz-meister", "werkstattleiter", "reifenmonteur"],
            skills: ["Fahrzeugdiagnose", "Diagnosegeräte", "Hochvolttechnik", "HU/AU", "Hauptuntersuchung", "Reifenservice", "Inspektion", "Karosseriearbeiten", "Klimaservice", "Nutzfahrzeuge"]
        },
        {
            key: "LOGISTICS", label: "Lager, Logistik und Transport",
            titles: ["lagerist", "lagermitarbeiter", "lagerhelfer", "lagerlogistik", "fachkraft für lagerlogistik", "fachlagerist", "kommissionierer", "staplerfahrer", "berufskraftfahrer", "lkw-fahrer", "kraftfahrer", "fahrer", "kurierfahrer", "paketzusteller", "zusteller", "disponent", "logistiker", "speditionskaufmann", "speditionskauffrau", "kaufmann für spedition", "versandmitarbeiter", "logistikmitarbeiter", "busfahrer", "lokführer"],
            skills: ["Führerschein Klasse B", "Führerschein Klasse C", "Führerschein Klasse CE", "Führerschein Klasse C1", "Führerschein Klasse D", "Fahrerkarte", "Modul 95", "ADR-Schein", "Staplerschein", "Gabelstaplerschein", "Gabelstapler", "Flurförderzeuge", "Kommissionierung", "Pick-by-Voice", "Wareneingang", "Warenausgang", "Inventur", "Tourenplanung", "Disposition", "Zollabwicklung", "Lagerverwaltungssystem", "Ladungssicherung"]
        },
        {
            key: "HEALTH", label: "Gesundheit und Pflege",
            titles: ["pflegefachkraft", "pflegefachmann", "pflegefachfrau", "pflegekraft", "pflegehelfer", "pflegeassistent", "altenpfleger", "krankenpfleger", "gesundheits- und krankenpfleger", "krankenschwester", "pfleger", "pflegedienstleitung", "wohnbereichsleitung", "medizinische fachangestellte", "mfa", "zahnmedizinische fachangestellte", "zfa", "arzt", "ärztin", "physiotherapeut", "ergotherapeut", "logopäde", "notfallsanitäter", "rettungssanitäter", "hebamme", "apotheker", "pharmazeutisch-technische", "operationstechnische", "heilerziehungspfleger", "betreuungskraft", "alltagsbegleiter", "praxismanager"],
            skills: ["Grundpflege", "Behandlungspflege", "Wundversorgung", "Wundmanagement", "Pflegedokumentation", "Pflegeplanung", "Medikamentengabe", "Blutentnahme", "Injektionen", "Examen", "Pflegeexamen", "Praxisanleitung", "Intensivpflege", "Palliativpflege", "Demenz", "Expertenstandards", "Hygienevorschriften", "Erste Hilfe", "Reanimation", "Abrechnung nach GOÄ", "EBM", "Medifox", "Vivendi", "Dokumentationssystem"]
        },
        {
            key: "SOCIAL", label: "Soziales, Erziehung und Bildung",
            titles: ["erzieher", "kinderpfleger", "sozialassistent", "sozialpädagoge", "sozialarbeiter", "heilpädagoge", "pädagogische fachkraft", "kita-leitung", "kitaleitung", "tagesmutter", "lehrer", "lehrkraft", "dozent", "trainer", "ausbilder", "schulbegleiter", "integrationshelfer", "betreuer", "jugendhilfe", "sozialbetreuer", "pädagoge", "nachhilfelehrer"],
            skills: ["Pädagogik", "Frühpädagogik", "Elternarbeit", "Beobachtung und Dokumentation", "Situationsansatz", "Montessori", "Inklusion", "Sprachförderung", "Erweitertes Führungszeugnis", "Führungszeugnis", "AEVO", "Ausbildereignung", "Didaktik", "Unterrichtsvorbereitung", "Beratungsgespräche", "Hilfeplanung", "Krisenintervention", "SGB VIII", "SGB XII", "Gruppenarbeit"]
        },
        {
            key: "HOSPITALITY", label: "Gastronomie, Hotel und Tourismus",
            titles: ["koch", "köchin", "jungkoch", "beikoch", "küchenhilfe", "küchenchef", "souschef", "chef de partie", "servicekraft", "kellner", "restaurantfachmann", "restaurantfachfrau", "barkeeper", "hotelfachmann", "hotelfachfrau", "rezeptionist", "housekeeping", "zimmermädchen", "spüler", "konditor", "bäcker", "fleischer", "metzger", "systemgastronomie", "reiseverkehrskaufmann", "reiseverkehrskauffrau", "restaurantleiter", "hotelmanager"],
            skills: ["HACCP", "Hygieneschulung", "Gesundheitszeugnis", "Belehrung nach §43 IfSG", "à la carte", "Bankett", "Catering", "Frühstücksservice", "Kassensystem", "Opera", "Protel", "Fidelio", "Allergenkennzeichnung", "Mise en place", "Barista", "Getränkekunde", "Teildienst"]
        },
        {
            key: "ENGINEERING", label: "Ingenieurwesen, Technik und Konstruktion",
            titles: ["ingenieur", "ingenieurin", "konstrukteur", "technischer zeichner", "technische zeichnerin", "produktdesigner", "entwicklungsingenieur", "projektingenieur", "versuchsingenieur", "maschinenbauingenieur", "bauingenieur", "architekt", "vermessungstechniker", "prüfingenieur", "qualitätsingenieur", "technischer produktdesigner", "statiker", "planer"],
            skills: ["CAD", "AutoCAD", "SolidWorks", "CATIA", "Creo", "Siemens NX", "Inventor", "Revit", "ArchiCAD", "Allplan", "BIM", "FEM", "MATLAB", "Simulink", "Konstruktion", "Technische Dokumentation", "DIN EN ISO", "FMEA", "Projektmanagement", "Toleranzrechnung", "Statik", "HOAI"]
        },
        {
            key: "LAW", label: "Recht und Verwaltung öffentlicher Dienst",
            titles: ["rechtsanwalt", "rechtsanwältin", "rechtsanwaltsfachangestellte", "notarfachangestellte", "jurist", "justiziar", "syndikusrechtsanwalt", "paralegal", "rechtsfachwirt", "verwaltungsfachwirt", "beamter", "beamtin", "sachbearbeitung"],
            skills: ["RA-MICRO", "beA", "Fristenkontrolle", "Fristenmanagement", "Zwangsvollstreckung", "Mahnverfahren", "Vertragsrecht", "Arbeitsrecht", "Datenschutzrecht", "DSGVO", "TVöD", "TV-L", "Verwaltungsrecht", "Vergaberecht", "Aktenführung"]
        },
        {
            key: "SERVICES", label: "Reinigung, Sicherheit und Facility",
            titles: ["reinigungskraft", "gebäudereiniger", "unterhaltsreinigung", "raumpfleger", "hauswirtschaft", "hauswirtschafter", "sicherheitsmitarbeiter", "sicherheitskraft", "wachmann", "objektschutz", "pförtner", "facility manager", "haustechniker", "objektleiter", "gärtner", "landschaftsgärtner", "garten- und landschaftsbau", "landwirt", "tierpfleger", "tierarzthelfer", "forstwirt", "winterdienst"],
            skills: ["Sachkundeprüfung §34a", "Unterrichtung §34a", "§34a", "Brandschutzhelfer", "Ersthelfer", "Revierdienst", "Unterhaltsreinigung", "Glasreinigung", "Grundreinigung", "Desinfektion", "Reinigungsmaschinen", "Haustechnik", "Grünpflege", "Pflanzenkenntnisse", "Motorsägenschein", "Kettensägenschein", "Tierhaltung"]
        },
        {
            key: "MEDIA", label: "Medien, Design und Kommunikation",
            titles: ["grafikdesigner", "mediengestalter", "kommunikationsdesigner", "designer", "redakteur", "journalist", "texter", "volontär", "fotograf", "videograf", "cutter", "pressesprecher", "ux designer", "ui designer", "art director", "copywriter", "pr-manager", "kommunikationsmanager"],
            skills: ["Photoshop", "InDesign", "Illustrator", "Adobe Creative Cloud", "Figma", "Sketch", "Premiere Pro", "After Effects", "Final Cut", "DaVinci Resolve", "Lightroom", "Canva", "Typografie", "Bildbearbeitung", "Videoschnitt", "Redaktion", "Pressearbeit", "Texterstellung", "Lektorat", "CMS", "WordPress", "Corporate Design"]
        },
        {
            key: "SCIENCE", label: "Labor, Chemie und Naturwissenschaft",
            titles: ["chemielaborant", "biologielaborant", "laborant", "laborassistent", "chemikant", "chemiker", "biologe", "biotechnologe", "pharmakant", "lebensmitteltechniker", "laborleiter", "wissenschaftlicher mitarbeiter", "doktorand"],
            skills: ["HPLC", "GC-MS", "Massenspektrometrie", "Titration", "Mikrobiologie", "Zellkultur", "PCR", "GMP", "GLP", "LIMS", "Probenvorbereitung", "Analytik", "Validierung", "Laborgeräte", "Gefahrstoffe", "Reinraum"]
        }
    ];

    /** Kenntnisse für alle Berufe (Sprachen, Führerschein, Office ...). */
    static COMMON_SKILLS = ["Englisch", "Französisch", "Spanisch", "Italienisch", "Polnisch", "Russisch", "Türkisch", "Arabisch", "Niederländisch", "Deutschkenntnisse", "Englischkenntnisse", "Führerschein", "PKW-Führerschein", "Erste-Hilfe-Kurs", "MS Excel", "MS Word", "MS Outlook", "Microsoft Excel", "Microsoft Word"];

    /** Gruppen für ParserConstants.TAGS: Berufsfeld-Label -> Kenntnisse. */
    static tagGroups() {
        const groups = { "Allgemein": ProfessionConstants.COMMON_SKILLS };
        ProfessionConstants.FIELDS.filter(field => field.skills.length).forEach(field => {
            groups[field.label] = field.skills;
        });
        return groups;
    }

    static escape(value) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    /** Muster für Stellenbezeichnungen eines Berufsfelds (auch zusammengesetzt und weiblich). */
    static titlePattern(field) {
        const stems = [...field.titles].sort((a, b) => b.length - a.length).map(ProfessionConstants.escape).join("|");
        return new RegExp(`(?<![\\p{L}])\\p{L}*?(?:${stems})(?:in|innen|e|s)?(?![\\p{L}])`, "iu");
    }

    static TITLE_PATTERNS = ProfessionConstants.FIELDS.map(field => [field.key, ProfessionConstants.titlePattern(field)]);

    /** Ein Muster für alle Stellenbezeichnungen (ParserConstants.JOB_TITLE_HINTS). */
    static ALL_TITLES_PATTERN = (() => {
        const stems = ProfessionConstants.FIELDS.flatMap(field => field.titles).sort((a, b) => b.length - a.length).map(ProfessionConstants.escape).join("|");
        return new RegExp(`(?<![\\p{L}])\\p{L}*?(?:${stems})(?:in|innen|e|s)?(?![\\p{L}])`, "iu");
    })();

    /**
     * Berufsfeld einer Anzeige: Stellenbezeichnung zählt am meisten (5 Punkte), dazu je erkannter Kenntnis des
     * Berufsfelds 1 Punkt. Mindestens 3 Punkte.
     * @param {string} title Stellenbezeichnung.
     * @param {string[]} [tags] Erkannte Kenntnisse (kleingeschrieben oder wie in skills).
     * @returns {string} Schlüssel des Berufsfelds oder "".
     */
    static detect(title, tags = []) {
        const lowerTags = new Set(tags.map(tag => String(tag).toLowerCase()));
        let best = { key: "", score: 0 };
        ProfessionConstants.FIELDS.forEach((field, index) => {
            let score = ProfessionConstants.TITLE_PATTERNS[index][1].test(String(title ?? "")) ? 5 : 0;
            score += field.skills.filter(skill => lowerTags.has(skill.toLowerCase())).length;
            if (field.key === "IT") score += [...lowerTags].filter(tag => ProfessionConstants.IT_TAGS.has(tag)).length;
            if (score > best.score) best = { key: field.key, score };
        });
        return best.score >= 3 ? best.key : "";
    }

    /** IT-Kenntnisse (aus ParserConstants.TAGS) für detect - wird von ParserConstants gesetzt. */
    static IT_TAGS = new Set();

    /** @returns {string} Anzeige eines Berufsfelds. */
    static label(key) {
        return ProfessionConstants.FIELDS.find(field => field.key === key)?.label ?? "";
    }
}
