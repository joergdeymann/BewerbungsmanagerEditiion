import { JobBoardConstants } from "../../shared/JobBoardConstants.js";

/**
 * Kurzbezeichnung der Quelle eines übernommenen Textes und Wortsuche darüber (Bearbeiten → Import).
 * Reine Funktionen (auch in Node testbar).
 */
export class ImportSource {
    /**
     * @param {{url?: string, supplement?: boolean}} entry Übernommener Text.
     * @returns {string} z.B. "LinkedIn · Stelle", "LinkedIn · Firma", "StepStone · Stelle", "Personio · Karriereseite", "gs-it-group.com · Firmenwebsite", "eingefügt".
     */
    static label(entry) {
        let url;
        try {
            url = entry?.url ? new URL(entry.url) : null;
        } catch {
            url = null;
        }
        if (!url) return entry?.supplement ? "Firmenwebsite" : "eingefügt";
        const host = url.hostname.replace(/^www\./i, "").toLowerCase();
        if (/(^|\.)linkedin\.com$/.test(host)) {
            const path = url.pathname.toLowerCase();
            if (path.startsWith("/company/") || path.startsWith("/school/")) return "LinkedIn · Firma";
            if (path.startsWith("/jobs/")) return "LinkedIn · Stelle";
            if (path.startsWith("/in/")) return "LinkedIn · Profil";
            return "LinkedIn";
        }
        const board = JobBoardConstants.find(url.href);
        if (board) return board.kind === "ats" ? `${board.name} · Karriereseite` : `${board.name} · Stelle`;
        return entry?.supplement ? `${host} · Firmenwebsite` : host;
    }

    /**
     * Fundstellen eines Suchworts (ohne Groß-/Kleinschreibung).
     * @param {string} text Text.
     * @param {string} term Suchwort.
     * @param {number} [context] Zeichen davor/danach.
     * @param {number} [max] Höchstzahl zurückgegebener Ausschnitte.
     * @returns {{count: number, snippets: {before: string, match: string, after: string}[]}}
     */
    static find(text, term, context = 60, max = 5) {
        const value = String(text ?? "");
        const needle = String(term ?? "").trim().toLowerCase();
        if (!needle) return { count: 0, snippets: [] };
        const lower = value.toLowerCase();
        const snippets = [];
        let count = 0;
        let index = lower.indexOf(needle);
        while (index >= 0) {
            count++;
            if (snippets.length < max) {
                const flat = part => part.replace(/\s+/g, " ");
                const start = Math.max(0, index - context);
                const end = Math.min(value.length, index + needle.length + context);
                snippets.push({
                    before: (start > 0 ? "…" : "") + flat(value.slice(start, index)),
                    match: value.slice(index, index + needle.length),
                    after: flat(value.slice(index + needle.length, end)) + (end < value.length ? "…" : "")
                });
            }
            index = lower.indexOf(needle, index + needle.length);
        }
        return { count, snippets };
    }
}
