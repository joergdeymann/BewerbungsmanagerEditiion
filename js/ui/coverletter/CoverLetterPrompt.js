/**
 * Stellt den Auftrag an die KI zusammen: Regeln, Angaben zur Stelle, Texte der Firma und Texte aus den eigenen
 * Unterlagen. Derselbe Auftrag dient zum Kopieren in einen kostenlosen KI-Chat und für den Abruf über die Schnittstelle.
 * Reine Funktionen (ohne DOM), damit sie in Node getestet werden können.
 */
export class CoverLetterPrompt {
    /** Trennzeile zwischen Anschreiben und E-Mail in der Antwort der KI. */
    static EMAIL_MARKER = "=== E-MAIL ===";
    static TEXT_MAX = 15000;
    static TOTAL_MAX = 45000;

    /**
     * Vorschlag für die Texte der Firma aus den Daten der Bewerbung.
     * @param {object} app Bewerbung (AppModel oder dessen data).
     * @returns {{id: string, title: string, text: string, on: boolean, auto: boolean}[]} Texte (auto = Vorschlag, wird bei "neu laden" ersetzt).
     */
    static companyTexts(app) {
        const texts = [];
        const add = (title, text) => {
            const value = CoverLetterPrompt.clean(text);
            if (value) texts.push({ id: CoverLetterPrompt.id(), title, text: value, on: true, auto: true });
        };

        const postings = (app.importedRawData ?? []).filter(entry => entry && !entry.supplement && entry.content);
        postings.forEach((entry, index) => add(postings.length > 1 ? `Stellenanzeige ${index + 1}` : "Stellenanzeige", CoverLetterPrompt.htmlToText(entry.content)));

        const q = app.qualifications ?? {};
        const area = (label, value) => {
            const items = [...(value?.content ?? []), ...(value?.tags ?? [])].map(item => String(item).trim()).filter(Boolean);
            return items.length ? `${label}:\n${[...new Set(items)].map(item => `- ${item}`).join("\n")}` : "";
        };
        add("Anforderungen", [area("Muss", q.required), area("Wünschenswert", q.preferred), area("Persönlich", q.personal)].filter(Boolean).join("\n\n"));

        const tasks = (app.job?.tasks ?? []).map(task => String(task).trim()).filter(Boolean);
        if (tasks.length) add("Aufgaben", tasks.map(task => `- ${task}`).join("\n"));

        if (app.company?.description) add("Über die Firma", app.company.description);
        return texts;
    }

    /**
     * Ansprechpartner für die Anrede: der der Stelle zugeordnete, sonst der erste mit Nachnamen.
     * @returns {object|null} Kontakt (data).
     */
    static contact(app) {
        const contacts = (app.contacts ?? []).map(contact => contact?.data ?? contact).filter(Boolean);
        const contactId = app.job?.contactId;
        return contacts.find(contact => contactId && contact.id === contactId && contact.name?.lastname)
            ?? contacts.find(contact => contact.name?.lastname)
            ?? null;
    }

    /**
     * Anrede nach DIN 5008.
     * @param {object|null} contact Kontakt (data).
     * @returns {string} z.B. "Sehr geehrte Frau Dr. Müller,".
     */
    static salutation(contact) {
        const name = contact?.name ?? {};
        const lastname = String(name.lastname ?? "").trim();
        const salutation = String(name.salutation ?? "").trim().toLowerCase();
        const title = String(name.title ?? "").trim();
        if (lastname && /^(frau|fr\.?)$/.test(salutation)) return `Sehr geehrte Frau ${title ? `${title} ` : ""}${lastname},`;
        if (lastname && /^(herr|hr\.?|herrn)$/.test(salutation)) return `Sehr geehrter Herr ${title ? `${title} ` : ""}${lastname},`;
        if (lastname && name.firstname) return `Guten Tag ${String(name.firstname).trim()} ${lastname},`;
        return "Sehr geehrte Damen und Herren,";
    }

    /**
     * @param {object} input Angaben.
     * @param {object} input.app Bewerbung (data).
     * @param {object} input.profile Meine Angaben (data).
     * @param {{title: string, text: string, on?: boolean}[]} input.companyTexts Texte der Firma.
     * @param {{title: string, text: string}[]} input.documentTexts Ausgewählte Texte aus den eigenen Unterlagen.
     * @param {string} [input.current] Bisheriger Text (Klartext) zum Überarbeiten.
     * @param {string} [input.wish] Zusätzlicher Wunsch des Benutzers.
     * @param {boolean} [input.withEmail] Zusätzlich ein kurzes E-Mail-Anschreiben (für den Versand der Unterlagen).
     * @param {string} [input.currentEmail] Bisherige E-Mail (Klartext) zum Überarbeiten.
     * @returns {{system: string, prompt: string, full: string, truncated: boolean}} Auftrag.
     */
    static build({ app, profile, companyTexts, documentTexts, current = "", wish = "", withEmail = false, currentEmail = "" }) {
        const salutation = CoverLetterPrompt.salutation(CoverLetterPrompt.contact(app));
        const rules = String(profile?.rules ?? "").split("\n").map(rule => rule.replace(/^[-*•\d.)\s]+/, "").trim()).filter(Boolean);

