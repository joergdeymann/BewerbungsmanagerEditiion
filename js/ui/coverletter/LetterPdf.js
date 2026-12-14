/**
 * Erzeugt das Anschreiben als PDF (A4, DIN 5008 Form B) direkt im Browser, ohne Zusatzpakete.
 * Schrift Helvetica (normal, fett, kursiv, fett-kursiv) in WinAnsi für Umlaute, Unterschrift als JPEG.
 * Läuft auch in Node (Tests): nur Uint8Array, kein Buffer.
 */
export class LetterPdf {
    static WIDTH = 595.28;
    static HEIGHT = 841.89;
    static MM = 72 / 25.4;
    static LEFT = 25 * LetterPdf.MM;
    static RIGHT = LetterPdf.WIDTH - 20 * LetterPdf.MM;
    static BOTTOM = 272 * LetterPdf.MM;
    static BODY_SIZE = 11;
    static LINE = 15;

    // Breiten der Helvetica-Zeichen (1/1000 em), ASCII 32-126; kursiv = normal
    static REGULAR = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
    static BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
    static EXTRA = { "Ä": [667, 722], "Ö": [778, 778], "Ü": [722, 722], "ä": [556, 556], "ö": [556, 611], "ü": [556, 611], "ß": [611, 611], "€": [556, 556], "–": [556, 556], "—": [1000, 1000], "„": [333, 500], "“": [333, 500], "”": [333, 500], "‚": [222, 278], "‘": [222, 278], "’": [222, 278], "…": [1000, 1000], "•": [350, 350] };
    static WIN_ANSI = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
    static FONTS = { regular: "F1", bold: "F2", italic: "F3", boldItalic: "F4" };

    constructor() {
        this.pages = [[]];
        this.image = null;
    }

    /** Schriftart eines Abschnitts. */
    static font(style = {}) {
        if (style.bold && style.italic) return "boldItalic";
        if (style.bold) return "bold";
        if (style.italic) return "italic";
        return "regular";
    }

    static textWidth(text, size, bold = false) {
        const widths = bold ? LetterPdf.BOLD : LetterPdf.REGULAR;
        let width = 0;
        for (const char of String(text)) {
            const code = char.charCodeAt(0);
            if (code >= 32 && code <= 126) width += widths[code - 32];
            else width += LetterPdf.EXTRA[char]?.[bold ? 1 : 0] ?? 556;
        }
        return width * size / 1000;
    }

    /** Text als PDF-String in WinAnsi (Klammern und \ maskiert). */
    static encode(text) {
        let out = "";
        for (const char of String(text)) {
            const mapped = LetterPdf.WIN_ANSI[char];
            const code = mapped ?? char.charCodeAt(0);
            const byte = code < 256 ? code : 0x3f;
            const value = String.fromCharCode(byte);
            out += value === "\\" || value === "(" || value === ")" ? `\\${value}` : value;
        }
        return out;
    }

    get ops() {
        return this.pages[this.pages.length - 1];
    }

    newPage() {
        this.pages.push([]);
    }

    /**
     * @param {number} x Abstand von links (pt).
     * @param {number} y Grundlinie, Abstand von oben (pt).
     * @param {string} text Text.
     * @param {{size?: number, bold?: boolean, italic?: boolean, align?: "left"|"right", gray?: boolean, underline?: boolean}} [style]
     */
    text(x, y, text, style = {}) {
        if (!text) return;
        const size = style.size ?? LetterPdf.BODY_SIZE;
        const width = LetterPdf.textWidth(text, size, style.bold);
        const left = style.align === "right" ? x - width : x;
        const color = style.color ? `${style.color.map(value => value.toFixed(3)).join(" ")} rg` : style.gray ? "0.35 0.35 0.35 rg" : "0 0 0 rg";
        const font = LetterPdf.FONTS[LetterPdf.font(style)];
        this.ops.push(`BT ${color} /${font} ${size} Tf ${left.toFixed(2)} ${(LetterPdf.HEIGHT - y).toFixed(2)} Td (${LetterPdf.encode(text)}) Tj ET`);
        if (style.underline) this.line(left, y + 1.2, left + width, y + 1.2, 0.3);
    }

    line(x1, y1, x2, y2, width = 0.5, color = null) {
        const h = LetterPdf.HEIGHT;
        const stroke = color ? color.map(value => value.toFixed(3)).join(" ") : "0.55 0.55 0.55";
        this.ops.push(`${width} w ${stroke} RG ${x1.toFixed(2)} ${(h - y1).toFixed(2)} m ${x2.toFixed(2)} ${(h - y2).toFixed(2)} l S`);
    }

