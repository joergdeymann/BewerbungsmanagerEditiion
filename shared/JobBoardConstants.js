// shared/JobBoardConstants.js
/**
 * Bekannte Jobbörsen und Bewerbermanagement-Systeme (Karriereseiten der Firmen). Von App und Server genutzt.
 *
 * serverFetch - darf der Server die Seite für den Import abrufen?
 *   false     Jobbörsen: ihre Nutzungsbedingungen untersagen automatisches Auslesen. Übernahme nur über das
 *             Lesezeichen "Stelle importieren" - es schickt die Seite, die der Benutzer selbst im Browser
 *             geöffnet hat (wie Kopieren und Einfügen). Der Server lehnt solche Adressen ab (ProxyHandler).
 *   "api"     Arbeitsagentur: Stellendaten über die öffentliche Schnittstelle der Jobsuche (JobBoardHandler).
 *   true      Karriereseiten der Firmen: für Bewerber veröffentlicht, einfacher Abruf erlaubt.
 * Unbekannte Seiten (Firmen-Websites) dürfen wie bisher abgerufen werden.
 *
 * kind: "board" (Jobbörse) oder "ats" (Karriereseite einer Firma über ein Bewerbermanagement-System).
 */
export class JobBoardConstants {
    static BOARDS = [
        { id: "linkedin", name: "LinkedIn", kind: "board", host: /(^|\.)linkedin\.com$/i, serverFetch: false },
        { id: "arbeitsagentur", name: "Arbeitsagentur", kind: "board", host: /(^|\.)arbeitsagentur\.de$/i, serverFetch: "api" },
        { id: "stepstone", name: "StepStone", kind: "board", host: /(^|\.)stepstone\.(de|at|ch|be|nl|fr|com)$/i, serverFetch: false },
        { id: "indeed", name: "Indeed", kind: "board", host: /(^|\.)indeed\.(com|de|at|ch)$/i, serverFetch: false },
        { id: "xing", name: "XING", kind: "board", host: /(^|\.)xing\.com$/i, serverFetch: false },
        { id: "monster", name: "Monster", kind: "board", host: /(^|\.)monster\.(de|at|ch|com)$/i, serverFetch: false },
        { id: "glassdoor", name: "Glassdoor", kind: "board", host: /(^|\.)glassdoor\.(de|at|ch|com)$/i, serverFetch: false },
        { id: "kununu", name: "kununu", kind: "board", host: /(^|\.)kununu\.com$/i, serverFetch: false },
        { id: "stellenanzeigen", name: "stellenanzeigen.de", kind: "board", host: /(^|\.)stellenanzeigen\.de$/i, serverFetch: false },
        { id: "jobware", name: "Jobware", kind: "board", host: /(^|\.)jobware\.de$/i, serverFetch: false },
        { id: "meinestadt", name: "meinestadt.de", kind: "board", host: /(^|\.)meinestadt\.de$/i, serverFetch: false },
        { id: "kimeta", name: "kimeta", kind: "board", host: /(^|\.)kimeta\.de$/i, serverFetch: false },
        { id: "getinit", name: "get in IT", kind: "board", host: /(^|\.)get-in-it\.de$/i, serverFetch: false },
        { id: "absolventa", name: "Absolventa", kind: "board", host: /(^|\.)absolventa\.de$/i, serverFetch: false },
        { id: "stellenonline", name: "Stellenonline", kind: "board", host: /(^|\.)stellenonline\.de$/i, serverFetch: false },
        { id: "jobboersede", name: "Jobbörse.de", kind: "board", host: /(^|\.)jobboerse\.de$/i, serverFetch: false },
        { id: "jobvector", name: "jobvector", kind: "board", host: /(^|\.)jobvector\.de$/i, serverFetch: false },
        { id: "heyjobs", name: "HeyJobs", kind: "board", host: /(^|\.)heyjobs\.(co|de)$/i, serverFetch: false },
        { id: "karriereat", name: "karriere.at", kind: "board", host: /(^|\.)karriere\.at$/i, serverFetch: false },
        { id: "jobsch", name: "jobs.ch", kind: "board", host: /(^|\.)jobs\.ch$/i, serverFetch: false },
        { id: "jobup", name: "jobup.ch", kind: "board", host: /(^|\.)jobup\.ch$/i, serverFetch: false },

        // Karriereseiten der Firmen (Bewerbermanagement-Systeme)
        { id: "personio", name: "Personio", kind: "ats", host: /(^|\.)jobs\.personio\.(de|com)$/i, serverFetch: true },
        { id: "softgarden", name: "softgarden", kind: "ats", host: /(^|\.)softgarden\.(io|de)$/i, serverFetch: true },
        { id: "join", name: "JOIN", kind: "ats", host: /(^|\.)join\.com$/i, serverFetch: true },
        { id: "successfactors", name: "SuccessFactors", kind: "ats", host: /(^|\.)successfactors\.(eu|com)$/i, serverFetch: true },
        { id: "workday", name: "Workday", kind: "ats", host: /(^|\.)myworkdayjobs\.com$/i, serverFetch: true },
        { id: "greenhouse", name: "Greenhouse", kind: "ats", host: /(^|\.)greenhouse\.io$/i, serverFetch: true },
        { id: "lever", name: "Lever", kind: "ats", host: /(^|\.)lever\.co$/i, serverFetch: true },
        { id: "smartrecruiters", name: "SmartRecruiters", kind: "ats", host: /(^|\.)smartrecruiters\.com$/i, serverFetch: true },
        { id: "recruitee", name: "Recruitee", kind: "ats", host: /(^|\.)recruitee\.com$/i, serverFetch: true },
        { id: "rexx", name: "rexx", kind: "ats", host: /(^|\.)rexx-systems\.com$/i, serverFetch: true },
        { id: "dvinci", name: "d.vinci", kind: "ats", host: /(^|\.)dvinci-hr\.com$/i, serverFetch: true },
        { id: "onlyfy", name: "onlyfy", kind: "ats", host: /(^|\.)(onlyfy\.jobs|prescreen\.io)$/i, serverFetch: true },
        { id: "umantis", name: "Haufe umantis", kind: "ats", host: /(^|\.)umantis\.com$/i, serverFetch: true },
        { id: "concludis", name: "concludis", kind: "ats", host: /(^|\.)concludis\.de$/i, serverFetch: true },
        { id: "bitebank", name: "BITE", kind: "ats", host: /(^|\.)b-ite\.(net|de)$/i, serverFetch: true }
    ];

