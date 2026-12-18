import { BrowserConstants } from "../../shared/BrowserConstants.js";

/**
 * Konstanten für den Import einer Stellenanzeige (Webadresse und Bookmarklet).
 */
export class ImportConstants {
    /** Nachrichtentyp: Bookmarklet -> App (enthält url und html). */
    static MESSAGE_TYPE = "bewerbungsmanager-import";

    /** Nachrichtentypen zum Finden eines schon offenen App-Fensters: Bookmarklet fragt (ping), die App antwortet (pong). */
    static MESSAGE_PING = "bewerbungsmanager-ping";
    static MESSAGE_PONG = "bewerbungsmanager-pong";

    /** Wartezeit auf die Antwort des Fensters, das die Seite geöffnet hat (window.opener). */
    static PING_WAIT_MS = 600;

    /**
     * Version des Lesezeichens. Ältere Lesezeichen (die gespeicherte Kopie in der Lesezeichen-Leiste
     * bleibt beim Aktualisieren der App unverändert) öffnen bei jedem Klick einen neuen Tab;
     * die App weist dann darauf hin, den Link neu zu ziehen.
     */
    static BOOKMARKLET_VERSION = 5;

    /** Übergabe vom Lesezeichen an ein neues App-Fenster über den Server (server/ImportInboxHandler.js). */
    static INBOX_PATH = "/api/import-inbox";
    /** Ist das neue Fenster danach noch leer, hat die Seite das Formular gesperrt: dann das alte Verfahren. */
    static SUBMIT_CHECK_MS = 2500;

    /** LinkedIn aus der App heraus öffnen: ein benannter Tab, der mit der App verbunden bleibt. */
    static LINKEDIN_URL = "https://www.linkedin.com/jobs/";
    static LINKEDIN_WINDOW_NAME = "bewerbungsmanager-linkedin";

    /** Nachrichtentyp: App -> Bookmarklet ("bereit für die Seite"). */
    static MESSAGE_READY = "bewerbungsmanager-import-ready";

    /** Name des App-Fensters: Das Bookmarklet nutzt ein schon geöffnetes Fenster mit diesem Namen weiter. */
    static WINDOW_NAME = "bewerbungsmanager-app";