    /**
     * Bricht Abschnitte mit Auszeichnung in Zeilen um.
     * @param {{text: string, bold?: boolean, italic?: boolean}[]} runs Abschnitte eines Absatzes.
     * @param {number} size Schriftgröße.
     * @param {number} maxWidth Breite (pt).
     * @returns {{text: string, bold?: boolean, italic?: boolean}[][]} Zeilen aus Wörtern.
     */
    static wrapRuns(runs, size, maxWidth) {
        const words = [];
        runs.forEach(run => {
            String(run.text ?? "").split(/(\s+)/).forEach(part => {
                if (!part) return;
                if (/^\s+$/.test(part)) {
                    if (words.length) words[words.length - 1].space = true;
                    return;
                }
                words.push({ text: part, bold: !!run.bold, italic: !!run.italic, space: false });
            });
        });

        const lines = [];
        let current = [];
        let width = 0;
        const space = bold => LetterPdf.textWidth(" ", size, bold);
        for (const word of words) {
            let wordWidth = LetterPdf.textWidth(word.text, size, word.bold);
            if (wordWidth > maxWidth) {
                // Zu langes Wort (z.B. Adresse): kürzen
                let piece = word.text;
                while (piece.length > 1 && LetterPdf.textWidth(`${piece}…`, size, word.bold) > maxWidth) piece = piece.slice(0, -1);
                word.text = `${piece}…`;
                wordWidth = LetterPdf.textWidth(word.text, size, word.bold);
            }
            const gap = current.length && current[current.length - 1].space ? space(current[current.length - 1].bold) : 0;
            if (current.length && width + gap + wordWidth > maxWidth) {
                lines.push(current);
                current = [];
                width = 0;
            }
            width += (current.length && current[current.length - 1].space ? space(current[current.length - 1].bold) : 0) + wordWidth;
            current.push(word);
        }
        if (current.length) lines.push(current);
        return lines;
    }

    /** Eine umgebrochene Zeile ausgeben (Wörter mit eigener Schrift). */
    drawLine(x, y, words, size) {
        let left = x;
        words.forEach((word, index) => {
            this.text(left, y, word.text, { size, bold: word.bold, italic: word.italic, color: word.color });
            left += LetterPdf.textWidth(word.text, size, word.bold);
            if (word.space && index < words.length - 1) left += LetterPdf.textWidth(" ", size, word.bold);
        });
    }

