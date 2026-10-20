import { ImportConstants } from "../constants/ImportConstants.js";

/**
 * Sammelt die Bilder einer Seite (für Ansprechpartner-Fotos): absolute Adresse, alt, title und der
 * Text in der Umgebung des Bildes (z. B. Name und Position auf der Karte neben dem Foto).
 * Logos, Symbole und winzige Bilder bleiben draußen.
 */
export class ImageCollector {
    /**
     * Rettet die Bilder aus <noscript>-Blöcken, bevor diese entfernt werden: Seiten mit nachgeladenen Bildern legen
     * das echte Bild oft dort ab. Jeder <noscript> mit Bildern wird durch ein Element ersetzt, das nur diese Bilder
     * enthält (kein Text), damit Banner- und Versteckt-Regeln und die Bereichssuche wie bei anderen Bildern greifen.
     * @param {Document} doc Geparste Seite.
     */
    static unwrapNoscript(doc) {
        doc.querySelectorAll("noscript").forEach(node => {
            let source = node;

            // Wird der Inhalt als Text gelesen (Skripte an), steht das Bild-Markup in textContent.
            if (!node.querySelector("img") && /<img\b/i.test(node.textContent ?? "")) {
                source = doc.createElement("div");
                source.innerHTML = node.textContent;
            }

            const images = source.querySelectorAll("img");
            if (!images.length) return;

            const holder = doc.createElement("span");
            images.forEach(image => holder.appendChild(image.cloneNode(false)));
            node.replaceWith(holder);
        });
    }

    /**
     * @param {Element} container Bereich der Seite.
     * @param {string} pageUrl Adresse der Seite (für relative Bildadressen).
     * @returns {{src: string, alt: string, title: string, context: string}[]} Bilder in Seitenreihenfolge.
     */
    static collect(container, pageUrl) {
        const base = ImageCollector.parse(pageUrl);
        const found = new Map();

        for (const image of container.querySelectorAll("img")) {
            if (found.size >= ImportConstants.IMAGE_MAX_COUNT) break;

            const src = ImageCollector.source(image, base);
            if (!src || found.has(src)) continue;

            const alt = (image.getAttribute("alt") ?? "").trim();
            const hint = `${src} ${image.getAttribute("class") ?? ""} ${image.getAttribute("id") ?? ""} ${alt}`;
            if (ImportConstants.IMAGE_SKIP_WORDS_REGEX.test(hint) || ImageCollector.isSmall(image)) continue;

            found.set(src, {
                src,
                alt,
                title: (image.getAttribute("title") ?? "").trim(),
                context: ImageCollector.context(image)
            });
        }

        return [...found.values()];
    }

    /**
     * Erste brauchbare Adresse: src, nachgeladene Attribute, srcset und die <source>-Elemente eines <picture>
     * (jeweils das größte Bild); absolut, nur http(s). Platzhalter (data:, Symbole, "placeholder") werden
     * übersprungen, damit ein dahinter liegendes echtes Bild gefunden wird.
     */
    static source(image, base) {
        const candidates = ImportConstants.IMAGE_SRC_ATTRIBUTES.map(name => image.getAttribute(name));
        candidates.push(ImageCollector.fromSrcset(image.getAttribute("srcset") ?? image.getAttribute("data-srcset")));

        const picture = image.parentElement?.tagName === "PICTURE" ? image.parentElement : null;
        picture?.querySelectorAll("source").forEach(source =>
            candidates.push(ImageCollector.fromSrcset(source.getAttribute("srcset") ?? source.getAttribute("data-srcset")))
        );

        for (const value of candidates) {
            const raw = String(value ?? "").trim();
            if (!raw || /^data:/i.test(raw)) continue;

            const url = ImageCollector.parse(raw, base);
            if (!url || !/^https?:$/.test(url.protocol)) continue;
            if (ImportConstants.IMAGE_SKIP_FILE_REGEX.test(url.href) || ImportConstants.IMAGE_SKIP_WORDS_REGEX.test(url.pathname)) continue;

            return url.href;
        }

        return "";
    }

    /** Aus "a.jpg 300w, b.jpg 800w" das Bild mit der größten Angabe. */
    static fromSrcset(srcset) {
        const parts = String(srcset ?? "").split(",")
            .map(part => part.trim().split(/\s+/))
            .filter(([url]) => url)
            .map(([url, size]) => ({ url, size: parseFloat(size) || 0 }));

        parts.sort((a, b) => b.size - a.size);
        return parts[0]?.url ?? "";
    }

    /** Bild kleiner als IMAGE_MIN_SIZE, wenn Breite oder Höhe am Element angegeben sind. */
    static isSmall(image) {
        const sizes = ["width", "height"]
            .map(name => parseInt(image.getAttribute(name), 10))
            .filter(Number.isFinite);

        return sizes.length > 0 && sizes.some(size => size < ImportConstants.IMAGE_MIN_SIZE);
    }

    /** Text des nächsten umgebenden Elements (bis zu IMAGE_CONTEXT_LEVELS Ebenen), das nicht zu lang ist. */
    static context(image) {
        let node = image.parentElement;

        for (let level = 0; node && level < ImportConstants.IMAGE_CONTEXT_LEVELS; level++, node = node.parentElement) {
            const text = ImageCollector.textOf(node);
            if (text && text.length <= ImportConstants.IMAGE_CONTEXT_MAX_CHARS) return text;
        }

        return "";
    }

    /** Text eines Elements mit Leerzeichen zwischen den Elementen ("<p>Erika</p><p>Beispiel</p>" -> "Erika Beispiel"). */
    static textOf(node) {
        let text = "";

        for (const child of node.childNodes) {
            if (child.nodeType === 3) text += child.nodeValue;
            else if (child.nodeType === 1) text += ` ${ImageCollector.textOf(child)} `;
        }

        return text.replace(/\s+/g, " ").trim();
    }

    static parse(value, base) {
        try {
            return new URL(value, base ?? undefined);
        } catch {
            return null;
        }
    }
}
