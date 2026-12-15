/**
 * Rechtschreib- und Grammatikprüfung für Anschreiben und E-Mail mit LanguageTool.
 * - Öffentliche, kostenlose Schnittstelle (api.languagetool.org): nur auf Knopfdruck - LanguageTool erlaubt dort
 *   keine automatischen Anfragen (Grenzen: 20 Anfragen und 75 KB je Minute und IP, 20 KB je Anfrage).
 *   Der Browser fragt direkt an (eigene IP, eigenes Limit); klappt das nicht, über den eigenen Server (/api/spellcheck).
 * - Eigener LanguageTool-Server (Admin: LANGUAGETOOL_URL): über /api/spellcheck, dann auch automatisch nach einer Pause.
 *
 * Mehrere Bereiche (Betreff, Brieftext, E-Mail) gehen in einer Anfrage, getrennt durch Leerzeilen; die Fundstellen
 * werden den Bereichen wieder zugeordnet. Reine Funktionen (ohne DOM) für Tests: join, split, shift.
 */
export class SpellCheck {
    static PUBLIC_URL = "https://api.languagetool.org/v2/check";
    static MAX_CHARS = 19000;
    static SEPARATOR = "\n\n";

    /**
     * @param {{id: string, label: string, text: string}[]} segments Bereiche.
     * @returns {{text: string, ranges: {id: string, label: string, start: number, end: number}[]}} Gesamttext.
     */
    static join(segments) {
        let text = "";
        const ranges = [];
        segments.filter(segment => String(segment.text ?? "").trim()).forEach(segment => {
            if (text) text += SpellCheck.SEPARATOR;
            const start = text.length;
            text += segment.text;
            ranges.push({ id: segment.id, label: segment.label, start, end: text.length });
        });
        return { text, ranges };
    }

    /**
     * Fundstellen von LanguageTool den Bereichen zuordnen.
     * @param {object[]} matches Antwort (matches) von LanguageTool.
     * @param {{text: string, ranges: object[]}} joined Ergebnis von join.
     * @returns {{key: string, segment: string, label: string, offset: number, length: number, found: string,
     *            message: string, category: string, replacements: string[], before: string, after: string}[]} Fundstellen.
     */
    static split(matches, joined) {
        const result = [];
        (matches ?? []).forEach((match, index) => {
            const range = joined.ranges.find(item => match.offset >= item.start && match.offset + match.length <= item.end);
            if (!range) return;
            const offset = match.offset - range.start;
            const segmentText = joined.text.slice(range.start, range.end);
            result.push({
                key: `m${index}`,
                segment: range.id,
                label: range.label,
                offset,
                length: match.length,
                found: segmentText.slice(offset, offset + match.length),
                message: String(match.message ?? match.shortMessage ?? "Möglicher Fehler"),
                category: String(match.rule?.category?.name ?? ""),
                replacements: (match.replacements ?? []).map(item => item.value).filter(value => typeof value === "string").slice(0, 5),
                before: segmentText.slice(Math.max(0, offset - 40), offset),
                after: segmentText.slice(offset + match.length, offset + match.length + 40)
            });
        });
        return result;
    }

    /** Rechtsformen, vor denen ein Firmenname steht ("Hansaglo GmbH", "Muster & Co. KG"). */
    static LEGAL_FORM = /(?:^|[\s(])(?:gGmbH|GmbH|mbH|AG|KGaA|KG|OHG|GbR|UG|SE|PartG|e\.\s?K\.|e\.\s?V\.|eG|Co\.\s?KG|Inc\.?|Ltd\.?|LLC|Corp\.?|S\.A\.|B\.V\.|N\.V\.|S\.p\.A\.|AB|A\/S|SAS|SARL|Holding)(?=$|[\s,.;:)!?])/gu;

    /** Wort sieht nach einem Namen aus: "G&S", "SatConnect", "iPhone", "SAP", "H2O". */
    static NAME_LIKE = /^(?:\S*&\S*|\p{L}*\p{Ll}\p{Lu}\p{L}*|\p{Lu}{2,}\p{L}*|\p{L}+\d[\p{L}\d]*|\d+\p{L}[\p{L}\d]*)$/u;

