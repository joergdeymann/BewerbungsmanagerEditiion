import { HtmlUtils } from "../../utils/HtmlUtils.js";

/**
 * Text des Anschreibens als einfaches HTML: nur <p>, <ul>/<li>, <strong>, <em>, <br>.
 * - fromAnswer: Antwort der KI (Klartext, evtl. mit Markdown) -> Betreff + HTML
 * - sanitize: Inhalt des Editors (contenteditable, im Browser) -> erlaubtes HTML
 * - toBlocks: erlaubtes HTML -> Absätze mit Auszeichnung für das PDF (auch in Node)
 * - toText: erlaubtes HTML -> Klartext (z.B. für den Auftrag "überarbeiten")
 */
export class CoverLetterHtml {

    /**
     * Wertet die Antwort der KI aus.
     * @param {string} answer Antwort (Klartext).
     * @returns {{subject: string, html: string}} Betreff (ohne "Betreff:") und Text als HTML.
     */
    static fromAnswer(answer) {
        let text = String(answer ?? "").replace(/\r\n?/g, "\n").trim();
        // Codeblock ```...``` entfernen
        text = text.replace(/^```[a-z]*\n?/i, "").replace(/\n?```\s*$/, "").trim();

        // E-Mail-Teil abtrennen (Zeile "=== E-MAIL ===", auch mit anderen Zeichen drumherum)
        let email = null;
        const marker = /^\s*[=#*_-]{2,}\s*E-?MAIL[^\n]*$/im.exec(text);
        if (marker) {
            email = CoverLetterHtml.emailFromAnswer(text.slice(marker.index + marker[0].length));
            text = text.slice(0, marker.index).trim();
        }

        let lines = text.split("\n");
        let subject = "";
        const subjectIndex = lines.findIndex((line, index) => index < 15 && /^\s*(\*\*)?\s*betreff\s*:/i.test(line));
        if (subjectIndex >= 0) {
            subject = CoverLetterHtml.plain(lines[subjectIndex].replace(/^\s*(\*\*)?\s*betreff\s*:\s*/i, ""));
            lines = lines.slice(subjectIndex + 1);
        }

        // Ab der Grußformel abschneiden (Gruß, Name und Unterschrift setzt das Programm selbst)
        const closingIndex = lines.findIndex(line => /^\s*(mit\s+)?(freundlichen|besten|herzlichen|vielen)\s+gr(ü|ue)(ß|ss)en/i.test(line)
            || /^\s*freundliche\s+gr(ü|ue)(ß|ss)e/i.test(line));
        if (closingIndex >= 0) lines = lines.slice(0, closingIndex);

        const paragraphs = CoverLetterHtml.withoutSalutation(lines.join("\n").split(/\n\s*\n/).map(part => part.trim()).filter(Boolean));
        const html = [];
        for (const paragraph of paragraphs) {
            const rows = paragraph.split("\n").map(row => row.trim()).filter(Boolean);
            if (rows.every(row => /^[-*•]\s+/.test(row))) {
                html.push(`<ul>${rows.map(row => `<li>${CoverLetterHtml.inline(row.replace(/^[-*•]\s+/, ""))}</li>`).join("")}</ul>`);
                continue;
            }
            // Überschriften der KI ("# ...") sind im Brief nicht gewünscht
            if (rows.length === 1 && /^#{1,6}\s/.test(rows[0])) continue;
            html.push(`<p>${rows.map(row => CoverLetterHtml.inline(row)).join(" ")}</p>`);
        }
        return { subject, html: html.join(""), email };
    }

    /**
     * E-Mail-Teil der Antwort -> Betreff und Klartext (ohne Grußformel und Name; die setzt das Programm).
     * @returns {{subject: string, text: string}|null}
     */
    static emailFromAnswer(part) {
        let lines = String(part ?? "").replace(/```/g, "").trim().split("\n");
        let subject = "";
        const subjectIndex = lines.findIndex((line, index) => index < 6 && /^\s*(\*\*)?\s*betreff\s*:/i.test(line));
        if (subjectIndex >= 0) {
            subject = CoverLetterHtml.plain(lines[subjectIndex].replace(/^\s*(\*\*)?\s*betreff\s*:\s*/i, ""));
            lines = lines.slice(subjectIndex + 1);
        }
        const closingIndex = lines.findIndex(line => /^\s*(mit\s+)?(freundlichen|besten|herzlichen|vielen|viele)\s+gr(ü|ue)(ß|ss)(en|e)/i.test(line));
        if (closingIndex >= 0) lines = lines.slice(0, closingIndex);
        const text = CoverLetterHtml.withoutSalutation(lines.join("\n").split(/\n\s*\n/).map(part => part.trim()).filter(Boolean)).join("\n\n")
            .replace(/\*\*(.+?)\*\*/g, "$1")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
        return text ? { subject, text } : null;
    }

    /** Anrede am Anfang ("Sehr geehrte ...,", "Guten Tag ...,") weglassen - die setzt die App selbst ein. */
    static withoutSalutation(paragraphs) {
        const list = [...paragraphs];
        if (list.length) {
            const lines = list[0].split("\n");
            if (CoverLetterHtml.SALUTATION.test(lines[0].replace(/\*\*/g, "").trim())) {
                lines.shift();
                const rest = lines.join("\n").trim();
                if (rest) list[0] = rest;
                else list.shift();
            }
        }
        return list;
    }

    static SALUTATION = /^(sehr geehrte[rs]?|guten tag|hallo|liebe[rs]?|moin|servus)\b.{0,80}[,!]?$/i;

    /** Markdown **fett** und *kursiv* -> HTML, alles andere maskiert. */
    static inline(text) {
        return HtmlUtils.escape(text)
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s.,;:!?)]|$)/g, "$1<em>$2</em>")
            .replace(/(^|[\s(])_(?!\s)(.+?)_(?=[\s.,;:!?)]|$)/g, "$1<em>$2</em>");
    }

    /** Markdown-Zeichen aus einer Zeile entfernen. */
    static plain(text) {
        return String(text ?? "").replace(/\*\*|__/g, "").replace(/^[*_"„]+|[*_"“]+$/g, "").trim();
    }

    /**
     * Macht aus dem Inhalt des Editors erlaubtes HTML (nur im Browser).
     * @param {Node} root Element des Editors.
     * @returns {string} HTML.
     */
    static sanitize(root) {
        const blocks = [];
        let current = null;
        const flush = () => {
            if (current && current.html.replace(/<br>/g, "").trim()) blocks.push(current);
            current = null;
        };
        const ensure = type => {
            if (!current || current.type !== type) {
                flush();
                current = { type, html: "" };
            }
        };
        const BLOCK = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "SECTION", "ARTICLE"]);

        const walk = (node, style) => {
            if (node.nodeType === 3) {
                const text = node.nodeValue.replace(/\s+/g, " ");
                if (!text) return;
                ensure(current?.type ?? "p");
                let html = HtmlUtils.escape(text);
                if (style.italic) html = `<em>${html}</em>`;
                if (style.bold) html = `<strong>${html}</strong>`;
                current.html += html;
                return;
            }
            if (node.nodeType !== 1) return;
            const tag = node.tagName;
            if (tag === "BR") {
                if (current) current.html += "<br>";
                return;
            }
            if (tag === "SCRIPT" || tag === "STYLE") return;
            const next = {
                bold: style.bold || tag === "B" || tag === "STRONG" || /^(bold|[6-9]00)$/.test(node.style?.fontWeight ?? ""),
                italic: style.italic || tag === "I" || tag === "EM" || node.style?.fontStyle === "italic"
            };
            if (tag === "LI") {
                flush();
                current = { type: "li", html: "" };
                node.childNodes.forEach(child => walk(child, next));
                flush();
                return;
            }
            if (BLOCK.has(tag)) {
                flush();
                current = { type: "p", html: "" };
                node.childNodes.forEach(child => walk(child, next));
                flush();
                return;
            }
            node.childNodes.forEach(child => walk(child, next));
        };
        root.childNodes.forEach(child => walk(child, { bold: false, italic: false }));
        flush();

        let html = "";
        let inList = false;
        for (const block of blocks) {
            const content = block.html.replace(/^(<br>)+|(<br>)+$/g, "").replace(/<\/strong><strong>|<\/em><em>/g, "").trim();
            if (block.type === "li") {
                if (!inList) html += "<ul>";
                inList = true;
                html += `<li>${content}</li>`;
            } else {
                if (inList) html += "</ul>";
                inList = false;
                html += `<p>${content}</p>`;
            }
        }
        if (inList) html += "</ul>";
        return html;
    }

    /**
     * Erlaubtes HTML -> Absätze für das PDF.
     * @param {string} html HTML aus sanitize/fromAnswer.
     * @returns {{type: "p"|"li", runs: {text: string, bold: boolean, italic: boolean}[]}[]} Absätze.
     */
    static toBlocks(html) {
        const blocks = [];
        let current = null;
        let bold = 0;
        let italic = 0;
        const tokens = String(html ?? "").split(/(<[^>]+>)/).filter(Boolean);
        const open = type => {
            if (current && current.runs.some(run => run.text.trim())) blocks.push(current);
            current = { type, runs: [] };
        };
        for (const token of tokens) {
            const tag = /^<\s*(\/?)\s*([a-z0-9]+)/i.exec(token);
            if (!tag) {
                if (!current) open("p");
                const text = CoverLetterHtml.decode(token);
                if (text) current.runs.push({ text, bold: bold > 0, italic: italic > 0 });
                continue;
            }
            const closing = tag[1] === "/";
            const name = tag[2].toLowerCase();
            if (name === "p" || name === "div" || name === "li") {
                if (!closing) open(name === "li" ? "li" : "p");
                else if (current) {
                    if (current.runs.some(run => run.text.trim())) blocks.push(current);
                    current = null;
                }
            } else if (name === "br") {
                // Zeilenumbruch im Absatz: neuer Absatz gleicher Art ohne Abstand ist im Brief selten nötig -> Leerzeichen
                if (current) current.runs.push({ text: " ", bold: false, italic: false });
            } else if (name === "strong" || name === "b") {
                bold += closing ? -1 : 1;
            } else if (name === "em" || name === "i") {
                italic += closing ? -1 : 1;
            }
        }
        if (current && current.runs.some(run => run.text.trim())) blocks.push(current);
        blocks.forEach(block => {
            if (block.runs.length) {
                block.runs[0].text = block.runs[0].text.replace(/^\s+/, "");
                const last = block.runs[block.runs.length - 1];
                last.text = last.text.replace(/\s+$/, "");
            }
        });
        return blocks;
    }

    /** Erlaubtes HTML -> Klartext mit Leerzeilen zwischen Absätzen. */
    static toText(html) {
        return CoverLetterHtml.toBlocks(html)
            .map(block => (block.type === "li" ? "- " : "") + block.runs.map(run => run.text).join(""))
            .join("\n\n");
    }

    static decode(text) {
        return String(text)
            .replace(/&nbsp;/g, " ")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"")
            .replace(/&#0?39;/g, "'")
            .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
            .replace(/&amp;/g, "&");
    }
}