    /** Stellenanzeige der Arbeitsagentur: .../jobsuche/jobdetail/<Referenznummer> (oder ?id=...). */
    static ARBEITSAGENTUR_REF_REGEX = /\/jobsuche\/jobdetail\/([A-Za-z0-9-]{6,40})/i;
    static ARBEITSAGENTUR_REF_VALID = /^[A-Za-z0-9-]{6,40}$/;
    static ARBEITSAGENTUR_PATH = "/api/jobboard/arbeitsagentur";

    /** Hinweis, wenn eine Jobbörse nur über das Lesezeichen übernommen werden darf. */
    static bookmarkletOnly(name) {
        return `${name} erlaubt kein automatisches Auslesen über unseren Server. Öffne die Anzeige im Browser und klicke dort auf das Lesezeichen "Stelle importieren" (es steht im Reiter Import) - dann wird die Seite übernommen, die du selbst geöffnet hast.`;
    }

    static host(url) {
        try {
            return new URL(url).hostname.toLowerCase();
        } catch {
            return "";
        }
    }

    /** @returns {object|null} Eintrag aus BOARDS zur Adresse. */
    static find(url) {
        const host = JobBoardConstants.host(url);
        return host ? JobBoardConstants.BOARDS.find(board => board.host.test(host)) ?? null : null;
    }

    /** false, wenn der Server die Adresse nicht abrufen darf (Jobbörse ohne Erlaubnis). */
    static serverFetchAllowed(url) {
        return JobBoardConstants.find(url)?.serverFetch !== false;
    }

    /** Referenznummer einer Stellenanzeige der Arbeitsagentur oder "". */
    static arbeitsagenturRef(url) {
        if (JobBoardConstants.find(url)?.id !== "arbeitsagentur") return "";
        const match = JobBoardConstants.ARBEITSAGENTUR_REF_REGEX.exec(String(url));
        if (match) return match[1];
        try {
            const id = new URL(url).searchParams.get("id") ?? "";
            return JobBoardConstants.ARBEITSAGENTUR_REF_VALID.test(id) ? id : "";
        } catch {
            return "";
        }
    }
}
