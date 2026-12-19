import { ImportConstants } from "../constants/ImportConstants.js";
import { ParserConstants } from "../constants/ParserConstants.js";
import { SectionParser } from "../analysis/parser/SectionParser.js";
import { ImageCollector } from "./ImageCollector.js";
import { JobPostingData } from "./JobPostingData.js";
import { JobBoardConstants } from "../../shared/JobBoardConstants.js";

const SHOW_TEXT = 4; // NodeFilter.SHOW_TEXT

/**
 * Holt aus dem HTML einer Stellenanzeige den relevanten Bereich, die Rohdaten
 * (Zeile für Zeile) und die enthaltenen Links.
 */
export class ImportJobPage {

    constructor() {
        // Dieselben Überschriften wie die Analyse (ParserConstants.SECTION_HEADLINES).
        this.sectionParser = new SectionParser(ParserConstants.SECTION_HEADLINES);
    }

    /**
     * @param {string} html Vollständiges HTML der Seite.
     * @param {string} pageUrl Adresse der Seite (für relative Links).
     * @returns {{url: string, source: string, lines: string[], text: string,
     *            links: {href: string, label: string, type: string}[],
     *            images: {src: string, alt: string, title: string, context: string}[], companyAboutUrl: string,
     *            companyUrl: string, blocked: boolean}}
     *          companyAboutUrl / companyUrl = Info-Seite und Hauptseite der Firma, gebildet aus dem
     *          Firmennamen im Link ("" ohne Link). blocked = true, wenn die Seite statt des Inhalts
     *          eine Cookie-Abfrage oder Anmeldung zeigt.
     */
    extract(html, pageUrl) {
        const doc = new DOMParser().parseFromString(html, "text/html");
        const fullLines = this.jobPostingLines(doc);
        // Strukturierte Stellendaten (schema.org JobPosting), die fast alle Jobbörsen und Karriereseiten für die
        // Google-Jobsuche mitliefern: Titel, Firma, Ort, Anstellungsart, Gehalt
        const posting = JobPostingData.find(doc);
        const facts = posting ? JobPostingData.headerLines(posting) : [];
        const board = JobBoardConstants.find(pageUrl);
        const slug = this.companySlug(doc, pageUrl);
        ImageCollector.unwrapNoscript(doc);
        doc.querySelectorAll(`${ImportConstants.REMOVE_TAGS.join(",")},${ImportConstants.HIDDEN_SELECTOR}`).forEach(node => node.remove());

        // Banner zuerst entfernen: Sonst kann eine Überschrift im Banner den Bereich bestimmen.
        this.removeBanners(doc.body);

        const { container, source } = this.findContainer(doc, pageUrl);
        // "Kontakt aufnehmen" mit mailto: die Adresse sichtbar machen, damit sie beim Ansprechpartner landet
        ImportJobPage.showMailtoAddresses(container);

        const rawLines = this.dropJunk(this.toLines(container));
        let lines = this.cutIgnored([...this.headerLines(doc, rawLines, facts), ...this.repairTruncated(rawLines, fullLines)]);
        let origin = source;
        // Seite liefert kaum Text (z. B. Anzeige wird erst nachgeladen), die strukturierten Daten den vollen: die nehmen
        const pageChars = lines.join("").length;
        const dataChars = fullLines.join("").length;
        if (facts.length && dataChars > 0 && pageChars < dataChars * ImportConstants.STRUCTURED_MIN_SHARE) {
            lines = [...facts, ...fullLines];
            origin = "Strukturierte Stellendaten (JobPosting)";
        } else if (facts.length) {
            lines = this.addFacts(lines, facts);
        }
        const links = this.collectLinks(container, pageUrl);
        // Alle Links der Seite (auch Kopf und Fuß): Impressum und Kontakt stehen meist im Fuß, außerhalb des Inhalts
        const siteLinks = doc.body ? this.collectLinks(doc.body, pageUrl) : links;
        const images = ImageCollector.collect(container, pageUrl);
        return {
            url: pageUrl, source: origin, lines, text: lines.join("\n"), links, siteLinks, images,
            board: board?.id ?? "", posting: posting ? JobPostingData.summary(posting) : null,
            facts: posting ? JobPostingData.facts(posting) : null,
            companyAboutUrl: slug ? ImportConstants.COMPANY_URL_BASE + slug + ImportConstants.COMPANY_ABOUT_SUFFIX : "",
            companyUrl: slug ? ImportConstants.COMPANY_URL_BASE + slug + ImportConstants.COMPANY_HOME_SUFFIX : "",
            blocked: this.isWall(lines)
        };
    }

