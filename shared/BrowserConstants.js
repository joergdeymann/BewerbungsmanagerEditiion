/**
 * Gemeinsame Konstanten für das Lesen von Seiten im Browser (Lesezeichen "Stelle importieren", Import in der App):
 * Beschriftungen für Cookie-Zustimmung und "mehr", Anzeigedauer von Hinweisen. Von App und Server genutzt.
 * (Der frühere Abruf über ein ferngesteuertes Chrome auf dem Server ist entfernt - LinkedIn und die übrigen
 * Jobbörsen werden nur über das Lesezeichen übernommen, siehe shared/JobBoardConstants.js.)
 */
export class BrowserConstants {
    /** Anzeigedauer längerer Hinweise (Millisekunden). */
    static HINT_DURATION_MS = 20000;

    /** Beschriftungen, die automatisch geklickt werden (Kleinschreibung, ohne Auslassungspunkte). */
    static COOKIE_ACCEPT_LABELS = [
        "alle akzeptieren", "alle cookies akzeptieren", "akzeptieren", "alle zulassen",
        "alles akzeptieren", "alle cookies zulassen", "cookies zulassen", "alle annehmen", "annehmen",
        "zustimmen", "einverstanden", "accept all", "accept all cookies", "accept", "allow all", "accept cookies"
    ];

    static EXPAND_LABELS = [
        "mehr", "mehr anzeigen", "mehr lesen", "weiterlesen", "weiter lesen",
        "alle anzeigen", "alles anzeigen", "ganzen text anzeigen",
        "vollständige beschreibung anzeigen", "beschreibung anzeigen", "stellenbeschreibung anzeigen",
        "show more", "see more", "read more", "view more"
    ];
}
