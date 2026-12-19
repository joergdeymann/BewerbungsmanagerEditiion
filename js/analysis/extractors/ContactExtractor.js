import { ContactConstants } from "../../constants/ContactConstants.js";
import { CompanyConstants } from "../../constants/CompanyConstants.js";
import { ImportConstants } from "../../constants/ImportConstants.js";

/**
 * Findet Ansprechpartner in einem Anzeigentext und ermittelt Position, E-Mail und Telefon.
 *
 * Quellen: die Anrede ("Herr/Frau <Titel> <Name>") und, nachrangig, ein Name ohne Anrede direkt hinter
 * einem Auslöser ("Ihr Ansprechpartner: Max Mustermann"). Ohne Anrede gelten strenge Regeln, damit keine
 * falschen Personen entstehen (siehe parseStrictName); im Zweifel wird nichts übernommen.
 */
export class ContactExtractor {
    /**
     * @param {string[]} lines Bereinigte Textzeilen (gesamter Anzeigentext).
     */
    constructor(lines) {
        this.lines = lines;
    }

    /**
     * Liefert alle gefundenen Ansprechpartner (dedupliziert nach Name).
     * @returns {Array<{name: object, role: string, email: string, phone: string}>}
     */
    extractContacts() {
        const contacts = [];
        const seen = new Set();

        for (const person of [...this.matchSalutations(), ...this.matchTriggers(), ...this.matchInvites()]) {
            const key = `${person.firstname} ${person.lastname}`.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);

            const contactLines = person.block ?? this.findContactLines(person);

            contacts.push({
                name: {
                    salutation: person.salutation,
                    title: person.title,
                    firstname: person.firstname,
                    lastname: person.lastname
                },
                role: this.findRole(person.firstname, person.lastname) || this.inlineRole(person),
                email: this.findContactValue(contactLines, CompanyConstants.EMAIL_PATTERN_G),
                phone: this.findContactValue(contactLines, CompanyConstants.PHONE_PATTERN_G),
                addressForm: this.addressForm(contactLines)
            });
        }

