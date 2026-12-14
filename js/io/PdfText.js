/**
 * Wandelt PDFs im Browser in Text um (pdf.js, liegt unter js/vendor/pdfjs/ - kein fremder Server).
 * Gescannte PDFs ohne Textebene liefern keinen Text (dann Hinweis an den Benutzer).
 */
export class PdfText {
    static library = null;

    static async load() {
        if (!PdfText.library) {
            const base = new URL("../vendor/pdfjs/", import.meta.url);
            const library = await import(new URL("pdf.min.js", base).href);
            library.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.js", base).href;
            PdfText.library = library;
        }
        return PdfText.library;
    }

    /**
     * @param {ArrayBuffer|Uint8Array} data Inhalt der PDF.
     * @returns {Promise<{text: string, pages: number}>} Text (Seiten durch Leerzeile getrennt).
     */
    static async extract(data) {
        const library = await PdfText.load();
        const document = await library.getDocument({ data: data instanceof Uint8Array ? data : new Uint8Array(data), isEvalSupported: false }).promise;
        const pages = [];
        try {
            for (let number = 1; number <= document.numPages; number++) {
                const page = await document.getPage(number);
                const content = await page.getTextContent();
                pages.push(PdfText.join(content.items));
            }
        } finally {
            await document.destroy();
        }
        return { text: pages.filter(Boolean).join("\n\n").trim(), pages: pages.length };
    }

    /**
     * Textstücke einer Seite zu Zeilen zusammensetzen: neue Zeile bei hasEOL oder anderer Höhe,
     * Leerzeichen nur bei sichtbarem Abstand (pdf.js teilt Wörter manchmal in mehrere Stücke).
     * @param {{str: string, hasEOL?: boolean, transform?: number[], width?: number, height?: number}[]} items
     * @returns {string} Text.
     */
    static join(items) {
        let text = "";
        let lastY = null;
        let lastEnd = null;
        for (const item of items) {
            if (typeof item.str !== "string") continue;
            const x = item.transform?.[4] ?? null;
            const y = item.transform?.[5] ?? null;
            const size = Math.abs(item.height || item.transform?.[3] || 10);
            if (item.str) {
                if (lastY !== null && y !== null && Math.abs(y - lastY) > size * 0.5) {
                    if (!text.endsWith("\n")) text += "\n";
                } else if (lastEnd !== null && x !== null && x - lastEnd > size * 0.15 && !/\s$/.test(text) && !item.str.startsWith(" ")) {
                    text += " ";
                }
                text += item.str;
                if (y !== null) lastY = y;
                lastEnd = x !== null ? x + (item.width ?? 0) : null;
            }
            if (item.hasEOL && !text.endsWith("\n")) text += "\n";
        }
        return text
            .replace(/[ \t]+\n/g, "\n")
            .replace(/[ \t]{2,}/g, " ")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }
}
