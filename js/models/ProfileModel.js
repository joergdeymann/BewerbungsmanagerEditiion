/**
 * Eigene Angaben für das Anschreiben ("Meine Angaben"): Absender, Unterschrift (Bild), Texte aus den eigenen
 * Bewerbungsunterlagen, Vorlagen (KI-Regeln + Briefgestaltung, eine davon aktiv) und der gewählte KI-Weg. Ein einzelner Datensatz im gleichen Speicher
 * wie die Bewerbungen (feste Id), damit er mit dem Konto abgeglichen und mit gesichert wird.
 * Der eigene KI-Schlüssel steht NICHT hier, sondern nur im Browser (CoverLetterSettings).
 */
export class ProfileModel {
    static ID = "my-profile";

    /** Regeln für das Anschreiben, bis der Benutzer eigene einträgt. */
    static DEFAULT_RULES = [
        "Schreibe menschlich, natürlich und einfach - wie ein Mensch, nicht wie eine Werbeagentur.",
        "Verwende durchgehend die Sie-Form.",
        "Keine Wiederholungen: jeder Gedanke nur einmal.",
        "Kurze Sätze, höchstens etwa 15 Wörter.",
        "Primacy-Effekt: Das Stärkste und Wichtigste für diese Stelle steht im ersten Absatz.",
        "Keine Floskeln wie \"hiermit bewerbe ich mich\" oder \"mit großem Interesse\".",
        "Nur Fakten aus meinen Unterlagen verwenden, nichts erfinden.",
        "Höchstens eine Seite: 3 bis 4 kurze Absätze."
    ].join("\n");

    /** Gestaltungen des Briefs (PDF und Briefansicht). */
    static LAYOUTS = [
        ["din", "Klassisch (DIN 5008)", "Name groß, Kontaktzeile, graue Linie"],
        ["modern", "Modern", "Name und Betreff in Farbe, kräftige Farblinie"],
        ["compact", "Kompakt", "Name und Kontakt in einer Zeile, engere Zeilen - für lange Texte"]
    ];

    /** Farben für "Modern" (Name, Linie, Betreff). */
    static ACCENTS = [
        ["blue", "Blau", "#1d4ed8"],
        ["green", "Grün", "#15803d"],
        ["red", "Rot", "#b91c1c"],
        ["purple", "Lila", "#6d28d9"],
        ["gray", "Grau", "#374151"]
    ];

    static FONT_SIZES = [10, 11, 12];

    /**
     * @param {object} [values] Abweichende Werte.
     * @returns {{id: string, name: string, rules: string, layout: string, fontSize: number, closing: string, accent: string}} Vorlage.
     */
    static template(values = {}) {
        return {
            id: values.id || ProfileModel.newId(),
            name: String(values.name ?? "Vorlage"),
            rules: typeof values.rules === "string" ? values.rules : ProfileModel.DEFAULT_RULES,
            layout: ProfileModel.LAYOUTS.some(([id]) => id === values.layout) ? values.layout : "din",
            fontSize: ProfileModel.FONT_SIZES.includes(Number(values.fontSize)) ? Number(values.fontSize) : 11,
            closing: String(values.closing ?? "Mit freundlichen Grüßen") || "Mit freundlichen Grüßen",
            accent: ProfileModel.ACCENTS.some(([id]) => id === values.accent) ? values.accent : "blue"
        };
    }

    static defaultTemplates() {
        return [
            ProfileModel.template({ id: "tpl-classic", name: "Klassisch", layout: "din" }),
            ProfileModel.template({ id: "tpl-modern", name: "Modern", layout: "modern", accent: "blue" })
        ];
    }

