import { ImportConstants } from "../constants/ImportConstants.js";

/**
 * Ordnet Bildern einer Seite die Ansprechpartner zu. Ein Bild passt, wenn der Name im alt-Text, im
 * title, im Dateinamen oder im Umgebungstext des Bildes steht.
 *
 * Punkte je Bild und Ansprechpartner:
 *   10  Vor- und Nachname in alt, title oder Dateiname
 *    6  Vor- und Nachname im Umgebungstext
 *    4  alt, title oder Dateiname bestehen nur aus dem Nachnamen (und Füllwörtern wie "Foto"), z. B. "mueller.jpg";
 *       nur, wenn kein anderer Ansprechpartner so heißt. Ein Nachname neben einem anderen Vornamen ("Max Beispiel"
 *       bei Erika Beispiel) zählt nicht, damit kein falsches Foto zugeordnet wird.
 * Ein Bild gehört höchstens einem Ansprechpartner; es zählen die höchsten Punkte zuerst, bei gleichen
 * Punkten das Bild, das auf der Seite weiter vorn steht. Ansprechpartner mit Bild bleiben unberührt.
 */
export class ContactImageMatcher {
    /**
     * @param {{name: {firstname: string, lastname: string}, img: string}[]} contacts Ansprechpartner.
     * @param {{src: string, alt: string, title: string, context: string}[]} images Bilder der Seiten.
     * @returns {{contact: object, image: object, score: number}[]} Zuordnungen.
     */
    static match(contacts, images) {
        const lastnames = new Map();
        for (const contact of contacts) {
            const last = ContactImageMatcher.normalize(contact.name?.lastname);
            if (last) lastnames.set(last, (lastnames.get(last) ?? 0) + 1);
        }

        const pairs = [];
        for (const contact of contacts) {
            if (contact.img) continue;

            const first = ContactImageMatcher.normalize(contact.name?.firstname);
            const last = ContactImageMatcher.normalize(contact.name?.lastname);
            if (!last) continue;

            images.forEach((image, index) => {
                const score = ContactImageMatcher.score(image, first, last, lastnames.get(last) === 1);
                if (score >= ImportConstants.IMAGE_MATCH_MIN_SCORE) pairs.push({ contact, image, score, index });
            });
        }

        pairs.sort((a, b) => b.score - a.score || a.index - b.index);

        const usedContacts = new Set();
        const usedImages = new Set();
        const result = [];

        for (const { contact, image, score } of pairs) {
            if (usedContacts.has(contact) || usedImages.has(image.src)) continue;

            usedContacts.add(contact);
            usedImages.add(image.src);
            result.push({ contact, image, score });
        }

        return result;
    }

    static score(image, first, last, uniqueLastname) {
        const strong = [image.alt, image.title, ContactImageMatcher.fileName(image.src)].map(text => ContactImageMatcher.normalize(text));
        const context = ContactImageMatcher.normalize(image.context);
        const has = (text, word) => word !== "" && ` ${text} `.includes(` ${word} `);

        if (first && strong.some(text => has(text, first) && has(text, last))) return 10;
        if (first && has(context, first) && has(context, last)) return 6;
        if (uniqueLastname && strong.some(text => ContactImageMatcher.withoutFiller(text) === last)) return 4;

        return 0;
    }

    /** @returns {string} Text ohne Füllwörter (ImportConstants.IMAGE_FILLER_WORDS). */
    static withoutFiller(text) {
        return text.split(" ").filter(word => !ImportConstants.IMAGE_FILLER_WORDS.includes(word)).join(" ");
    }

    /** Kleinbuchstaben, Umlaute als ae/oe/ue/ss, nur Buchstaben und Ziffern, einfache Leerzeichen. */
    static normalize(text) {
        return String(text ?? "")
            .toLowerCase()
            .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9]+/g, " ")
            .trim();
    }

    /** Dateiname ohne Endung, z. B. ".../erika-beispiel.jpg?x=1" -> "erika-beispiel". */
    static fileName(src) {
        try {
            const name = decodeURIComponent(new URL(src).pathname.split("/").pop() ?? "");
            return name.replace(/\.[a-z0-9]{2,5}$/i, "");
        } catch {
            return "";
        }
    }
}
