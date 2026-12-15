import { PersonalDataFilter } from "./PersonalDataFilter.js";

/**
 * Liest Absenderangaben (Name, Anschrift, Telefon, E-Mail) aus dem Text eines Lebenslaufs - im Browser, nichts geht
 * an eine KI. Gesucht wird nur im Kopfbereich (die ersten Zeilen), damit Angaben aus Referenzen oder früheren
 * Arbeitgebern nicht übernommen werden. fill() trägt nur leere Felder ein, vorhandene Angaben bleiben unverändert.
 * Reine Funktionen (auch in Node).
 */
export class ProfileFromText {
    static HEAD_LINES = 40;

    static LABELS = { firstname: "Vorname", lastname: "Nachname", street: "Straße", zip: "PLZ", city: "Ort", phone: "Telefon", email: "E-Mail" };

    /** Zeilen, die kein Name sind (Überschriften im Kopf eines Lebenslaufs). */
    static NOT_NAME = /^(lebenslauf|curriculum|vitae|tabellarischer|bewerbung|bewerbungsunterlagen|pers(ö|oe)nliche|daten|angaben|kontakt|kontaktdaten|profil|kurzprofil|(ü|ue)ber|mich|anschrift|adresse|berufserfahrung|beruflicher|werdegang|ausbildung|schulbildung|kenntnisse|f(ä|ae)higkeiten|sprachen|hobbys|interessen|referenzen|seite|und|der|die|das|zur|zum|mein|meine)$/i;
    /** Wörter, die in Lebensläufen oft großgeschrieben nebeneinander stehen, aber kein Name sind. */
    static STOP = /^(herr|frau|herrn|gmbh|mbh|ag|kg|ohg|gbr|ug|co|inc|ltd|ev|januar|februar|m(ä|ae)rz|april|mai|juni|juli|august|september|oktober|november|dezember|heute|seit|bis|deutsch|englisch|franz(ö|oe)sisch|spanisch|muttersprache|sap|edv|crm|erp|sql|html|css|php|java|python|excel|word|outlook|microsoft|office|windows|linux|google|adobe|team|teams|projekt|projekte|management|manager|leitung|leiter|leiterin|mitarbeiter|mitarbeiterin|sachbearbeiter|sachbearbeiterin|kauffrau|kaufmann|ausbilder|meister|meisterin|techniker|ingenieur|entwickler|entwicklerin|software|hardware|vertrieb|verkauf|einkauf|marketing|kunden|kundenservice|service|support|beratung|berater|beraterin|verwaltung|buchhaltung|personal|logistik|lager|produktion|qualit(ä|ae)t|abteilung|bereich|aufgaben|t(ä|ae)tigkeit|t(ä|ae)tigkeiten|ehrenamt|ehrenamtlich|ehrenamtliche|schwerpunkte|erfahrung|erfahrungen|kenntnisse|sprachkenntnisse|zertifikate|weiterbildung|weiterbildungen|studium|schule|realschule|gymnasium|hauptschule|berufsschule|universit(ä|ae)t|hochschule|abitur|abschluss|note|f(ü|ue)hrerschein|klasse|hobbys|freizeit|sport|lesen|reisen|musik|ort|datum|unterschrift|seite|telefon|mobil|email|mail|anschrift|adresse|geburtsdatum|geburtsort|familienstand|ledig|verheiratet|staatsangeh(ö|oe)rigkeit|gute|sehr|grundkenntnisse|verhandlungssicher|flie(ß|ss)end|stand|kontakt|profil|kurzprofil|lebenslauf|bewerbung|curriculum|vitae|zahlungsinformation|zahlungsinformationen|bankverbindung|bank|sparkasse|volksbank|iban|bic|kontoinhaber|inhaber|name|vorname|nachname)$/i;
    /** Beschriftung, hinter der ein Name stehen kann (auch Zahlungsangaben, Unterschrift, Überschrift). */
    static NAME_HINT = /^(?:(?:name|vor-? und (?:zu|nach)name|kontoinhaber(?:in)?|inhaber(?:in)?|zahlungsempf(?:ä|ae)nger(?:in)?|empf(?:ä|ae)nger(?:in)?|bewerber(?:in)?|unterschrift|verfasser(?:in)?)[ \t]*[:.]?[ \t]+|(?:lebenslauf|bewerbung(?:sunterlagen)?|curriculum vitae)[ \t]*(?:von|[-–:])[ \t]*)/i;
    static DATE_LINE = /\b\d{1,2}\.[ \t]?(?:\d{1,2}\.[ \t]?\d{2,4}|[\p{Lu}][\p{Ll}]+[ \t]\d{4})\b|\b(?:januar|februar|m(?:ä|ae)rz|april|mai|juni|juli|august|september|oktober|november|dezember)[ \t]+\d{4}\b|^ort,?[ \t]*datum\b/iu;
    static NAME_WORD = /^[\p{Lu}][\p{Ll}]+(?:-[\p{Lu}][\p{Ll}]+)?$/u;
    static PARTICLE = /^(von|van|de|der|den|zu|vom|zum|di|da|del|le|la)$/i;
    static TITLE = /^(dr\.|prof\.|dipl\.-?[\p{L}.]*|b\.?\s?sc\.?|m\.?\s?sc\.?|ing\.)$/iu;

