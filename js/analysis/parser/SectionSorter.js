import { SectionPart } from "./SectionPart.js";
import { SectionSortConstants } from "../../constants/SectionSortConstants.js";

/**
 * Sortiert Fließtext in die richtige Gruppe (siehe SectionSortConstants): Überschriften bestimmen den Abschnitt,
 * aber eine Anzeige mischt oft - die Jobvorstellung steht unter "Ihr Profil", die Vergütung unter den Anforderungen.
 *
 * - Fließtext-Zeilen (ab PROSE_MIN_WORDS Wörtern) am Anfang der Anzeige (Kopfbereich) und am Anfang eines
 *   Aufgaben- oder Anforderungsabschnitts bekommen Punkte je Gruppe (Jobvorstellung, Firma, Sonstiges, Anforderung,
 *   Aufgabe) und wandern in die Gruppe mit den meisten Punkten.
 * - Zeilen zu Vergütung/Tarif und Bewerbungshinweisen wandern aus Anforderungen/Aufgaben nach Sonstiges.
 * Reine Funktionen (auch in Node testbar).
 */
export class SectionSorter {
    static words(line) {
        return String(line ?? "").trim().split(/\s+/).filter(Boolean).length;
    }

    static isProse(line) {
        return SectionSorter.words(line) >= SectionSortConstants.PROSE_MIN_WORDS;
    }

    /**
     * Stichpunkt statt Satz: endet ohne Satzzeichen mit einem klein geschriebenen Verb im Infinitiv
     * ("... über den gesamten Entwicklungsprozess hinweg betreuen") - typisch für Aufgabenlisten.
     */
    static isListItem(line) {
        const text = String(line ?? "").trim();
        if (/[.!?:]$/.test(text)) return false;
        const last = text.split(/\s+/).pop() ?? "";
        return /^\p{Ll}[\p{L}-]*(?:en|ern|eln)$/u.test(last);
    }

    /** Punkte je Gruppe für eine Zeile. */
    static scores(line) {
        const text = String(line ?? "").trim().toLowerCase();
        const result = {};
        for (const [group, cues] of Object.entries(SectionSortConstants.CUES)) {
            result[group] = cues.reduce((sum, [pattern, weight]) => sum + (pattern.test(text) ? weight : 0), 0);
        }
        return result;
    }

    static best(line, allowed) {
        const scores = SectionSorter.scores(line);
        return allowed.reduce((best, group) => (scores[group] > (scores[best] ?? -1) ? group : best), allowed[0]);
    }

    static ensure(sections, name) {
        sections[name] ??= new SectionPart(name);
        return sections[name];
    }

    static move(sections, name, lines, front = false) {
        if (!lines.length) return;
        const target = SectionSorter.ensure(sections, name);
        target.lines = front ? [...lines, ...target.lines] : [...target.lines, ...lines];
    }

    /**
     * @param {object} sections Abschnitte aus dem SectionParser (werden angepasst).
     * @param {number} headerLines Zeilen am Anfang des allgemeinen Teils, die Kopfbereich sind (Titel, Firma, Ort).
     */
    static sort(sections, headerLines = 3) {
        // 1. Allgemeiner Teil: Fließtext nach dem Kopfbereich ist Jobvorstellung oder Firmenvorstellung
        const general = sections.general;
        if (general?.lines?.length) {
            const keep = [];
            const intro = [];
            const company = [];
            const other = [];
            general.lines.forEach((line, index) => {
                if (index < headerLines || !SectionSorter.isProse(line)) {
                    keep.push(line);
                    return;
                }
                const group = SectionSorter.best(line, ["intro", "companyInformation", "other"]);
                (group === "intro" ? intro : group === "companyInformation" ? company : other).push(line);
            });
            general.lines = keep;
            // Der allgemeine Teil steht vorne in der Anzeige: seine Zeilen kommen vor die schon vorhandenen
            SectionSorter.move(sections, "intro", intro, true);
            SectionSorter.move(sections, "companyInformation", company, true);
            SectionSorter.move(sections, "other", other, true);
        }

        // 2. Aufgaben und Anforderungen: Fließtext am Anfang (vor der ersten Aufzählung) und Vergütung/Bewerbung
        for (const name of ["tasks", "qualifications"]) {
            const section = sections[name];
            if (!section?.lines?.length) continue;
            const keep = [];
            const moved = { intro: [], companyInformation: [], other: [] };
            // Aufzählung ohne Zeichen ("Du bist ...", "Du nutzt ...", "Du sammelst ..."): ganze Liste bleibt
            let listStarted = SectionSorter.isSentenceList(section.lines);
            for (const line of section.lines) {
                const scores = SectionSorter.scores(line);
                // Vergütung, Tarif, Bewerbungshinweise gehören nie zu Aufgaben oder Anforderungen
                if (scores.other >= 4 && scores.other > scores[name]) {
                    moved.other.push(line);
                    continue;
                }
                if (!listStarted && SectionSorter.isProse(line) && !SectionSorter.isListItem(line)) {
                    const group = SectionSorter.best(line, [name, "intro", "companyInformation", "other"]);
                    if (group !== name) {
                        moved[group].push(line);
                        continue;
                    }
                }
                if (!SectionSorter.isProse(line)) listStarted = true;
                keep.push(line);
            }
            section.lines = keep;
            SectionSorter.move(sections, "intro", moved.intro);
            SectionSorter.move(sections, "companyInformation", moved.companyInformation);
            SectionSorter.move(sections, "other", moved.other);
        }
        return sections;
    }

    /**
     * Mehrere Zeilen, die gleich beginnen ("Du ...", "Sie ...", "Ihr ..."): eine Aufzählung, deren Zeichen beim
     * Übernehmen verloren gingen.
     * @param {string[]} lines Zeilen eines Abschnitts.
     */
    static isSentenceList(lines) {
        const starts = (lines ?? []).map(line => String(line).trim().split(/\s+/)[0]?.toLowerCase() ?? "");
        const counts = {};
        for (const word of starts) if (["du", "sie", "ihr", "wir", "you"].includes(word)) counts[word] = (counts[word] ?? 0) + 1;
        const most = Math.max(0, ...Object.values(counts));
        return most >= 3 && most >= starts.length * 0.6;
    }

    /** Tarif/Eingruppierung aus den Zeilen ("Tarifgruppe 6 bis außertariflich") oder "". */
    static tariff(lines) {
        for (const line of lines ?? []) {
            const match = String(line).match(SectionSortConstants.TARIFF_REGEX);
            if (match) return match[0].replace(/\s+/g, " ").trim();
        }
        return "";
    }
}