        return contacts.length ? contacts : this.contactsFromEmail();
    }

    /** "Du" für den Ansprechpartner, wenn die Anzeige es sagt ("#gerneperdu", "gerne per Du"), sonst "". */
    addressForm(contactLines) {
        return contactLines.some(line => ContactConstants.DU_REGEX.test(line)) ? "du" : "";
    }

    /** Position direkt hinter dem Namen in derselben Zeile: "Jochen Vos, Gruppenleiter Kernbanksysteme, E-Mail: ...". */
    inlineRole(person) {
        const fullName = `${person.firstname} ${person.lastname}`.toLowerCase();
        for (const line of this.lines) {
            const index = line.toLowerCase().indexOf(fullName);
            if (index < 0) continue;
            const after = line.slice(index + fullName.length).replace(/^\s*[,–-]\s*/, "");
            const role = after.split(/\s*[,;|]\s*/)[0]?.trim() ?? "";
            if (role && role.length <= ContactConstants.ROLE_MAX_LENGTH && !ContactConstants.ROLE_LABEL_REGEX.test(role)
                && !CompanyConstants.EMAIL_PATTERN.test(role) && !CompanyConstants.PHONE_PATTERN.test(role) && /^\p{L}/u.test(role)) return role;
        }
        return "";
    }

    /**
     * Ohne erkannten Namen: Ansprechpartner aus einer persönlichen E-Mail-Adresse ("jochen.vos@olb.de" ->
     * Jochen Vos), nicht aus Sammeladressen (info@, jobs@, bewerbung@ ...).
     */
    contactsFromEmail() {
        for (const line of this.lines) {
            const match = line.match(ContactConstants.NAME_EMAIL_REGEX);
            if (!match) continue;
            const [first, last] = [match[1], match[2]].map(part => part.toLowerCase());
            if (ContactConstants.GENERIC_EMAIL_NAMES.includes(first) || ContactConstants.GENERIC_EMAIL_NAMES.includes(last)) continue;
            const cap = value => value.charAt(0).toUpperCase() + value.slice(1);
            const person = { salutation: "", title: "", firstname: cap(first), lastname: cap(last) };
            const index = this.lines.indexOf(line);
            const block = this.lines.slice(Math.max(0, index - 2), index + 3);
            return [{
                name: person,
                role: this.inlineRole(person),
                email: match[0],
                phone: this.findValue(block, CompanyConstants.PHONE_PATTERN_G),
                addressForm: this.addressForm(block)
            }];
        }
        return [];
    }

    /**
     * Findet alle Anrede-Vorkommen in den Zeilen und zerlegt Titel und Namen.
     * @returns {Array<{salutation: string, title: string, firstname: string, lastname: string}>}
     */
    matchSalutations() {
        const results = [];
        const regex = new RegExp(ContactConstants.SALUTATION_START_REGEX.source, "gu");

        for (const line of this.lines) {
            for (const match of line.matchAll(regex)) {
                const person = this.parseName(match[2]);
                if (!person) continue;

                results.push({
                    salutation: ContactConstants.SALUTATION_MAP[match[1].toLowerCase()] ?? "",
                    ...person
                });
            }
        }

        return results;
    }

    /**
     * Findet Namen ohne Anrede hinter einem Auslöser (Ansprechpartner/-in, Kontaktperson, Kontakt). Steht der
     * Auslöser allein in der Zeile, zählt die nächste Zeile, wenn sie nur aus einem Namen besteht.
     * @returns {Array<{salutation: string, title: string, firstname: string, lastname: string}>} Personen ohne Anrede.
     */
    matchTriggers() {
        const results = [];

        this.lines.forEach((line, index) => {
            const match = line.trim().match(ContactConstants.TRIGGER_REGEX);
            if (!match) return;

            // "(#gerneperdu) Jochen Vos, ..." - Hashtags/Klammern vor dem Namen überspringen
            const rest = match[1].replace(ContactConstants.LEADING_TAGS_REGEX, "").trim();
            const alone = ContactConstants.TRIGGER_ALONE_REGEX.test(line.trim());
            const person = this.parseStrictName(rest || (alone ? this.nextContentLine(index) : ""));

            if (person) results.push({ salutation: "", ...person });
        });

        return results;
    }

    /**
     * Name allein in einer Zeile, direkt danach eine persönliche Einladung ("... gerne direkt bei mir melden") und
     * eine E-Mail-Adresse (z.B. Karriereseite: "Daniela Lawrenz" / "... bei mir melden." / "Kontakt aufnehmen
     * (personal@firma.de)"). Ohne Einladung und E-Mail im Block wird nichts übernommen.
     * @returns {Array<{salutation: string, title: string, firstname: string, lastname: string, block: string[]}>}
     */
    matchInvites() {
        const results = [];
        this.lines.forEach((line, index) => {
            const text = line.trim();
            if (!text || text.split(/\s+/).length > 3 || /[@\d]/.test(text)) return;
            const person = this.parseStrictName(text);
            if (!person) return;
            const block = this.lines.slice(index + 1, index + 1 + ContactConstants.INVITE_LOOKAHEAD);
            const invite = block.findIndex(item => ContactConstants.INVITE_REGEX.test(item));
            if (invite < 0) return;
            if (!block.some(item => CompanyConstants.EMAIL_PATTERN.test(item))) return;
            results.push({ salutation: "", ...person, block: [line, ...block] });
        });
        return results;
    }

    /**
     * Zerlegt Text ohne Anrede streng in Titel, Vor- und Nachname. Nur ein Name aus genau zwei Wörtern
     * (Großbuchstabe, dann Kleinbuchstaben), der kein Stoppwort ist. Es wird verworfen, wenn danach ohne
     * Trennzeichen (Komma, Punkt, Klammer) ein weiteres großgeschriebenes Wort folgt (3 Namen, Firma,
     * Rechtsform, Abteilung) oder der Text mit einer Anrede beginnt (das erledigt die Anrede-Erkennung).
     * @param {string} rest Text hinter dem Auslöser.
     * @returns {{title: string, firstname: string, lastname: string}|null} Person oder null.
     */
    parseStrictName(rest) {
        const tokens = String(rest ?? "").trim().split(/\s+/).filter(Boolean);
        const titles = [];
        let index = 0;

        while (index < tokens.length && ContactConstants.TITLE_REGEX.test(tokens[index].replace(/[,;:]+$/, ""))) {
            titles.push(tokens[index].replace(/[,;:.]+$/, ""));
            index++;
        }

        const first = tokens[index];
        const last = tokens[index + 1];
        const after = tokens[index + 2];
        if (!first || !last) return null;

        const firstname = first;
        const lastname = last.replace(/[,;:.)]+$/, "");
        if (!this.isStrictName(firstname) || !this.isStrictName(lastname)) return null;
        const separated = /[,;:.)]$/.test(last);
        if (after !== undefined && !separated && /^\p{Lu}/u.test(after)) return null;
        if (ContactConstants.LEGAL_FORM_HINT.test(`${firstname} ${lastname} ${after ?? ""}`)) return null;

        return { title: titles.join(" "), firstname, lastname };
    }

    /**
     * @param {string} token Namensbestandteil.
     * @returns {boolean} true, wenn das Wort wie ein Name aussieht und kein Stoppwort ist.
     */
    isStrictName(token) {
        return ContactConstants.STRICT_NAME_REGEX.test(token)
            && !ContactConstants.NAME_STOP_WORDS.includes(token.toLowerCase());
    }

    /**
     * Zerlegt den Text hinter der Anrede in Titel, Vor- und Nachname.
     * @param {string} rest Text hinter der Anrede.
     * @returns {{title: string, firstname: string, lastname: string}|null}
     */
    parseName(rest) {
        const parts = [];
        const titles = [];

        for (const token of (rest ?? "").trim().split(/\s+/)) {
            const clean = token.replace(/[,;:]+$/, "");
            const value = clean.replace(/\.+$/, "");

            if (ContactConstants.TITLE_REGEX.test(clean)) {
                if (parts.length) break;
                titles.push(value);
                continue;
            }

            if (!ContactConstants.NAME_TOKEN_REGEX.test(value)) break;
            parts.push(value);
            if (parts.length === 2) break;
        }

        if (parts.length < 2) return null;

        return { title: titles.join(" "), firstname: parts[0], lastname: parts[1] };
    }

    /**
     * Ermittelt die Zeilen des Kontaktblocks zu einem Ansprechpartner.
     *
     * Der Block beginnt bei jeder Zeile, die den Namen enthaelt, und reicht bis
     * zu einem Stop-Marker, zur naechsten Person oder zur harten Grenze
     * CONTACT_BLOCK_SIZE. Leerzeilen verkuerzen das Fenster auf
     * CONTACT_TAIL_SIZE, sodass Adress- und Firmenzeilen mitgelesen werden,
     * der Block aber nicht in den naechsten Abschnitt ausufert.
     * @param {{firstname: string, lastname: string}} person Erkannter Ansprechpartner.
     * @returns {string[]} Zeilen des Kontaktblocks, in Dokumentreihenfolge.
     */
    findContactLines(person) {
        const fullName = `${person.firstname} ${person.lastname}`.toLowerCase();
        const indexes = new Set();

        for (let i = 0; i < this.lines.length; i++) {
            if (!this.isNameLine(i, fullName)) continue;

            let tail = ContactConstants.CONTACT_BLOCK_SIZE;

            for (let j = i; j < i + ContactConstants.CONTACT_BLOCK_SIZE; j++) {
                if (j >= this.lines.length) break;
                if (j > i && this.startsOtherContact(this.lines[j])) break;
                if (j > i && ContactConstants.CONTACT_BLOCK_STOP_REGEX.test(this.lines[j].trim())) break;
                if (!this.lines[j].trim()) tail = ContactConstants.CONTACT_TAIL_SIZE;
                if (tail <= 0) break;

                indexes.add(j);
                tail--;
            }
        }

        return [...indexes].sort((a, b) => a - b).map(index => this.lines[index]);
    }

    /**
     * Prueft, ob eine Zeile den Namen enthaelt. Neben dem vollen Namen wird auch
     * der Nachname allein akzeptiert, damit Adress- und Firmenzeilen erfasst werden.
     * @param {number} index Zeilenindex.
     * @param {string} fullName Voller Name in Kleinschreibung.
     * @returns {boolean} true, wenn die Zeile zum Ansprechpartner gehoert.
     */
    isNameLine(index, fullName) {
        const line = this.lines[index].toLowerCase();
        return line.includes(fullName);
    }

    /**
     * Prüft, ob eine Zeile mit einem weiteren Ansprechpartner beginnt
     * (damit der Kontaktblock dort endet).
     * @param {string} line Zu prüfende Zeile.
     * @returns {boolean} true, wenn die Zeile eine neue Person einleitet.
     */
    startsOtherContact(line) {
        const regex = new RegExp(ContactConstants.SALUTATION_START_REGEX.source, "u");

        return regex.test(line ?? "");
    }

    /**
     * Liefert E-Mail oder Telefonnummer fuer einen Ansprechpartner.
     *
     * Reihenfolge: zuerst der Kontaktblock (dort bevorzugt Zeilen mit einer
     * Kontakt-Beschriftung), danach - nur wenn im Block nichts gefunden wurde -
     * der gesamte Anzeigentext. Dadurch greift die Zentrale bzw. die
     * Firmenadresse, wenn der Kontakt selbst keine Nummer nennt.
     * @param {string[]} contactLines Zeilen des Kontaktblocks.
     * @param {RegExp} pattern Such-Regex.
     * @returns {string} Treffer oder "".
     */
    findContactValue(contactLines, pattern) {
        return this.findValue(contactLines, pattern) || this.findValue(this.lines, pattern);
    }

    /**
     * Liefert den passenden Wert aus einer Zeilenliste. Zeilen mit einer
     * Kontakt-Beschriftung ("E-Mail:", "Tel.:") werden bevorzugt, damit bei
     * mehreren Nennungen die zum Kontakt gehoerende gewaehlt wird.
     * @param {string[]} lines Zu durchsuchende Zeilen.
     * @param {RegExp} pattern Such-Regex (frische Instanz, damit lastIndex nicht leakt).
     * @returns {string} Treffer oder "".
     */
    findValue(lines, pattern) {
        const regex = new RegExp(pattern.source, pattern.flags.replace("g", ""));
        const labeled = lines.find(line =>
            ContactConstants.CONTACT_LABEL_REGEX.test(line) && regex.test(line)
        );

        if (labeled) return labeled.match(regex)[0].trim();

        for (const line of lines) {
            const match = line.match(regex);
            if (match) return match[0].trim();
        }

        return "";
    }

    /**
     * Sucht die Positionszeile direkt unter der alleinstehenden Namenszeile.
     * @param {string} firstname Vorname.
     * @param {string} lastname Nachname.
     * @returns {string} Position oder "".
     */
    findRole(firstname, lastname) {
        const fullName = `${firstname} ${lastname}`.toLowerCase();

        for (let i = 0; i < this.lines.length; i++) {
            const line = this.lines[i].trim().toLowerCase();
            const isNameLine = line === fullName || line.endsWith(` ${fullName}`);
            if (!isNameLine) continue;

            const candidate = this.nextContentLine(i);
            if (candidate && this.isRoleLine(candidate)) return candidate.trim();
        }

        return "";
    }

    /**
     * Erste nicht-leere Zeile nach dem angegebenen Index.
     * @param {number} index Ausgangsindex.
     * @returns {string} Folgezeile oder "".
     */
    nextContentLine(index) {
        for (let i = index + 1; i < this.lines.length; i++) {
            const value = this.lines[i].trim();
            if (value) return value;
        }

        return "";
    }

    /**
     * Prüft, ob eine Zeile eine Positionsangabe sein kann.
     * @param {string} line Zu prüfende Zeile.
     * @returns {boolean} true, wenn die Zeile wie eine Position aussieht.
     */
    isRoleLine(line) {
        if (line.length > ContactConstants.ROLE_MAX_LENGTH) return false;
        if (/\d/.test(line) || /@/.test(line)) return false;
        if (ContactConstants.ROLE_LABEL_REGEX.test(line)) return false;
        if (/https?:|www\./i.test(line)) return false;
        if (ContactConstants.LEGAL_FORM_HINT.test(line)) return false;

        // Eine Stellenbezeichnung ("... (m/w/d)") ist keine Position der Person.
        return !ImportConstants.ANCHOR_GENDER_REGEX.test(line);
    }
}