    static ZIP_CITY = /\b(\d{5})[ \t]+([\p{Lu}][\p{L}-]+(?:[ \t](?:an der|am|im|bei|ob der|in der)[ \t][\p{Lu}][\p{L}-]+|[ \t]\([\p{L} .]+\))?)/u;
    static STREET = /([\p{Lu}][\p{L}.-]*(?:[ \t][\p{L}.-]+){0,3}[ \t]*\d+[ \t]?[a-zA-Z]?)(?![\d\p{L}])/u;
    static STREET_WORD = /(stra(ß|ss)e|str\.|weg|allee|platz|ring|gasse|damm|ufer|chaussee|steig|pfad|markt|hof|feld|berg|garten|winkel|kamp|esch|wall|graben|landstr)/i;
    static PHONE_LABEL = /(?:^|[\s|·,;])(?:tel(?:efon)?|mobil|handy|fon|phone)\.?[ \t]*(?:nr\.?)?[ \t]*[:.]?[ \t]*((?:\+|0)[\d \t()/.-]{5,}\d)/i;
    static FIRST_LABEL = /^vorname[ \t]*[:.][ \t]*(.+)$/i;
    static LAST_LABEL = /^(?:nach|familien)name[ \t]*[:.][ \t]*(.+)$/i;

    /** Sieht der Text nach einem Lebenslauf aus (Dateiname oder Überschrift)? */
    static isResume(text, fileName = "") {
        if (/lebenslauf|curriculum|\bcv\b|resume|r(é|e)sum(é|e)|vita/i.test(String(fileName))) return true;
        const head = ProfileFromText.lines(text).slice(0, 15).join("\n");
        return /lebenslauf|curriculum\s+vitae|tabellarischer|pers(ö|oe)nliche\s+daten/i.test(head);
    }