        const system = [
            "Du schreibst Bewerbungsanschreiben auf Deutsch für die Person, deren Unterlagen unten stehen.",
            "Halte dich genau an diese Regeln:",
            ...rules.map(rule => `- ${rule}`),
            "",
            "Form der Antwort (nur Klartext, kein Markdown außer **fett** für einzelne Wörter, keine Erklärungen davor oder danach):",
            "Zeile 1: \"Betreff: \" und ein kurzer Betreff mit der Stellenbezeichnung" + (app.job?.referenceNumber ? " und der Kennziffer" : "") + ".",
            `Dann eine Leerzeile, dann genau diese Anrede: ${salutation}`,
            "Dann die Absätze, getrennt durch Leerzeilen.",
            "Keine Grußformel, keinen Namen, keine Anschrift, kein Datum - das ergänzt das Programm.",
            ...(withEmail ? [
                "",
                `Danach zusätzlich eine kurze E-Mail, mit der die Bewerbung als Anhang verschickt wird. Form: eine Zeile "${CoverLetterPrompt.EMAIL_MARKER}",`,
                "dann \"Betreff: \" mit einem kurzen Betreff, eine Leerzeile, dieselbe Anrede, dann 3 bis 5 kurze Sätze:",
                "Interesse an der Stelle in einem Satz, ein bis zwei stärkste Punkte, Hinweis auf Anschreiben und Lebenslauf im Anhang, Bitte um ein Gespräch.",
                "Das Anschreiben nicht wiederholen. Für die E-Mail gelten dieselben Regeln. Keine Grußformel, keinen Namen, keine Kontaktdaten."
            ] : [])
        ].join("\n");

        let truncated = false;
        const limit = text => {
            const value = String(text ?? "").trim();
            if (value.length <= CoverLetterPrompt.TEXT_MAX) return value;
            truncated = true;
            return `${value.slice(0, CoverLetterPrompt.TEXT_MAX)}\n[... gekürzt]`;
        };

        const job = app.job ?? {};
        const company = app.company ?? {};
        const facts = [
            `Stelle: ${job.title || "(nicht angegeben)"}`,
            `Firma: ${company.name || "(nicht angegeben)"}`,
            job.referenceNumber ? `Kennziffer: ${job.referenceNumber}` : "",
            `Anrede: ${salutation}`
        ].filter(Boolean);

        const sections = [
            "# Angaben zur Stelle",
            facts.join("\n"),
            "",
            "# Texte der Firma (Anforderungen, Anzeige)"
        ];
        const companyOn = (companyTexts ?? []).filter(entry => entry.on !== false && String(entry.text ?? "").trim());
        if (!companyOn.length) sections.push("(keine)");
        companyOn.forEach(entry => sections.push(`## ${entry.title || "Text"}`, limit(entry.text), ""));

        sections.push("# Meine Unterlagen (Lebenslauf, Zeugnisse, frühere Anschreiben)");
        const documents = (documentTexts ?? []).filter(entry => String(entry.text ?? "").trim());
        if (!documents.length) sections.push("(keine)");
        documents.forEach(entry => sections.push(`## ${entry.title || "Unterlage"}`, limit(entry.text), ""));

        if (String(current).trim()) {
            sections.push("# Bisheriger Entwurf (bitte überarbeiten, nicht von vorn anfangen)", limit(current), "");
        }
        if (withEmail && String(currentEmail).trim()) {
            sections.push("# Bisherige E-Mail (bitte ebenfalls überarbeiten)", limit(currentEmail), "");
        }
        if (String(wish).trim()) sections.push("# Mein zusätzlicher Wunsch", String(wish).trim(), "");
        const task = withEmail
            ? "Schreibe jetzt das Anschreiben und danach die E-Mail für diese Stelle nach den Regeln und in der vorgegebenen Form."
            : "Schreibe jetzt das Anschreiben für diese Stelle nach den Regeln und in der vorgegebenen Form.";
        sections.push("# Auftrag", task);

        let prompt = sections.join("\n").replace(/\n{3,}/g, "\n\n");
        if (prompt.length > CoverLetterPrompt.TOTAL_MAX) {
            truncated = true;
            prompt = `${prompt.slice(0, CoverLetterPrompt.TOTAL_MAX)}\n[... gekürzt]\n\n# Auftrag\n${task}`;
        }
        return { system, prompt, full: `${system}\n\n${prompt}`, truncated };
    }

    /** HTML einer importierten Seite -> lesbarer Text. */
    static htmlToText(html) {
        const text = String(html ?? "");
        if (!/<[a-z][^>]*>/i.test(text)) return text;
        return text
            .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/(p|div|li|h[1-6]|tr|section|article|ul|ol)>/gi, "\n")
            .replace(/<li[^>]*>/gi, "- ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&nbsp;/g, " ")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"")
            .replace(/&#0?39;/g, "'");
    }

    /** Leerzeichen und Leerzeilen zusammenfassen. */
    static clean(text) {
        return String(text ?? "")
            .replace(/\r\n?/g, "\n")
            .replace(/[ \t ]+/g, " ")
            .split("\n").map(line => line.trim()).join("\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }

    static id() {
        return globalThis.crypto?.randomUUID?.() ?? `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    }
}