    /**
     * Rechtschreib-Fundstellen in Namen entfernen (Grammatik bleibt):
     * - bekannte Namen (Firma, Ansprechpartner, Absender), wo sie im Text stehen
     * - bis zu vier Wörter direkt vor einer Rechtsform (GmbH, AG, KG ...)
     * - Wörter, die nach einem Namen aussehen (mit &, Großbuchstaben im Wort, nur Großbuchstaben, mit Ziffern)
     * @param {object[]} matches Antwort von LanguageTool (offset/length im Gesamttext).
     * @param {string} text Gesamttext.
     * @param {string[]} [names] Bekannte Namen.
     * @returns {object[]} Fundstellen ohne Namen.
     */
    static ignoreNames(matches, text, names = []) {
        const value = String(text ?? "");
        const spans = [];
        const escape = word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        names.map(name => String(name ?? "").trim()).filter(name => name.length >= 2).forEach(name => {
            const pattern = new RegExp(escape(name).replace(/\s+/g, "\\s+"), "giu");
            for (const found of value.matchAll(pattern)) spans.push([found.index, found.index + found[0].length]);
        });
        for (const found of value.matchAll(SpellCheck.LEGAL_FORM)) {
            const formStart = found.index + (found[0].length - found[0].trimStart().length);
            // Bis zu vier Wörter davor (Großbuchstabe, &, Bindestrich, Ziffern), nicht über Satzzeichen/Zeilen hinweg
            const before = value.slice(Math.max(0, formStart - 80), formStart);
            const name = before.match(/((?:[\p{Lu}\d&][\p{L}\d&.'-]*[ \t]+(?:&[ \t]+)?){1,4})$/u);
            const start = name ? formStart - name[1].length : formStart;
            spans.push([start, found.index + found[0].length]);
        }
        const isSpelling = match => {
            const rule = match.rule ?? {};
            return rule.issueType === "misspelling" || rule.category?.id === "TYPOS" || /SPELL|MORFOLOGIK/i.test(String(rule.id ?? ""));
        };
        return (matches ?? []).filter(match => {
            if (!isSpelling(match)) return true;
            const start = match.offset;
            const end = match.offset + match.length;
            if (spans.some(([from, to]) => start >= from && end <= to)) return false;
            return !SpellCheck.NAME_LIKE.test(value.slice(start, end));
        });
    }

    /**
     * Nach einer Ersetzung: spätere Fundstellen im selben Bereich verschieben, überlappende entfernen.
     * @returns {object[]} Neue Liste (ohne die angewendete Fundstelle).
     */
    static shift(matches, applied, replacement) {
        const diff = replacement.length - applied.length;
        return matches
            .filter(match => match.key !== applied.key)
            .filter(match => match.segment !== applied.segment
                || match.offset + match.length <= applied.offset
                || match.offset >= applied.offset + applied.length)
            .map(match => match.segment === applied.segment && match.offset >= applied.offset + applied.length
                ? { ...match, offset: match.offset + diff }
                : match);
    }

    /**
     * Text prüfen lassen.
     * @param {string} text Text.
     * @param {{own?: boolean, fetch?: Function}} [options] own = eigener LanguageTool-Server (über /api/spellcheck).
     * @returns {Promise<object[]>} matches.
     */
    static async check(text, options = {}) {
        const fetchImpl = options.fetch ?? globalThis.fetch;
        const value = String(text ?? "");
        if (value.length > SpellCheck.MAX_CHARS) throw new Error("Der Text ist zu lang für die Prüfung.");
        if (!options.own) {
            try {
                const response = await fetchImpl(SpellCheck.PUBLIC_URL, {
                    method: "POST",
                    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
                    body: new URLSearchParams({ text: value, language: "de-DE" }).toString()
                });
                if (response.status === 429) throw Object.assign(new Error("Zu viele Prüfungen in kurzer Zeit. Bitte eine Minute warten."), { final: true });
                if (response.ok) return (await response.json()).matches ?? [];
            } catch (error) {
                if (error.final) throw error;
                // Browser darf nicht direkt anfragen (z.B. Netzwerk, Firmen-Proxy): über den eigenen Server
            }
        }
        let response;
        try {
            response = await fetchImpl("/api/spellcheck", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: value })
            });
        } catch {
            throw new Error("Die Rechtschreibprüfung ist gerade nicht erreichbar.");
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Die Rechtschreibprüfung ist gerade nicht erreichbar.");
        return data.matches ?? [];
    }
}