    /** Firmenname (Gruppe 1) im Link der Stellenanzeige: linkedin.com/company/<firmenname>/... */
    static COMPANY_SLUG_REGEX = /linkedin\.com\/company\/([^/?#]+)/i;

    /** Die Info-Seite der Firma: <COMPANY_URL_BASE><firmenname><COMPANY_ABOUT_SUFFIX> mit Branche, Größe, Standorten. */
    static COMPANY_URL_BASE = "https://www.linkedin.com/company/";
    static COMPANY_ABOUT_SUFFIX = "/about/";

    /** Eine optionale Seite (Info-Seite der Firma) mit weniger Text gilt als leer und wird nicht übernommen. */
    static MIN_OPTIONAL_CHARS = 400;

    /** Seiten der Firmen-Website (Kontakt, Impressum, ...) sind oft kurz; darunter gilt die Seite als leer. */
    static MIN_COMPANY_PAGE_CHARS = 80;

    /**
     * Info-Seite der Firma im Browser laden (unsichtbarer Rahmen, mit der Anmeldung des Benutzers): gelesen wird,
     * sobald eine der ABOUT_READY_MARKERS im Text steht (Prüfung alle FRAME_STEP_MS), spätestens nach FRAME_WAIT_MS;
     * nach dem Aufklappen noch FRAME_SETTLE_MS.
     */
    static FRAME_WAIT_MS = 6000;
    static FRAME_STEP_MS = 250;
    static FRAME_SETTLE_MS = 500;
    static ABOUT_READY_MARKERS = ["branche", "industry", "unternehmensgröße", "company size", "gegründet", "founded", "hauptsitz", "headquarters"];

    /** Längste Wartezeit auf den Rahmen, danach ruft die App die Seite über den Server ab. */
    static FRAME_TIMEOUT_MS = 15000;

    /** Woher ein Abruf stammt (für Meldungen und das Protokoll in der Konsole). */
    static SOURCE_LABELS = {
        dialog: "Eingabefenster Webadresse",
        bookmarklet: "Lesezeichen",
        fallback: "automatischer Abruf, weil vom Lesezeichen nichts ankam",
        company: "Info-Seite der Firma",
        website: "Firmenseite"
    };

    /**
     * Die drei Seitenarten eines Imports: Hauptseite (die Anzeige, wird zuerst gelesen),
     * Nebenseite (weitere LinkedIn-Seiten, z. B. die Info-Seite unter /about/) und
     * Firmenseite (die Website der Firma selbst). label = Anzeige im Kopfbereich,
     * busy = Beschriftung des Knopfes während des Abrufs, done = Meldung nach der Übernahme.
     */
    static PAGE = {
        main: {
            label: "Hauptseite",
            busy: "Wird abgerufen...",
            done: 'Seite abgerufen und übernommen (siehe "Übernommene Texte" unten).'
        },
        side: {
            label: "Nebenseite",
            busy: "Info-Seite der Firma wird abgerufen...",
            done: 'Info-Seite der Firma übernommen (zweiter Eintrag unter "Übernommene Texte").'
        },
        company: {
            label: "Firmenseite",
            busy: "Firmenseite wird abgerufen...",
            done: 'Firmenseite übernommen (weiterer Eintrag unter "Übernommene Texte").'
        }
    };

    /**
     * Unterseiten der Firmenseite (Website der Firma), die zusätzlich geladen werden, wenn die Firmenseite
     * einen passenden Link hat. Reihenfolge = Reihenfolge des Ladens: das Impressum kommt zuletzt.
     * words: Begriffe (klein) im Linktext oder im Pfad der Adresse.
     */
    static SUBPAGES = [
        { key: "contact", label: "Kontakt", words: ["kontakt", "contact"] },
        { key: "team", label: "Team", words: ["team", "unser team", "über uns", "ueber uns", "ueber-uns", "about us", "about-us", "about", "mitarbeiter", "ansprechpartner"] },
        { key: "career", label: "Karriere", words: ["karriere", "stellenangebote", "stellenanzeigen", "jobs", "career"] },
        { key: "imprint", label: "Impressum", words: ["impressum", "imprint", "legal notice"] }
    ];

    /** Adressen, die keine Seite sind (Dateien). */
    static SUBPAGE_FILE_REGEX = /\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|pptx?)(\?|$)/i;

    /**
     * Bilder einer Seite (für Ansprechpartner-Fotos): Attribute mit der Bildadresse (auch nachgeladene Bilder),
     * Bilder, die keine Fotos sind, Mindestgröße, Höchstzahl und der Umgebungstext des Bildes.
     */
    static IMAGE_SRC_ATTRIBUTES = ["src", "data-src", "data-lazy-src", "data-original", "data-lazy"];
    static IMAGE_SKIP_WORDS_REGEX = /(?:^|[^a-z])(?:logo|icon|sprite|pixel|tracking|favicon|spacer|arrow|flag|placeholder)(?:[^a-z]|$)/i;
    static IMAGE_SKIP_FILE_REGEX = /\.(?:svg|ico)(?:[?#]|$)/i;
    static IMAGE_MIN_SIZE = 60;
    static IMAGE_MAX_COUNT = 80;
    static IMAGE_CONTEXT_LEVELS = 3;
    static IMAGE_CONTEXT_MAX_CHARS = 250;

    /** Ein Foto muss zum Ansprechpartner passen: Mindestpunkte bei der Zuordnung (ContactImageMatcher). */
    static IMAGE_MATCH_MIN_SCORE = 4;

    /** Füllwörter in alt-Text und Dateiname, die einem Nachnamen allein nicht im Weg stehen ("mueller-foto.jpg"). */
    static IMAGE_FILLER_WORDS = ["foto", "bild", "photo", "portrait", "profil", "team", "kontakt", "bewerbung"];

    /** Höchstzahl neuer Ansprechpartner je ergänzter Seite (Kontaktseiten listen oft ein ganzes Team). */
    static MAX_SUPPLEMENT_CONTACTS = 5;

    /** Höchstzahl ergänzter Sätze der Firmenbeschreibung je Seite. */
    static MAX_SUPPLEMENT_SENTENCES = 5;

    /** Zeilen, die das Menü einer Website einleiten oder selbst Menü sind. */
    static NAVIGATION_LINES = ["navigation überspringen", "zum inhalt springen", "zum inhalt", "zur navigation", "skip to content", "skip navigation", "menü", "menu", "hauptmenü", "navigation"];

    /** Typische Menüpunkte einer Firmenwebsite - erst wenn einer davon vorkommt, gilt eine Folge als Menü. */
    static MENU_WORDS = ["home", "startseite", "über uns", "unternehmen", "leistungen", "produkte", "lösungen", "services", "service", "referenzen", "projekte", "karriere", "jobs", "stellenangebote", "news", "aktuelles", "presse", "blog", "kontakt", "kontakt aufnehmen", "anfahrt", "wegbeschreibung", "team", "impressum", "datenschutz", "standorte", "downloads", "faq", "shop", "login", "suche", "about", "about us", "careers", "contact", "products", "solutions"];

    /** Ein Menüpunkt hat höchstens so viele Wörter und kein Satzzeichen am Ende. */
    static MENU_ITEM_MAX_WORDS = 3;

    /**
     * Menü einer Website: die Folge kurzer Zeilen am Anfang des Textes ("Wegbeschreibung", "Leistungen",
     * "Karriere", "Tie7 Space"), bevor der eigentliche Inhalt beginnt - mindestens zwei solcher Zeilen, und
     * mindestens zwei davon typische Menüpunkte (MENU_WORDS) oder ein Hinweis wie "Navigation überspringen".
     * Eine Aufzählung am Anfang ("Java", "Python", "Cloud") ist so kein Menü; kurze Zeilen weiter unten
     * (Aufzählungen, Zwischenüberschriften) werden nie entfernt.
     * @param {string} text Text der Seite (Zeilen).
     * @returns {Set<string>} Menüpunkte.
     */
    static menuLines(text) {
        const lines = String(text ?? "").split(/\n+/).map(line => line.trim()).filter(Boolean);
        const run = [];
        for (const line of lines) {
            const lower = line.toLowerCase();
            if (ImportConstants.NAVIGATION_LINES.includes(lower)) {
                run.push(line);
                continue;
            }
            const isItem = line.split(/\s+/).length <= ImportConstants.MENU_ITEM_MAX_WORDS && !/[.!?:,;]$/.test(line) && !/https?:\/\/|www\./i.test(line);
            if (!isItem) break;
            run.push(line);
        }
        const lower = run.map(line => line.toLowerCase());
        const marked = lower.some(line => ImportConstants.NAVIGATION_LINES.includes(line));
        const menuWords = lower.filter(line => ImportConstants.MENU_WORDS.includes(line)).length;
        if (run.length >= 2 && (marked || menuWords >= 2)) return new Set(run);
        return new Set(run.filter(line => ImportConstants.NAVIGATION_LINES.includes(line.toLowerCase())));
    }

    /** Anzeige im Kopfbereich (rechts unten): Element und Dauer, die das Ergebnis stehen bleibt. */
    static STATUS_SELECTOR = "#importStatusBar";
    static STATUS_HIDE_MS = 3000;

    /** Jede Meldung der Anzeige bleibt mindestens so lange stehen (sonst sieht man schnelle Schritte nicht). */
    static STATUS_MIN_VISIBLE_MS = 600;

    /** Wartet die App auf die Info-Seite vom Lesezeichen: Zeitzugabe zur Wartezeit des Lesezeichens, dann Abbruch. */
    static SIDE_WAIT_EXTRA_MS = 5000;

    /** Wartezeit auf das Bookmarklet, danach wird die URL über den Server abgerufen. */
    static FALLBACK_DELAY_MS = 5000;
    /** Bei Jobbörsen ohne Server-Abruf (z. B. LinkedIn) länger auf das Lesezeichen warten, dann nur ein Hinweis. */
    static FALLBACK_DELAY_FORBIDDEN_MS = 15000;
    static HINT_MS = 20000;

    /** Überschriften, über die der relevante Bereich der Anzeige gefunden wird. */
    static ANCHOR_PHRASES = ["Details zum Jobangebot"];

    /** Zweiter Anker: Geschlechtsangabe im Titel, z. B. (m/w/d), (w/m/x), (m|w|d). */
    static ANCHOR_GENDER_REGEX = /\(\s*[mwdfxi]\s*[\/|:]\s*[mwdfxi](?:\s*[\/|:]\s*[mwdfxi])?\s*\)/i;

    /** Überschriften sind kurz: Text des Elements höchstens so lang. */
    static HEADING_MAX_CHARS = 80;

    /** Überschriften in diesen Elementen sind Navigation oder Bedienung, keine Abschnitte der Anzeige. */
    static HEADING_EXCLUDE_SELECTOR = "a, button, label, nav, footer, [role='navigation'], [role='contentinfo']";

    /** Titel (h1 / "(m/w/d)") in Navigation oder Fußbereich zählen nicht. */
    static TITLE_EXCLUDE_SELECTOR = "nav, footer, [role='navigation'], [role='contentinfo']";

    /**
     * Der Bereich darf beim Erweitern um weitere Überschriften höchstens um diesen Faktor wachsen.
     * Schützt bei Seiten mit Trefferliste neben der Anzeige davor, dass die ganze Seite übernommen wird.
     */
    static GROWTH_LIMIT = 4;

    /**
     * Kopfbereich der Anzeige (Titel, Firma, Ort, Arbeitsmodell, Beschäftigungsart): Liegt er außerhalb des
     * erkannten Bereichs, wird er anhand des Titels aus den Zeilen vor dem Bereich nachgeholt.
     * HEADER_SCAN = Zeilen am Anfang des Bereichs, in denen ein Titel schon vorhanden sein darf,
     * HEADER_LOOKBACK = so viele Zeilen vor dem Bereich wird der Titel gesucht, HEADER_MAX_LINES = längster Kopfbereich.
     */
    static HEADER_SCAN = 12;
    static HEADER_LOOKBACK = 40;
    static HEADER_MAX_LINES = 14;

    /** Eine Titelzeile ist kurz. */
    static TITLE_LINE_MAX_CHARS = 100;

    /** Trennt im Seitentitel (<title>) den Stellentitel von Firma und Jobbörse: "Titel | Firma | LinkedIn". */
    /** Liefert die Seite weniger als diesen Anteil des Textes der strukturierten Stellendaten, gilt deren Text. */
    static STRUCTURED_MIN_SHARE = 0.5;

    static TITLE_SEPARATOR_REGEX = /\s[|–—-]\s/;

    /** Weiterleitungs-Links (z. B. LinkedIn "Bewerben"): der echte Link steckt im Parameter "url". */
    static REDIRECT_PATH_REGEX = /\/(?:safety\/go|redir\/redirect|away)\/?$/i;

    /** Ein übergeordnetes Element gilt als Anzeigenbereich, sobald es so viel Text enthält. */
    static MIN_CONTAINER_TEXT = 1500;

    /** Beschriftungen von "Mehr anzeigen"-Knöpfen (ohne Auslassungspunkte, klein geschrieben). */
    static EXPAND_LABELS = BrowserConstants.EXPAND_LABELS;

    /** Wartezeit nach dem Aufklappen, bis die Seite den vollen Text eingesetzt hat. */
    static EXPAND_WAIT_MS = 1000;

    /** Endet eine Zeile so, ist der Text gekürzt (…, ... und optional "mehr"). */
    static TRUNCATED_REGEX = /\s*(?:…|\.{3})\s*(?:mehr|more)?\s*$/i;

    /** Zeilen, die nur ein Aufklapp-Knopf sind und nicht zum Text gehören. */
    static EXPAND_LINE_REGEX = /^(?:…|\.{3})?\s*(?:mehr(?: anzeigen| lesen)?|weiterlesen|show more|see more|read more)\s*(?:…|\.{3})?$/i;

    /** Mindestlänge des Zeilenanfangs, mit dem eine gekürzte Zeile im Volltext gesucht wird. */
    static MIN_STEM = 25;

    /** Versteckte Elemente (LinkedIn legt seine Daten in <code style="display: none"> ab). Ohne Layout erkennbar. */
    static HIDDEN_SELECTOR = "[hidden], [style*='display:none'], [style*='display: none'], code[id^='bpr-guid'], code[id^='datalet']";

    /** Zeilen, die keine Anzeige sind: Daten (JSON), interne Kennungen, Bewerberzahlen der Jobbörse ("11 Bewerber:innen"). */
    static JUNK_LINE_REGEX = /^\s*[{[]\s*"|^urn:li:|^bpr-guid|im vergleich zu \d+\s+bewerber|\b\d+\+?\s+(?:bewerber(?::|\*|_)?(?:innen)?|kandidat(?::|\*|_)?(?:innen)?|applicants?)\b/i;

    /** Elemente, die nie Teil der Anzeige sind. */
    static REMOVE_TAGS = ["script", "style", "noscript", "template", "svg", "iframe", "canvas"];

    /** Cookie-/Einwilligungs-Banner und Dialoge, die über der Seite liegen (werden vor der Bereichssuche entfernt). */
    static BANNER_SELECTOR = [
        "[id*='cookie' i]", "[class*='cookie' i]",
        "[id*='consent' i]", "[class*='consent' i]",
        "[id*='gdpr' i]", "[class*='gdpr' i]",
        "[id*='onetrust' i]", "[id^='usercentrics' i]",
        "[id*='global-alert' i]", "[class*='global-alert' i]",
        "[role='dialog']", "[aria-modal='true']"
    ].join(",");

    /** Banner sind kurz; längere Elemente sind Inhalt und werden nie entfernt. */
    static BANNER_MAX_TEXT = 4000;

    /** Zeilen, wie sie auf Cookie-Abfragen und Anmeldeseiten stehen. */
    static WALL_LINE_REGEX = /cookie|akzeptier|ablehnen|zustimm|einwillig|consent|datenschutz|privacy|anmelden|einloggen|sign in|log in|jetzt beitreten|join now|registrier|nutzungsbedingungen|user agreement|authwall/i;

    /** Besteht der Text zu mindestens diesem Anteil aus solchen Zeilen (oder ist er leer), ist es keine Inhaltsseite. */
    static WALL_SHARE = 0.4;

    /** Zusätzlich zur Info-Seite: die Firmenseite selbst (öffentliche Übersicht), falls die Info-Seite gesperrt ist. */
    static COMPANY_HOME_SUFFIX = "/";

    /** Beschriftungen, die das Bookmarklet automatisch bestätigt (gemeinsam mit dem Browser-Abruf des Servers). */
    static COOKIE_ACCEPT_LABELS = BrowserConstants.COOKIE_ACCEPT_LABELS;

    /** Trennzeichen zwischen Angaben in einer Zeile (z. B. "Osnabrück · Vor 2 Monaten · 20 Bewerber"). */
    static LINE_SEPARATOR_REGEX = /\s*[·•]\s*/;

    /** Reine Textauszeichnung ohne Zeilenumbruch. Alle anderen Tags (auch a, span) beginnen eine neue Zeile. */
    static INLINE_TAGS = new Set([
        "abbr", "b", "bdi", "bdo", "cite", "code", "em", "i", "kbd", "mark",
        "q", "s", "samp", "small", "strong", "sub", "sup", "u", "var", "wbr"
    ]);
}
