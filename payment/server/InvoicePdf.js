// payment/server/InvoicePdf.js
/**
 * Kleiner PDF-Erzeuger (PDF 1.4) ohne Zusatzpakete: eine A4-Seite mit Text (Helvetica, WinAnsi für Umlaute
 * und €), Linien und Rechtecken. Genug für eine Rechnung.
 */
export class InvoicePdf {
    static WIDTH = 595.28;
    static HEIGHT = 841.89;
    // Breiten der Helvetica-Zeichen (1/1000 em) für rechtsbündigen Text, ASCII 32-126
    static HELVETICA = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
    static BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

    constructor() {
        this.ops = [];
    }

    /** Text in WinAnsi (Latin-1 + €). */
    static encode(text) {
        const bytes = [];
        for (const char of String(text)) {
            if (char === "€") bytes.push(0x80);
            else if (char === "–" || char === "—") bytes.push(0x96);
            else if (char === "„") bytes.push(0x84);
            else if (char === "…") bytes.push(0x85);
            else if (char === "“") bytes.push(0x93);
            else if (char === "”") bytes.push(0x94);
            else {
                const code = char.charCodeAt(0);
                bytes.push(code < 256 ? code : 0x3f);
            }
        }
        return Buffer.from(bytes).toString("latin1").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    }

    static textWidth(text, size, bold = false) {
        const widths = bold ? InvoicePdf.BOLD : InvoicePdf.HELVETICA;
        let width = 0;
        for (const char of String(text)) {
            const code = char.charCodeAt(0);
            width += code >= 32 && code <= 126 ? widths[code - 32] : char === "…" ? 1000 : 556;
        }
        return width * size / 1000;
    }

    /**
     * @param {number} x Abstand von links (pt).
     * @param {number} y Abstand von oben (pt).
     * @param {string} text Text.
     * @param {{size?: number, bold?: boolean, align?: "left"|"right", gray?: boolean}} [style]
     */
    text(x, y, text, style = {}) {
        const size = style.size ?? 10;
        const left = style.align === "right" ? x - InvoicePdf.textWidth(text, size, style.bold) : x;
        const color = style.gray ? "0.4 0.4 0.4 rg" : "0 0 0 rg";
        this.ops.push(`BT ${color} /${style.bold ? "F2" : "F1"} ${size} Tf ${left.toFixed(2)} ${(InvoicePdf.HEIGHT - y).toFixed(2)} Td (${InvoicePdf.encode(text)}) Tj ET`);
    }

    /**
     * Text in Zeilen umbrechen, die höchstens maxWidth breit sind (an Leerzeichen; zu lange Wörter werden gekürzt).
     * @returns {string[]} Zeilen.
     */
    static wrap(text, size, maxWidth, bold = false) {
        const lines = [];
        let current = "";
        for (const word of String(text ?? "").split(/\s+/).filter(Boolean)) {
            const candidate = current ? `${current} ${word}` : word;
            if (InvoicePdf.textWidth(candidate, size, bold) <= maxWidth) {
                current = candidate;
                continue;
            }
            if (current) lines.push(current);
            if (InvoicePdf.textWidth(word, size, bold) <= maxWidth) {
                current = word;
                continue;
            }
            let piece = word;
            while (piece.length > 1 && InvoicePdf.textWidth(`${piece}…`, size, bold) > maxWidth) piece = piece.slice(0, -1);
            current = `${piece}…`;
        }
        if (current) lines.push(current);
        return lines;
    }

    line(x1, y1, x2, y2, width = 0.5) {
        this.ops.push(`${width} w 0.6 0.6 0.6 RG ${x1} ${InvoicePdf.HEIGHT - y1} m ${x2} ${InvoicePdf.HEIGHT - y2} l S`);
    }

    rect(x, y, width, height, gray = 0.94) {
        this.ops.push(`${gray} ${gray} ${gray} rg ${x} ${InvoicePdf.HEIGHT - y - height} ${width} ${height} re f`);
    }

    /**
     * @param {{title?: string, author?: string}} [info] Dokumentangaben.
     * @returns {Buffer} PDF.
     */
    toBuffer(info = {}) {
        const content = Buffer.from(this.ops.join("\n"), "latin1");
        const date = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
        const objects = [
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${InvoicePdf.WIDTH} ${InvoicePdf.HEIGHT}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
            null,
            `<< /Title (${InvoicePdf.encode(info.title ?? "")}) /Author (${InvoicePdf.encode(info.author ?? "")}) /CreationDate (D:${date}Z) >>`
        ];

        const parts = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
        const offsets = [];
        let length = parts[0].length;
        objects.forEach((object, index) => {
            offsets.push(length);
            const chunk = object === null
                ? Buffer.concat([Buffer.from(`${index + 1} 0 obj\n<< /Length ${content.length} >>\nstream\n`, "latin1"), content, Buffer.from("\nendstream\nendobj\n", "latin1")])
                : Buffer.from(`${index + 1} 0 obj\n${object}\nendobj\n`, "latin1");
            parts.push(chunk);
            length += chunk.length;
        });

        const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`)].join("");
        parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${length}\n%%EOF\n`, "latin1"));
        return Buffer.concat(parts);
    }
}