    static newId() {
        return globalThis.crypto?.randomUUID?.() ?? `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    }

    constructor() {
        this.id = ProfileModel.ID;
        this.updatedAt = "";
        this.firstname = "";
        this.lastname = "";
        this.street = "";
        this.zip = "";
        this.city = "";
        this.phone = "";
        this.email = "";
        // Unterschrift als JPEG (data:image/jpeg;base64,...), weißer Hintergrund
        this.signatureImage = "";
        // Vorlagen: KI-Regeln und Briefgestaltung; die aktive gilt für neue Anschreiben
        this.templates = ProfileModel.defaultTemplates();
        this.activeTemplateId = this.templates[0].id;
        // Texte aus den eigenen Unterlagen (Lebenslauf, Zeugnisse ...): { id, title, text, source }
        this.documentTexts = [];
        // "chat" (kostenlos über einen KI-Chat), "own" (eigener Mistral-Schlüssel), "openrouter" (eigener Schlüssel,
        // kostenlose Modelle), "service" (KI des Bewerbungsmanagers, bezahlt aus dem KI-Guthaben)
        this.aiMode = "chat";
        // Welche Bereiche die KI lesen darf (Einstellungen → KI & Anschreiben); standardmäßig alle
        this.aiSources = { company: true, job: true, requirements: true, benefits: true, documents: true, skills: true };
        // "Fehlende Felder mit KI ergänzen": Anzeige ohne Bezug zum Konto zur Verbesserung der Erkennung speichern
        this.aiShareSamples = true;
    }

    /** Aktive Vorlage (immer vorhanden). */
    get activeTemplate() {
        if (!this.templates.length) this.templates = ProfileModel.defaultTemplates();
        return this.templates.find(template => template.id === this.activeTemplateId) ?? this.templates[0];
    }

    /** Regeln der aktiven Vorlage. */
    get rules() {
        return this.activeTemplate.rules;
    }

    get name() {
        return `${this.firstname} ${this.lastname}`.trim();
    }

    get cityLine() {
        return `${this.zip} ${this.city}`.trim();
    }

    /** @returns {string[]} Fehlende Pflichtangaben für den Briefkopf. */
    missing() {
        const missing = [];
        if (!this.name) missing.push("Name");
        if (!this.street) missing.push("Straße");
        if (!this.cityLine) missing.push("PLZ und Ort");
        return missing;
    }

    /** @returns {string[]} Alle noch leeren Absenderangaben (Pflicht, Telefon, E-Mail, Unterschrift). */
    incomplete() {
        const list = this.missing();
        if (!String(this.phone ?? "").trim()) list.push("Telefon");
        if (!String(this.email ?? "").trim()) list.push("E-Mail");
        if (!this.signatureImage) list.push("Unterschrift");
        return list;
    }

    get data() {
        return {
            id: this.id,
            updatedAt: this.updatedAt,
            firstname: this.firstname,
            lastname: this.lastname,
            street: this.street,
            zip: this.zip,
            city: this.city,
            phone: this.phone,
            email: this.email,
            signatureImage: this.signatureImage,
            templates: this.templates.map(template => ({ ...template })),
            activeTemplateId: this.activeTemplateId,
            documentTexts: this.documentTexts.map(entry => ({ ...entry })),
            aiMode: this.aiMode,
            aiSources: { ...this.aiSources },
            aiShareSamples: this.aiShareSamples
        };
    }

    set data(raw) {
        if (!raw) return;
        for (const key of ["updatedAt", "firstname", "lastname", "street", "zip", "city", "phone", "email", "signatureImage", "aiMode"]) {
            if (typeof raw[key] === "string") this[key] = raw[key];
        }
        if (Array.isArray(raw.templates) && raw.templates.length) {
            this.templates = raw.templates.filter(Boolean).map(template => ProfileModel.template(template));
        } else if (typeof raw.rules === "string") {
            // Ältere Angaben (eine Regelliste, Stand 1.00.0055): als erste Vorlage übernehmen
            this.templates = ProfileModel.defaultTemplates();
            this.templates[0].rules = raw.rules;
        }
        if (typeof raw.aiShareSamples === "boolean") this.aiShareSamples = raw.aiShareSamples;
        if (raw.aiSources && typeof raw.aiSources === "object") {
            Object.keys(this.aiSources).forEach(key => {
                if (typeof raw.aiSources[key] === "boolean") this.aiSources[key] = raw.aiSources[key];
            });
        }
        if (typeof raw.activeTemplateId === "string") this.activeTemplateId = raw.activeTemplateId;
        if (!this.templates.some(template => template.id === this.activeTemplateId)) this.activeTemplateId = this.templates[0].id;
        if (Array.isArray(raw.documentTexts)) {
            this.documentTexts = raw.documentTexts
                .filter(entry => entry && typeof entry.text === "string")
                .map(entry => ({
                    id: entry.id || crypto.randomUUID(),
                    title: String(entry.title ?? ""),
                    text: entry.text,
                    source: String(entry.source ?? "")
                }));
        }
    }
}