    /**
     * Links "mailto:" ohne Adresse im Text ("Kontakt aufnehmen", "Schreib mir"): Adresse in Klammern anhängen.
     * @param {Element} container Inhalt der Seite.
     */
    static showMailtoAddresses(container) {
        container?.querySelectorAll?.("a[href^='mailto:' i]").forEach(anchor => {
            const address = decodeURIComponent(String(anchor.getAttribute("href") ?? "").slice(7).split("?")[0]).trim();
            if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(address) || anchor.textContent.includes("@")) return;
            anchor.append(` (${address})`);
        });
    }

    /**
     * Ergänzt Angaben aus den strukturierten Daten (Firma, Ort, Anstellungsart, Gehalt), die im Kopf der Seite fehlen:
     * direkt hinter die Titelzeile (oder an den Anfang, wenn kein Titel erkannt ist). Vorhandenes bleibt, wie es ist.
     */
    addFacts(lines, facts) {
        const head = lines.slice(0, ImportConstants.HEADER_SCAN + 6).map(line => line.toLowerCase());
        const [title, ...rest] = facts;
        const missing = rest.filter(fact => !head.some(line => line.includes(fact.toLowerCase())));
        if (!missing.length) return lines;
        const titleIndex = lines.slice(0, ImportConstants.HEADER_SCAN).findIndex(line => line.trim().toLowerCase() === title.toLowerCase());
        if (titleIndex >= 0) return [...lines.slice(0, titleIndex + 1), ...missing, ...lines.slice(titleIndex + 1)];
        const hasTitle = head.some(line => line.includes(title.toLowerCase()));
        return [...(hasTitle ? [] : [title]), ...missing, ...lines];
    }

    /** Entfernt Datenzeilen (JSON) und interne Kennungen, die eine Seite versteckt mitliefert. */
    dropJunk(lines) {
        return lines.filter(line => !ImportConstants.JUNK_LINE_REGEX.test(line));
    }

    /**
     * Cookie-Abfrage oder Anmeldeseite: kein Text oder überwiegend Zeilen, wie sie dort stehen.
     * @param {string[]} lines Zeilen des Bereichs.
     * @returns {boolean} true, wenn die Seite keinen Inhalt liefert.
     */
    isWall(lines) {
        if (!lines.length) return true;

        const wall = lines.filter(line => ImportConstants.WALL_LINE_REGEX.test(line)).length;
        return wall / lines.length >= ImportConstants.WALL_SHARE;
    }

    /**
     * Firmenname aus dem ersten Firmenlink der Seite (linkedin.com/company/<firmenname>/...).
     * Auf einer Firmenseite selbst: "".
     * @param {Document} doc Geparste Seite.
     * @param {string} pageUrl Adresse der Seite.
     * @returns {string} Firmenname im Link oder "".
     */
    companySlug(doc, pageUrl) {
        if (ImportConstants.COMPANY_SLUG_REGEX.test(pageUrl ?? "")) return "";

        const base = this.parseUrl(pageUrl);
        for (const anchor of doc.querySelectorAll("a[href]")) {
            const url = this.parseUrl(anchor.getAttribute("href").trim(), base);
            const slug = url?.href.match(ImportConstants.COMPANY_SLUG_REGEX)?.[1];
            if (slug) return slug;
        }
        return "";
    }

    /**
     * Liest den vollständigen Anzeigentext aus den strukturierten Daten der Seite
     * (JSON-LD, Typ JobPosting). Leer, wenn die Seite keine liefert.
     * @returns {string[]}
     */
    jobPostingLines(doc) {
        const lines = [];
        doc.querySelectorAll("script[type='application/ld+json']").forEach(node => {
            let data;
            try { data = JSON.parse(node.textContent); } catch { return; }

            this.flatten(data).filter(item => this.isJobPosting(item) && typeof item.description === "string")
                .forEach(item => {
                    const part = new DOMParser().parseFromString(item.description, "text/html");
                    lines.push(...this.toLines(part.body));
                });
        });
        return lines;
    }

    flatten(data) {
        if (Array.isArray(data)) return data.flatMap(item => this.flatten(item));
        if (data && typeof data === "object") return [data, ...this.flatten(data["@graph"] ?? [])];
        return [];
    }

    isJobPosting(item) {
        const type = item["@type"];
        return Array.isArray(type) ? type.includes("JobPosting") : type === "JobPosting";
    }

    /**
     * Ersetzt gekürzte Zeilen ("Wir suchen …") durch die volle Zeile aus den
     * strukturierten Daten und entfernt reine "mehr"-Knöpfe.
     */
    repairTruncated(lines, fullLines) {
        const norm = text => text.toLowerCase().replace(/\s+/g, " ");

        return lines
            .filter(line => !ImportConstants.EXPAND_LINE_REGEX.test(line))
            .map(line => {
                if (!ImportConstants.TRUNCATED_REGEX.test(line)) return line;

                const stem = norm(line.replace(ImportConstants.TRUNCATED_REGEX, ""));
                if (stem.length < ImportConstants.MIN_STEM) return line;

                const full = fullLines.find(candidate => norm(candidate).startsWith(stem));
                return full ?? line;
            });
    }

    /**
     * Bestimmt den Anzeigenbereich: Ausgangspunkt ist der Anker "Details zum Jobangebot".
     * Erweitert wird um den nächstgelegenen Stellentitel und alle Abschnittsüberschriften
     * (ParserConstants.SECTION_HEADLINES) - jeweils auf das kleinste gemeinsame
     * Elternelement. Ohne Anker: Titel bzw. erste Überschrift; ohne beides die ganze Seite.
     */
    findContainer(doc, pageUrl) {
        const body = doc.body;

        // Eine Firmenseite ist selbst der Inhalt: ganze Seite (ohne Banner).
        if (ImportConstants.COMPANY_SLUG_REGEX.test(pageUrl ?? "")) return { container: body, source: "Firmenseite" };

        const phrase = this.findByPhrase(body);
        const titles = this.titleCandidates(body);
        const headings = this.headingCandidates(body);

        const seed = phrase ?? titles[0] ?? headings[0];
        if (!seed) return { container: body, source: "Ganze Seite (kein Anker gefunden)" };

        const extras = [...headings];
        const title = this.nearest(seed, titles);
        if (title) extras.push(title);
        extras.sort((a, b) => this.depth(this.commonAncestor(seed, b)) - this.depth(this.commonAncestor(seed, a)));

        let container = this.climb(seed, body);
        let added = 0;

        for (const element of extras) {
            if (container.contains(element)) continue;

            const next = this.commonAncestor(container, element);
            if (!next || next === doc.documentElement) continue;
            if (next.textContent.length > container.textContent.length * ImportConstants.GROWTH_LIMIT) continue;

            container = next;
            added++;
        }

        const start = phrase ? "Details zum Jobangebot" : (titles[0] ? "Titel" : "Überschrift");
        return { container, source: `${start} + ${added} Erweiterung(en)` };
    }

    /**
     * Holt den Kopfbereich der Anzeige (Titel, Firma, Ort, Arbeitsmodell, Beschäftigungsart), wenn er nicht
     * im erkannten Bereich liegt: ab der letzten Titelzeile vor dem Bereich bis zu dessen Anfang.
     * @param {Document} doc
     * @param {string[]} rawLines Zeilen des erkannten Bereichs.
     * @returns {string[]} Zeilen des Kopfbereichs (leer, wenn der Titel schon im Bereich steht).
     */
    headerLines(doc, rawLines, facts = []) {
        if (rawLines.length < 2) return [];

        const hints = this.titleHints(doc);
        if (rawLines.slice(0, ImportConstants.HEADER_SCAN).some(line => this.isTitleLine(line, hints))) return [];

        const all = this.dropJunk(this.toLines(doc.body));
        const start = all.findIndex((line, i) => line === rawLines[0] && all[i + 1] === rawLines[1]);
        // Ohne Kopfbereich vor dem Text: der Titel aus den strukturierten Daten (Firma, Ort usw. ergänzt addFacts)
        if (start <= 0) return facts.length ? [facts[0]] : this.titleFromDocument(hints);

        // Erst sichere Treffer (h1, Seitentitel), dann "(m/w/d)": Karten anderer Stellen in einer Trefferliste haben meist nur Letzteres.
        for (const strict of [true, false]) {
            for (let i = start - 1; i >= Math.max(0, start - ImportConstants.HEADER_LOOKBACK); i--) {
                if (this.isTitleLine(all[i], hints, strict)) return all.slice(i, start).slice(0, ImportConstants.HEADER_MAX_LINES);
            }
        }
        return facts.length ? [facts[0]] : this.titleFromDocument(hints);
    }

    /** Titel-Hinweise der Seite: Text aller h1 und erster Teil des Seitentitels ("Titel | Firma | LinkedIn"). */
    titleHints(doc) {
        const h1 = new Set([...doc.body.querySelectorAll("h1")].map(element => element.textContent.replace(/\s+/g, " ").trim()));
        const segment = (doc.title ?? "").split(ImportConstants.TITLE_SEPARATOR_REGEX)[0].replace(/^\(\d+\)\s*/, "").trim();
        return { h1, segment };
    }

    /**
     * Eine Titelzeile ist kurz und ein h1, der Seitentitel oder (nicht strikt) hat eine Geschlechtsangabe (m/w/d).
     * @param {string} line
     * @param {{h1: Set<string>, segment: string}} hints
     * @param {boolean} [strict] Nur h1 und Seitentitel gelten.
     */
    isTitleLine(line, hints, strict = false) {
        const value = (line ?? "").trim();
        if (!value || value.length > ImportConstants.TITLE_LINE_MAX_CHARS) return false;

        const sure = hints.h1.has(value) || (!!hints.segment && value.toLowerCase() === hints.segment.toLowerCase());
        return sure || (!strict && ImportConstants.ANCHOR_GENDER_REGEX.test(value));
    }

    /** Letzter Ausweg: ein eindeutiger Stellentitel (mit m/w/d) aus dem Seitentitel. */
    titleFromDocument(hints) {
        return ImportConstants.ANCHOR_GENDER_REGEX.test(hints.segment) ? [hints.segment] : [];
    }

    /** Stellentitel: Texte mit "(m/w/d)" und alle h1, außerhalb von Navigation und Fußbereich. */
    titleCandidates(body) {
        const marks = this.textNodes(body)
            .filter(node => ImportConstants.ANCHOR_GENDER_REGEX.test(node.textContent))
            .map(node => node.parentElement);

        const found = [...marks, ...body.querySelectorAll("h1")];
        return [...new Set(found)].filter(el => !el.closest(ImportConstants.TITLE_EXCLUDE_SELECTOR));
    }

    /** Elemente, deren (kurzer) Text eine bekannte Abschnittsüberschrift ist. */
    headingCandidates(body) {
        const found = new Set();

        this.textNodes(body).forEach(node => {
            const element = node.parentElement;
            const text = node.textContent.replace(/\s+/g, " ").trim();
            if (!element || !text || text.length > ImportConstants.HEADING_MAX_CHARS) return;
            if (element.textContent.trim().length > ImportConstants.HEADING_MAX_CHARS) return;
            if (element.closest(ImportConstants.HEADING_EXCLUDE_SELECTOR)) return;
            if (this.isIgnoredHeading(text)) return;
            if (this.sectionParser.findSection(text)) found.add(element);
        });

        return [...found];
    }

    /** "Ähnliche Jobs" u. ä. (ParserConstants.IGNORE_SECTIONS) gehören nicht zur Anzeige. */
    isIgnoredHeading(text) {
        const lower = text.toLowerCase();
        return ParserConstants.IGNORE_SECTIONS.anyOf.some(term => lower.includes(term));
    }

    /** Schneidet die Zeilen ab der Überschrift eines ignorierten Abschnitts ab. */
    cutIgnored(lines) {
        const index = lines.findIndex(line => line.split(/\s+/).length <= 6 && this.isIgnoredHeading(line));
        return index > 0 ? lines.slice(0, index) : lines;
    }

    nearest(seed, elements) {
        return [...elements].sort((a, b) =>
            this.depth(this.commonAncestor(seed, b)) - this.depth(this.commonAncestor(seed, a)))[0] ?? null;
    }

    commonAncestor(a, b) {
        let node = a;
        while (node && !node.contains(b)) node = node.parentElement;
        return node;
    }

    depth(element) {
        let depth = 0;
        for (let node = element; node?.parentElement; node = node.parentElement) depth++;
        return depth;
    }

    textNodes(root) {
        const walker = root.ownerDocument.createTreeWalker(root, SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        return nodes;
    }

    findByPhrase(body) {
        const phrases = ImportConstants.ANCHOR_PHRASES.map(p => p.toLowerCase());
        const hit = this.textNodes(body).find(node => {
            const value = node.textContent.toLowerCase();
            return phrases.some(phrase => value.includes(phrase));
        });
        return hit?.parentElement ?? null;
    }

    /** Steigt vom Anker auf, bis ein Anzeigenbereich erreicht ist. */
    climb(start, body) {
        let node = start;
        while (node.parentElement && node.parentElement !== body) {
            node = node.parentElement;
            if (this.isJobContainer(node)) return node;
        }
        return body;
    }

    isJobContainer(node) {
        return node.matches("article, main, [role='main']")
            || node.textContent.length >= ImportConstants.MIN_CONTAINER_TEXT;
    }

    /** Entfernt kurze Cookie-/Einwilligungs-Banner und Dialoge. */
    removeBanners(container) {
        container.querySelectorAll(ImportConstants.BANNER_SELECTOR).forEach(node => {
            if (node.textContent.length <= ImportConstants.BANNER_MAX_TEXT) node.remove();
        });
    }

    /** Rohdaten zeilenweise: jedes Nicht-Inline-Tag und jedes br beginnt eine neue Zeile. */
    toLines(root) {
        const lines = [];
        let current = "";

        const flush = () => {
            // Jobboersen trennen Angaben mit "·" (Ort · Alter der Anzeige · Bewerberzahl):
            // jede Angabe wird eine eigene Zeile, damit Rauschen nicht den Ort mitreisst.
            current.replace(/\s+/g, " ").split(ImportConstants.LINE_SEPARATOR_REGEX).map(part => part.trim())
                .filter(Boolean).forEach(part => lines.push(part));
            current = "";
        };

        const walk = node => {
            if (node.nodeType === 3) { current += node.textContent; return; }
            if (node.nodeType !== 1) return;

            const tag = node.tagName.toLowerCase();
            const inline = ImportConstants.INLINE_TAGS.has(tag);
            if (tag === "br") { flush(); return; }

            if (!inline) flush();
            node.childNodes.forEach(walk);
            if (!inline) flush();
        };

        walk(root);
        flush();
        return lines;
    }

    /** Alle http(s)-Links des Bereichs, ohne Duplikate, als intern (gleiche Domain) oder extern. */
    collectLinks(container, pageUrl) {
        const base = this.parseUrl(pageUrl);
        const found = new Map();

        container.querySelectorAll("a[href]").forEach(anchor => {
            const href = anchor.getAttribute("href").trim();
            if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) return;

            const parsed = this.parseUrl(href, base);
            if (!parsed || !/^https?:$/.test(parsed.protocol)) return;

            const url = this.unwrapRedirect(parsed);

            url.hash = "";
            if (found.has(url.href)) return;

            found.set(url.href, {
                href: url.href,
                label: anchor.textContent.replace(/\s+/g, " ").trim(),
                type: base && this.host(url) === this.host(base) ? "intern" : "extern"
            });
        });

        return [...found.values()];
    }

    /** Löst Weiterleitungs-Links auf den echten Ziellink auf (Parameter "url"). */
    unwrapRedirect(url) {
        if (!ImportConstants.REDIRECT_PATH_REGEX.test(url.pathname)) return url;

        const target = this.parseUrl(url.searchParams.get("url") ?? "");
        return target && /^https?:$/.test(target.protocol) ? target : url;
    }

    parseUrl(value, base) {
        try {
            return new URL(value, base ?? undefined);
        } catch {
            return null;
        }
    }

    host(url) {
        return url.hostname.replace(/^www\./i, "");
    }
}
