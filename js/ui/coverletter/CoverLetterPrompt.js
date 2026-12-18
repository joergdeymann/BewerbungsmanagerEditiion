/**
 * Stellt den Auftrag an die KI zusammen: Regeln, Angaben zur Stelle und die Quellen (CoverLetterSources) - Texte
 * der Firma und aus den eigenen Unterlagen, ohne persönliche Angaben. Die Anrede setzt die App selbst ein. Derselbe Auftrag dient zum Kopieren in einen kostenlosen KI-Chat und für den Abruf über die Schnittstelle.
 * Reine Funktionen (ohne DOM), damit sie in Node getestet werden können.
 */
export class CoverLetterPrompt {
    /** Trennzeile zwischen Anschreiben und E-Mail in der Antwort der KI. */
    static EMAIL_MARKER = "=== E-MAIL ===";
    static TEXT_MAX = 15000;
    static TOTAL_MAX = 45000;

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
        // Per Du ("#gerneperdu" in der Anzeige oder so gewählt): "Hallo Jochen,"
        if (contact?.addressForm === "du" && name.firstname) return `Hallo ${String(name.firstname).trim()},`;
        if (lastname && /^(frau|fr\.?)$/.test(salutation)) return `Sehr geehrte Frau ${title ? `${title} ` : ""}${lastname},`;
        if (lastname && /^(herr|hr\.?|herrn)$/.test(salutation)) return `Sehr geehrter Herr ${title ? `${title} ` : ""}${lastname},`;
        if (lastname && name.firstname) return `Guten Tag ${String(name.firstname).trim()} ${lastname},`;
        return "Sehr geehrte Damen und Herren,";
    }

    /**
     * @param {object} input Angaben.
     * @param {object} input.app Bewerbung (data).
     * @param {object} input.profile Meine Angaben (Regeln der aktiven Vorlage).
     * @param {object[]} input.sources Quellen, die an die KI gehen (CoverLetterSources.active) - ohne persönliche Angaben.
     * @param {string} [input.current] Bisheriger Text (Klartext, ohne Anrede) zum Überarbeiten.
     * @param {string} [input.wish] Zusätzlicher Wunsch des Benutzers.
     * @param {boolean} [input.withEmail] Zusätzlich ein kurzes E-Mail-Anschreiben (für den Versand der Unterlagen).
     * @param {string} [input.currentEmail] Bisherige E-Mail (Klartext, ohne Anrede) zum Überarbeiten.
     * @returns {{system: string, prompt: string, full: string, truncated: boolean}} Auftrag.
     */
    static build({ app, profile, sources = [], current = "", wish = "", withEmail = false, currentEmail = "" }) {
        const rules = String(profile?.rules ?? "").split("\n").map(rule => rule.replace(/^[-*•\d.)\s]+/, "").trim()).filter(Boolean);

        // Anrede (mit Ansprechpartner), Grußformel, Namen und Anschriften setzt die App selbst ein
        const system = [
            "Du schreibst Bewerbungsanschreiben auf Deutsch für die Person, deren Unterlagen unten stehen.",
            "Persönliche Angaben (Namen, Anschriften, Kontaktdaten) sind in den Texten durch [entfernt] ersetzt - erfinde dafür nichts.",
            "Halte dich genau an diese Regeln:",
            ...rules.map(rule => `- ${rule}`),
            ...(CoverLetterPrompt.contact(app)?.addressForm === "du" ? ["- Die Firma bietet das Du an: sprich die Leser mit \"du\"/\"ihr\" an (\"euer Team\", \"bei euch\"), nicht mit \"Sie\"."] : []),
            "",
            "Form der Antwort (nur Klartext, kein Markdown außer **fett** für einzelne Wörter, keine Erklärungen davor oder danach):",
            "Zeile 1: \"Betreff: \" und ein kurzer Betreff mit der Stellenbezeichnung" + (app.job?.referenceNumber ? " und der Kennziffer" : "") + ".",
            "Dann eine Leerzeile und gleich der erste Absatz - OHNE Anrede (die Anrede setzt das Programm ein).",
            "Die Absätze durch Leerzeilen trennen.",
            "Der letzte Absatz bittet immer um ein persönliches Vorstellungsgespräch bzw. drückt die Freude auf ein Kennenlernen aus (z.B. \"Über die Einladung zu einem persönlichen Gespräch freue ich mich sehr.\") - ohne Grußformel danach.",
            "Keine Anrede, keine Grußformel, keinen Namen, keine Anschrift, kein Datum - das ergänzt das Programm.",
            ...(withEmail ? [
                "",
                `Danach zusätzlich eine kurze E-Mail, mit der die Bewerbung als Anhang verschickt wird. Form: eine Zeile "${CoverLetterPrompt.EMAIL_MARKER}",`,
                "dann \"Betreff: \" mit einem kurzen Betreff, eine Leerzeile, dann ohne Anrede 3 bis 5 kurze Sätze:",
                "Interesse an der Stelle in einem Satz, ein bis zwei stärkste Punkte, Hinweis auf Anschreiben und Lebenslauf im Anhang, Bitte um ein Gespräch.",
                "Das Anschreiben nicht wiederholen. Für die E-Mail gelten dieselben Regeln. Keine Anrede, keine Grußformel, keinen Namen, keine Kontaktdaten."
            ] : [])
        ].join("\n");

        let truncated = false;
        const limit = text => {
            const value = String(text ?? "").trim();
            if (value.length <= CoverLetterPrompt.TEXT_MAX) return value;
            truncated = true;
            return `${value.slice(0, CoverLetterPrompt.TEXT_MAX)}\n[... gekürzt]`;
        };
        const text = source => (typeof source.edited === "string" ? source.edited : String(source.generated ?? source.text ?? ""));

        const job = app.job ?? {};
        const company = app.company ?? {};
        const facts = [
            `Stelle: ${job.title || "(nicht angegeben)"}`,
            `Firma: ${company.name || "(nicht angegeben)"}`,
            job.referenceNumber ? `Kennziffer: ${job.referenceNumber}` : ""
        ].filter(Boolean);

        const sections = ["# Angaben zur Stelle", facts.join("\n"), "", "# Angaben der Firma (Firma, Stelle, Anforderungen, Benefits)"];
        const companySources = sources.filter(source => source.kind !== "user" && text(source).trim());
        if (!companySources.length) sections.push("(keine)");
        companySources.forEach(source => sections.push(`## ${source.title || "Text"}`, limit(text(source)), ""));

        sections.push("# Meine Unterlagen und Kenntnisse (Lebenslauf, Zeugnisse ...)");
        const userSources = sources.filter(source => source.kind === "user" && text(source).trim());
        if (!userSources.length) sections.push("(keine)");
        userSources.forEach(source => sections.push(`## ${source.title || "Unterlage"}`, limit(text(source)), ""));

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