    /**
     * Größe und Farbraum eines JPEG (für die Unterschrift).
     * @param {Uint8Array} bytes JPEG.
     * @returns {{width: number, height: number, components: number}|null} Angaben oder null.
     */
    static jpegInfo(bytes) {
        if (!bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
        let offset = 2;
        while (offset + 9 < bytes.length) {
            if (bytes[offset] !== 0xff) return null;
            const marker = bytes[offset + 1];
            const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
            if (marker >= 0xc0 && marker <= 0xc3) {
                return {
                    height: (bytes[offset + 5] << 8) | bytes[offset + 6],
                    width: (bytes[offset + 7] << 8) | bytes[offset + 8],
                    components: bytes[offset + 9]
                };
            }
            offset += 2 + length;
        }
        return null;
    }

    /** data:image/jpeg;base64,... -> Bytes. */
    static dataUrlBytes(dataUrl) {
        const match = /^data:image\/jpe?g;base64,(.+)$/i.exec(String(dataUrl ?? ""));
        if (!match) return null;
        const binary = atob(match[1]);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    }

    /** Unterschrift einzeichnen (ein Bild je Dokument). */
    drawImage(x, y, width, height) {
        this.ops.push(`q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${(LetterPdf.HEIGHT - y - height).toFixed(2)} cm /Im1 Do Q`);
    }

    /** "#1d4ed8" -> [r, g, b] (0..1). */
    static rgb(hex) {
        const match = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ""));
        if (!match) return null;
        const value = parseInt(match[1], 16);
        return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
    }

    /**
     * Baut das ganze Anschreiben.
     * @param {object} letter Angaben.
     * @param {{name: string, street: string, cityLine: string, phone?: string, email?: string}} letter.sender Absender.
     * @param {string[]} letter.recipient Zeilen der Anschrift.
     * @param {string} letter.dateLine z.B. "Musterstadt, 14.12.2026".
     * @param {string} letter.subject Betreff.
     * @param {{type: "p"|"li", runs: {text: string, bold?: boolean, italic?: boolean}[]}[]} letter.blocks Text.
     * @param {string} [letter.closing] Grußformel.
     * @param {string} [letter.signatureImage] JPEG als data-URL.
     * @param {string} [letter.attachments] Anlagen (eine Zeile, Komma getrennt).
     * @param {{layout?: "din"|"modern"|"compact", fontSize?: number, accent?: string}} [letter.style] Gestaltung (Vorlage).
     * @returns {LetterPdf} this.
     */
    build(letter) {
        const mm = LetterPdf.MM;
        const left = LetterPdf.LEFT;
        const right = LetterPdf.RIGHT;
        const sender = letter.sender;
        const style = letter.style ?? {};
        const layout = ["modern", "compact"].includes(style.layout) ? style.layout : "din";
        const accent = layout === "modern" ? LetterPdf.rgb(style.accent) ?? [0.11, 0.31, 0.85] : null;
        const size = [10, 11, 12].includes(Number(style.fontSize)) ? Number(style.fontSize) : LetterPdf.BODY_SIZE;
        const lineHeight = Math.round(size * (layout === "compact" ? 1.25 : 1.36) * 10) / 10;
        const paragraphGap = layout === "compact" ? 5 : 8;
        const contact = [sender.street, sender.cityLine, sender.phone ? `Tel. ${sender.phone}` : "", sender.email].filter(Boolean).join("  ·  ");

        // Briefkopf
        if (layout === "compact") {
            this.text(left, 17 * mm, sender.name, { size: 13, bold: true });
            const nameEnd = left + LetterPdf.textWidth(sender.name, 13, true) + 12;
            const fits = nameEnd + LetterPdf.textWidth(contact, 8.5) <= right;
            if (fits) this.text(right, 17 * mm, contact, { size: 8.5, gray: true, align: "right" });
            if (!fits) this.drawLine(left, 21 * mm, LetterPdf.wrapRuns([{ text: contact }], 8.5, right - left)[0] ?? [], 8.5);
            this.line(left, (fits ? 20 : 23) * mm, right, (fits ? 20 : 23) * mm, 0.5);
        } else {
            this.text(left, 20 * mm, sender.name, { size: layout === "modern" ? 20 : 16, bold: true, color: accent });
            LetterPdf.wrapRuns([{ text: contact }], 9, right - left).slice(0, 2).forEach((words, index) => {
                this.drawLine(left, 26.5 * mm + index * 11, words, 9);
            });
            if (layout === "modern") this.line(left, 32 * mm, right, 32 * mm, 1.8, accent);
            else this.line(left, 32 * mm, right, 32 * mm, 0.6);
        }

        // Rücksendeangabe und Anschrift (Form B: Anschriftfeld ab 45 mm, Rücksendeangabe darin oben)
        const returnLine = [sender.name, sender.street, sender.cityLine].filter(Boolean).join(", ");
        const returnWords = LetterPdf.wrapRuns([{ text: returnLine }], 7, 80 * mm)[0] ?? [];
        this.drawLine(left, 58 * mm, returnWords, 7);
        (letter.recipient ?? []).filter(Boolean).slice(0, 6).forEach((line, index) => {
            const words = LetterPdf.wrapRuns([{ text: line }], 11, 85 * mm)[0] ?? [];
            this.drawLine(left, 66 * mm + index * 13, words, 11);
        });

        // Datum und Betreff
        this.text(right, 100 * mm, letter.dateLine, { size: 11, align: "right" });
        let y = 110 * mm;
        LetterPdf.wrapRuns([{ text: letter.subject ?? "", bold: true }], size + 1, right - left).forEach(words => {
            if (accent) words.forEach(word => { word.color = accent; });
            this.drawLine(left, y, words, size + 1);
            y += lineHeight + 1;
        });
        y += layout === "compact" ? 8 : 12;

        const ensure = needed => {
            if (y + needed <= LetterPdf.BOTTOM) return;
            this.newPage();
            this.text(left, 15 * mm, `${sender.name} – Anschreiben`, { size: 8, gray: true });
            this.text(right, 15 * mm, `Seite ${this.pages.length}`, { size: 8, gray: true, align: "right" });
            y = 25 * mm;
        };

        // Text
        const blocks = letter.blocks ?? [];
        blocks.forEach((block, blockIndex) => {
            const indent = block.type === "li" ? 12 : 0;
            const lines = LetterPdf.wrapRuns(block.runs, size, right - left - indent);
            lines.forEach((words, index) => {
                ensure(lineHeight);
                if (block.type === "li" && index === 0) this.text(left, y, "•", { size });
                this.drawLine(left + indent, y, words, size);
                y += lineHeight;
            });
            // Zwischen Listenpunkten wenig Abstand, nach dem letzten Punkt wie nach einem Absatz
            y += block.type === "li" && blocks[blockIndex + 1]?.type === "li" ? 2 : paragraphGap;
        });

        // Gruß, Unterschrift, Name
        const imageBytes = LetterPdf.dataUrlBytes(letter.signatureImage);
        const info = imageBytes ? LetterPdf.jpegInfo(imageBytes) : null;
        let imageHeight = 0;
        let imageWidth = 0;
        if (info) {
            imageHeight = 16 * mm;
            imageWidth = imageHeight * info.width / info.height;
            if (imageWidth > 65 * mm) {
                imageWidth = 65 * mm;
                imageHeight = imageWidth * info.height / info.width;
            }
        }
        ensure(lineHeight * 3 + imageHeight);
        y += 4;
        this.text(left, y, letter.closing || "Mit freundlichen Grüßen", { size });
        y += 6;
        if (info) {
            this.image = { bytes: imageBytes, ...info };
            this.drawImage(left, y, imageWidth, imageHeight);
            y += imageHeight + 12;
        } else {
            y += 30;
        }
        this.text(left, y, sender.name, { size });
        y += lineHeight;

        if (letter.attachments) {
            const lines = LetterPdf.wrapRuns([{ text: letter.attachments }], 10, right - left - 50);
            ensure(lineHeight * (lines.length + 1));
            y += 18;
            this.text(left, y, "Anlagen", { size: 10, bold: true });
            lines.forEach(words => {
                this.drawLine(left + 50, y, words, 10);
                y += 13;
            });
        }
        return this;
    }

    /**
     * @param {{title?: string, author?: string}} [info] Dokumentangaben.
     * @returns {Uint8Array} PDF.
     */
    toBytes(info = {}) {
        const latin1 = text => {
            const bytes = new Uint8Array(text.length);
            for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
            return bytes;
        };
        const pageCount = this.pages.length;
        const fontBase = 3;
        const imageId = fontBase + 4;
        const firstPage = imageId + 1;
        const pageIds = this.pages.map((_, index) => firstPage + index * 2);
        const fonts = ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique"];
        const date = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);

        const objects = new Map();
        objects.set(1, latin1("<< /Type /Catalog /Pages 2 0 R >>"));
        objects.set(2, latin1(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`));
        fonts.forEach((font, index) => objects.set(fontBase + index, latin1(`<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`)));
        if (this.image) {
            const head = latin1(`<< /Type /XObject /Subtype /Image /Width ${this.image.width} /Height ${this.image.height} /ColorSpace /${this.image.components === 1 ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${this.image.bytes.length} >>\nstream\n`);
            objects.set(imageId, LetterPdf.concat([head, this.image.bytes, latin1("\nendstream")]));
        } else {
            objects.set(imageId, latin1("null"));
        }
        const xobject = this.image ? `/XObject << /Im1 ${imageId} 0 R >> ` : "";
        this.pages.forEach((ops, index) => {
            const pageId = pageIds[index];
            const content = latin1(ops.join("\n"));
            objects.set(pageId, latin1(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LetterPdf.WIDTH} ${LetterPdf.HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> ${xobject}>> /Contents ${pageId + 1} 0 R >>`));
            objects.set(pageId + 1, LetterPdf.concat([latin1(`<< /Length ${content.length} >>\nstream\n`), content, latin1("\nendstream")]));
        });
        const infoId = firstPage + pageCount * 2;
        objects.set(infoId, latin1(`<< /Title (${LetterPdf.encode(info.title ?? "")}) /Author (${LetterPdf.encode(info.author ?? "")}) /Producer (Bewerbungsmanager) /CreationDate (D:${date}Z) >>`));

        const parts = [latin1("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")];
        let length = parts[0].length;
        const offsets = [];
        for (let id = 1; id <= infoId; id++) {
            offsets.push(length);
            const chunk = LetterPdf.concat([latin1(`${id} 0 obj\n`), objects.get(id), latin1("\nendobj\n")]);
            parts.push(chunk);
            length += chunk.length;
        }
        const xref = `xref\n0 ${infoId + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
        parts.push(latin1(`${xref}trailer\n<< /Size ${infoId + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${length}\n%%EOF\n`));
        return LetterPdf.concat(parts);
    }

    static concat(chunks) {
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const out = new Uint8Array(total);
        let offset = 0;
        chunks.forEach(chunk => {
            out.set(chunk, offset);
            offset += chunk.length;
        });
        return out;
    }
}