    static lines(text) {
        return String(text ?? "").split(/\r?\n/).map(line => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
    }

    /**
     * @param {string} text Text des Lebenslaufs.
     * @returns {{firstname?: string, lastname?: string, street?: string, zip?: string, city?: string, phone?: string, email?: string}}
     */
    static extract(text) {
        const head = ProfileFromText.lines(text).slice(0, ProfileFromText.HEAD_LINES);
        const result = {};

        const email = head.join("\n").match(PersonalDataFilter.EMAIL);
        if (email) result.email = email[0];

        for (const line of head) {
            const labeled = line.match(ProfileFromText.PHONE_LABEL);
            if (labeled && PersonalDataFilter.isPhone(labeled[1])) {
                result.phone = labeled[1].trim();
                break;
            }
        }
        if (!result.phone) {
            for (const line of head) {
                const match = [...line.matchAll(PersonalDataFilter.PHONE)].map(found => found[0]).find(value => PersonalDataFilter.isPhone(value) && !/^\d{5}\b/.test(value.trim()));
                if (match) {
                    result.phone = match.trim();
                    break;
                }
            }
        }

        let addressIndex = -1;
        for (let index = 0; index < head.length; index++) {
            const line = head[index].replace(/^(anschrift|adresse|wohnort)[ \t]*[:.]?[ \t]*/i, "");
            const zipCity = line.match(ProfileFromText.ZIP_CITY);
            if (!zipCity || /\b(19|20)\d{2}\s*[-–]/.test(line)) continue;
            result.zip = zipCity[1];
            result.city = zipCity[2].trim();
            addressIndex = index;
            const before = line.slice(0, zipCity.index).replace(/[,|·\s-]+$/, "");
            const street = ProfileFromText.street(before.split(/[|·]/).pop()) || ProfileFromText.street(head[index - 1] ?? "");
            if (street) result.street = street;
            break;
        }

        const all = ProfileFromText.lines(text);
        const name = ProfileFromText.name(head, addressIndex, all, result.email ?? "");
        if (name) Object.assign(result, name);
        return result;
    }

    static street(text) {
        const value = String(text ?? "").replace(/^(anschrift|adresse|wohnort)[ \t]*[:.]?[ \t]*/i, "").trim();
        const match = value.match(ProfileFromText.STREET);
        if (!match) return "";
        const street = match[1].trim();
        if (!ProfileFromText.STREET_WORD.test(street) && street.split(" ").length < 2) return "";
        return street;
    }

    /**
     * Name finden. Zuerst beschriftete Zeilen (Vorname:/Nachname:), sonst Kandidaten mit Punkten:
     * - Kopf: eigene Zeile ganz oben (+3) bzw. in den ersten Zeilen (+1), direkt über der Anschrift (+2)
     * - Beschriftung im ganzen Text: Name, Kontoinhaber, Zahlungsempfänger, Bewerber, Unterschrift,
     *   "Lebenslauf von ..." (+4)
     * - E-Mail-Adresse enthält Vor- und Nachname (+4) bzw. einen Teil (+2)
     * - Kommt im ganzen Text mehrfach vor, z.B. in Kopf-/Fußzeilen (2x +1, 3x +3, öfter +4) - der häufigste gewinnt
     * - Name nach der Unterschrift: eigene Zeile unter "Ort, Datum" (+3), eigene Zeile ganz am Ende (+3),
     *   sonst in den letzten Zeilen (+1)
     * Übernommen wird der Kandidat mit den meisten Punkten, wenn er mindestens 3 hat.
     */
    static name(head, addressIndex, all = head, email = "") {
        let first = "";
        let last = "";
        for (const line of head) {
            const firstMatch = line.match(ProfileFromText.FIRST_LABEL);
            if (firstMatch) first = firstMatch[1].trim();
            const lastMatch = line.match(ProfileFromText.LAST_LABEL);
            if (lastMatch) last = lastMatch[1].trim();
        }
        if (first && last) {
            return { firstname: ProfileFromText.title(first), lastname: ProfileFromText.title(last) };
        }

        const candidates = new Map();
        const add = (words, index, standalone, labeled = false) => {
            const key = words.join(" ");
            const entry = candidates.get(key) ?? { words, lines: new Set(), standalone: [], labeled: false, firstIndex: index };
            entry.lines.add(index);
            if (standalone) entry.standalone.push(index);
            if (labeled) entry.labeled = true;
            candidates.set(key, entry);
        };
        all.forEach((line, index) => {
            const labelMatch = line.match(ProfileFromText.NAME_HINT);
            const rest = labelMatch ? line.slice(labelMatch[0].length) : line;
            if (labelMatch) {
                const split = ProfileFromText.split(rest.split(/[|·,;(]/)[0].replace(/,.*$/, "")) ?? ProfileFromText.split(rest);
                if (split) add([...split.firstname.split(" "), ...split.lastname.split(" ")], index, true, true);
            }
            ProfileFromText.runs(line).forEach(run => add(run.words, index, run.standalone));
        });
        // Vor- und Nachname untereinander (je eine Zeile) im Kopf
        for (let index = 0; index < Math.min(head.length - 1, 8); index++) {
            const one = ProfileFromText.runs(head[index], 1);
            const two = ProfileFromText.runs(head[index + 1], 1);
            if (one.length === 1 && two.length === 1 && one[0].words.length === 1 && two[0].words.length === 1 && one[0].standalone && two[0].standalone && one[0].words[0] !== two[0].words[0]) {
                add([one[0].words[0], two[0].words[0]], index, true);
            }
        }

        const local = ProfileFromText.plain(String(email).split("@")[0]);
        let firstStandalone = true;
        const scored = [...candidates.values()].sort((a, b) => a.firstIndex - b.firstIndex).map(entry => {
            let score = entry.labeled ? 4 : 0;
            const top = entry.standalone.filter(index => index < head.length);
            if (top.some(index => index < 3) && firstStandalone) {
                score += 3;
                firstStandalone = false;
            } else if (top.some(index => index < 8)) score += 1;
            if (addressIndex > 0 && top.some(index => index === addressIndex - 1 || index === addressIndex - 2)) score += 2;
            if (local) {
                const parts = entry.words.filter(word => !ProfileFromText.PARTICLE.test(word)).map(ProfileFromText.plain);
                const hits = parts.filter(part => part.length >= 3 && local.includes(part)).length;
                if (hits >= 2) score += 4;
                else if (hits === 1) score += 2;
            }
            const count = entry.lines.size;
            score += count >= 4 ? 4 : count === 3 ? 3 : count - 1;
            // Unterschrift: eigene Zeile direkt unter "Ort, Datum"
            if (entry.standalone.some(index => index > 0 && ProfileFromText.DATE_LINE.test(all[index - 1] ?? ""))) score += 3;
            else if (entry.standalone.some(index => index >= all.length - 3 && index >= 8)) score += 3;
            else if ([...entry.lines].some(index => index >= all.length - 6 && index >= 12)) score += 1;
            return { entry, score };
        }).filter(item => item.score >= 3);
        if (!scored.length) return null;
        scored.sort((a, b) => b.score - a.score || a.entry.firstIndex - b.entry.firstIndex);
        return ProfileFromText.split(scored[0].entry.words.join(" "));
    }

    /**
     * Folgen von 2-4 namensartigen Wörtern in einer Zeile ("Jörg Deymann", "JÖRG DEYMANN", "Anna von Berg").
     * @returns {{words: string[], standalone: boolean}[]} Wörter (Großbuchstaben -> normale Schreibweise).
     */
    static runs(line, min = 2) {
        const tokens = String(line).split(/[ \t]+/);
        const result = [];
        let run = [];
        const flush = () => {
            while (run.length && ProfileFromText.PARTICLE.test(run[run.length - 1])) run.pop();
            while (run.length && ProfileFromText.PARTICLE.test(run[0])) run.shift();
            if (run.length >= min && run.length <= 4) {
                const standalone = run.length === tokens.filter(token => token.replace(/[,;:|·•]/g, "")).length;
                result.push({ words: run, standalone });
            }
            run = [];
        };
        tokens.forEach(raw => {
            const word = ProfileFromText.word(raw);
            if (word) {
                run.push(word);
                if (/[,;:|·]$/.test(raw)) flush();
            } else flush();
        });
        flush();
        return result;
    }

    /** Einzelnes Wort als Teil eines Namens (normale Schreibweise) oder null. */
    static word(raw) {
        const word = String(raw).replace(/[,;:|·•]+$/, "");
        if (ProfileFromText.PARTICLE.test(word)) return word.toLowerCase();
        let value = "";
        if (ProfileFromText.NAME_WORD.test(word)) value = word;
        else if (/^[\p{Lu}]{3,}(?:-[\p{Lu}]{2,})?$/u.test(word)) value = ProfileFromText.title(word);
        if (!value || ProfileFromText.NOT_NAME.test(value) || ProfileFromText.STOP.test(value)) return null;
        return value;
    }

    /** "DEYMANN" -> "Deymann", "MÜLLER-LÜDENSCHEIDT" -> "Müller-Lüdenscheidt". */
    static title(value) {
        return String(value).trim().split(/(\s+|-)/).map(part => /^[\p{L}]+$/u.test(part) && part === part.toUpperCase() && part.length > 1
            ? part.charAt(0) + part.slice(1).toLowerCase()
            : part).join("");
    }

    /** Für den Vergleich mit der E-Mail-Adresse: klein, Umlaute ausgeschrieben, nur Buchstaben. */
    static plain(value) {
        return String(value).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z]/g, "");
    }

    /** "Max Mustermann", "Dr. Anna von Berg", "Mustermann, Max" -> { firstname, lastname } oder null. */
    static split(value) {
        let text = String(value ?? "").trim();
        if (/\d|@/.test(text)) return null;
        let words;
        text = text.split(/\s+/).map(word => (ProfileFromText.word(word) ?? word.replace(/,$/, "")) + (word.endsWith(",") ? "," : "")).join(" ");
        if (/^[^,]+,[^,]+$/.test(text)) {
            const [lastPart, firstPart] = text.split(",").map(part => part.trim());
            words = [...firstPart.split(" "), "|", ...lastPart.split(" ")];
        } else {
            words = text.split(" ");
        }
        words = words.filter(word => !ProfileFromText.TITLE.test(word));
        const bar = words.indexOf("|");
        const plain = words.filter(word => word !== "|");
        if (plain.length < 2 || plain.length > 4) return null;
        if (plain.some(word => ProfileFromText.NOT_NAME.test(word))) return null;
        if (!plain.every(word => ProfileFromText.NAME_WORD.test(word) || ProfileFromText.PARTICLE.test(word))) return null;
        if (!ProfileFromText.NAME_WORD.test(plain[0]) || !ProfileFromText.NAME_WORD.test(plain[plain.length - 1])) return null;
        let cut = bar >= 0 ? bar : plain.length - 1;
        if (bar < 0) {
            while (cut > 1 && ProfileFromText.PARTICLE.test(plain[cut - 1])) cut--;
        }
        return { firstname: plain.slice(0, cut).join(" "), lastname: plain.slice(cut).join(" ") };
    }

    /**
     * Leere Felder des Profils füllen. Vor- und Nachname sowie PLZ und Ort nur gemeinsam.
     * @returns {string[]} Beschriftungen der eingetragenen Felder.
     */
    static fill(profile, found) {
        const filled = [];
        const empty = key => !String(profile[key] ?? "").trim();
        const set = key => {
            if (found[key] && empty(key)) {
                profile[key] = found[key];
                filled.push(ProfileFromText.LABELS[key]);
            }
        };
        if (found.firstname && found.lastname && empty("firstname") && empty("lastname")) {
            set("firstname");
            set("lastname");
        }
        set("street");
        if (found.zip && found.city && empty("zip") && empty("city")) {
            set("zip");
            set("city");
        }
        set("phone");
        set("email");
        return filled;
    }
}
