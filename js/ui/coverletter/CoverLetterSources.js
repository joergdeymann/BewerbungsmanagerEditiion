import { PersonalDataFilter } from "./PersonalDataFilter.js";

/**
 * Quellen für den Auftrag an die KI ("generierte Texte"): vor der KI-Anfrage aus den eingelesenen Daten
 * (Firma, Stelle, Anforderungen, Benefits) und aus den hochgeladenen PDFs des Benutzers erzeugt - jeweils ohne
 * persönliche Angaben (PersonalDataFilter). Der Benutzer kann jede Quelle abwählen und ihren Text ändern.
 *
 * Quelle (im Entwurf draft.sources): { id, kind: "company"|"user", type, title, generated, edited (null = unverändert),
 *   on, fileId?, manual?, error? } - der Text für die KI ist edited ?? generated.
 * Typen: company, job, requirements, benefits (aus den Daten), upload (PDF dieser Bewerbung), manual (selbst eingefügt).
 * Welche Typen überhaupt erlaubt sind, steht in "Meine Angaben" (ProfileModel.aiSources).
 */
export class CoverLetterSources {
    /** Bereiche, die der Benutzer in den Einstellungen für die KI freigeben kann. */
    static AREAS = [
        ["company", "Firma", "Branche, Größe, Beschreibung, Schwerpunkte"],
        ["job", "Stelle", "Bezeichnung, Aufgaben, Arbeitszeit"],
        ["requirements", "Anforderungen", "Muss, wünschenswert, persönlich"],
        ["benefits", "Benefits", "Was die Firma bietet"],
        ["documents", "Meine Unterlagen", "Hochgeladene PDFs der Bewerbung (Lebenslauf, Zeugnisse ...)"],
        ["skills", "Meine Kenntnisse", "Unter Kenntnisse bewertete Kenntnisse (Experte, erweitert, Grundkenntnisse)"]
    ];

    static SKILL_LEVELS = [["EXPERT", "Experte"], ["ADVANCED", "Erweiterte Kenntnisse"], ["BASIC", "Grundkenntnisse"]];

    /** Bereich (Freigabe) einer Quelle. */
    static area(source) {
        if (source.type === "skills") return "skills";
        if (source.kind === "user") return "documents";
        return source.type === "manual" ? null : source.type;
    }

    /** Text für die KI. */
    static text(source) {
        return typeof source.edited === "string" ? source.edited : String(source.generated ?? "");
    }

    static list(items) {
        const values = [...new Set((items ?? []).map(item => String(item ?? "").trim()).filter(Boolean))];
        return values.map(item => `- ${item}`).join("\n");
    }

    static lines(pairs) {
        return pairs.filter(([, value]) => String(value ?? "").trim()).map(([label, value]) => `${label}: ${String(value).trim()}`).join("\n");
    }

    /** Arbeitszeitmodell als lesbarer Text (WorkModel-Daten). */
    static work(workModel) {
        const data = workModel?.data ?? workModel ?? {};
        const join = value => (Array.isArray(value) ? value.filter(Boolean).join(", ") : String(value ?? ""));
        return CoverLetterSources.lines([["Art", join(data.type)], ["Arbeitszeit", join(data.workTime)], ["Hinweise", join(data.notes)]]);
    }

    /**
     * Quellen aus den Daten der Bewerbung (ohne persönliche Angaben).
     * @param {object} app Bewerbung (AppModel oder data).
     * @returns {{id: string, kind: "company", type: string, title: string, generated: string}[]} Quellen (leere entfallen).
     */
    static fromData(app) {
        const company = app.company ?? {};
        const job = app.job ?? {};
        const q = app.qualifications ?? {};
        const benefits = app.benefits ?? {};
        const area = (label, value) => {
            const text = CoverLetterSources.list([...(value?.content ?? []), ...(value?.tags ?? [])]);
            return text ? `${label}:\n${text}` : "";
        };
        const raw = [
            ["company", "Firma", [
                CoverLetterSources.lines([["Name", company.name], ["Rechtsform", company.legalForm], ["Branche", company.industry], ["Größe", company.size], ["Gegründet", company.founded]]),
                company.description,
                (company.specialties ?? []).length ? `Schwerpunkte:\n${CoverLetterSources.list(company.specialties)}` : ""
            ]],
            ["job", "Stelle", [
                CoverLetterSources.lines([["Bezeichnung", job.title], ["Kennziffer", job.referenceNumber]]),
                CoverLetterSources.work(job.workModel),
                (job.tasks ?? []).length ? `Aufgaben:\n${CoverLetterSources.list(job.tasks)}` : "",
                (job.tags ?? []).length ? `Stichworte: ${[...new Set(job.tags)].join(", ")}` : ""
            ]],
            ["requirements", "Anforderungen", [area("Muss", q.required), area("Wünschenswert", q.preferred), area("Persönlich", q.personal)]],
            ["benefits", "Benefits", [CoverLetterSources.list([...(benefits.content ?? []), ...(benefits.tags ?? [])])]]
        ];
        return raw
            .map(([type, title, parts]) => ({
                id: `data-${type}`,
                kind: "company",
                type,
                title,
                generated: PersonalDataFilter.company(parts.filter(part => String(part ?? "").trim()).join("\n\n"), app)
            }))
            .filter(source => source.generated.trim());
    }

    /**
     * Meine Kenntnisse (Einstellungen → Kenntnisse) als Text: nach Stufe, die zur Stelle passenden zuerst genannt.
     * Unbewertete und "Keine Kenntnisse" entfallen. Enthält keine persönlichen Angaben.
     * @param {{name: string, level: string|null, aliases?: string[]}[]} skills Kenntnisse.
     * @param {object} [app] Bewerbung (Stichworte der Anforderungen und der Stelle).
     * @returns {object|null} Quelle oder null.
     */
    static fromSkills(skills, app = {}) {
        const rated = (skills ?? []).map(skill => skill?.data ?? skill).filter(skill => skill?.name && CoverLetterSources.SKILL_LEVELS.some(([level]) => level === skill.level));
        if (!rated.length) return null;
        const q = app.qualifications ?? {};
        const wanted = [...(q.required?.tags ?? []), ...(q.preferred?.tags ?? []), ...(q.personal?.tags ?? []), ...(app.job?.tags ?? [])]
            .map(tag => String(tag).trim().toLowerCase()).filter(Boolean);
        const names = skill => [skill.name, ...(skill.aliases ?? [])].map(name => String(name).trim().toLowerCase());
        const matching = rated.filter(skill => names(skill).some(name => wanted.includes(name)));
        const parts = [];
        if (matching.length) parts.push(`Passend zu den Anforderungen: ${matching.map(skill => skill.name).join(", ")}`);
        CoverLetterSources.SKILL_LEVELS.forEach(([level, label]) => {
            const list = rated.filter(skill => skill.level === level).map(skill => skill.name);
            if (list.length) parts.push(`${label}: ${list.join(", ")}`);
        });
        return { id: "data-skills", kind: "user", type: "skills", title: "Meine Kenntnisse", generated: parts.join("\n") };
    }

    /**
     * Quellen auf den Stand der Daten bringen: Texte aus den Daten neu erzeugen (Änderungen und Häkchen bleiben),
     * hochgeladene PDFs ohne Quelle melden, Quellen gelöschter Dateien entfernen.
     * @param {object[]} sources Bisherige Quellen.
     * @param {object} app Bewerbung.
     * @param {{id: string, name: string}[]} uploads PDFs der Bewerbung.
     * @param {object[]} [skills] Meine Kenntnisse (fromSkills).
     * @returns {{sources: object[], missing: {id: string, name: string, link?: string}[]}} Neue Liste und noch zu lesende PDFs.
     */
    static refresh(sources, app, uploads, skills = []) {
        const previous = new Map((sources ?? []).map(source => [source.id, source]));
        const keep = source => {
            const old = previous.get(source.id);
            return { ...source, on: old ? old.on !== false : true, edited: old?.edited ?? null };
        };
        const data = CoverLetterSources.fromData(app).map(keep);
        const skillSource = CoverLetterSources.fromSkills(skills, app);
        const uploadIds = new Set(uploads.map(file => file.id));
        // Datei-ID kann sich bei älteren Daten ändern: dann über den Link zuordnen (Änderungen am Text bleiben)
        const byLink = new Map(uploads.filter(file => file.link).map(file => [file.link, file]));
        const byId = new Map(uploads.map(file => [file.id, file]));
        (sources ?? []).forEach(source => {
            if (source.type !== "upload") return;
            if (uploadIds.has(source.fileId)) {
                if (!source.link && byId.get(source.fileId)?.link) source.link = byId.get(source.fileId).link;
                return;
            }
            const file = source.link ? byLink.get(source.link) : null;
            if (file) {
                source.fileId = file.id;
                source.id = `upload-${file.id}`;
            }
        });
        const kept = (sources ?? []).filter(source => source.type === "manual" || (source.type === "upload" && uploadIds.has(source.fileId)));
        CoverLetterSources.updateTitles(kept, uploads);
        const known = new Set(kept.filter(source => source.type === "upload").map(source => source.fileId));
        const missing = uploads.filter(file => !known.has(file.id));
        const companyManual = kept.filter(source => source.kind === "company");
        const user = kept.filter(source => source.kind === "user");
        return { sources: [...data, ...companyManual, ...(skillSource ? [keep(skillSource)] : []), ...user], missing };
    }

    /**
     * Bezeichnung der Unterlagen folgt dem Namen der Datei (Dokumente → Lebenslauf), solange sie im Dialog nicht
     * selbst geändert wurde (fileTitle = zuletzt übernommener Dateiname).
     * @returns {boolean} true, wenn sich etwas geändert hat.
     */
    static updateTitles(sources, uploads) {
        const byId = new Map((uploads ?? []).map(file => [file.id, file]));
        let changed = false;
        (sources ?? []).forEach(source => {
            if (source.type !== "upload") return;
            const name = CoverLetterSources.fileTitle(byId.get(source.fileId)?.name);
            if (!name || name === source.fileTitle) return;
            const auto = typeof source.fileTitle !== "string" || source.title === source.fileTitle;
            if (auto) source.title = name;
            source.fileTitle = name;
            changed = true;
        });
        return changed;
    }

    /** Name einer Datei als Bezeichnung (ohne .pdf). */
    static fileTitle(name) {
        return String(name ?? "").replace(/\.pdf$/i, "").trim();
    }

    /** Quelle aus einer gelesenen PDF der Bewerbung. */
    static fromUpload(file, text, profile) {
        return {
            id: `upload-${file.id}`,
            kind: "user",
            type: "upload",
            fileId: file.id,
            link: file.link ?? "",
            title: CoverLetterSources.fileTitle(file.name) || "Unterlage",
            fileTitle: CoverLetterSources.fileTitle(file.name) || "Unterlage",
            generated: PersonalDataFilter.user(text, profile),
            edited: null,
            on: true,
            error: String(text ?? "").trim() ? "" : "Kein lesbarer Text (vermutlich eingescannt) - bitte Text selbst einfügen."
        };
    }

    /** Selbst eingefügter Text (Firma oder eigene Unterlage) - wird beim Einfügen ebenfalls gefiltert. */
    static manual(kind, title, text, filter) {
        const value = String(text ?? "");
        return {
            id: `manual-${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`,
            kind,
            type: "manual",
            title,
            generated: filter ? filter(value) : value,
            edited: null,
            on: true
        };
    }

    /**
     * Quellen, die an die KI gehen: angehakt, Bereich freigegeben, nicht leer.
     * @param {object[]} sources Quellen.
     * @param {object} allowed Freigaben (ProfileModel.aiSources).
     */
    static active(sources, allowed = {}) {
        return (sources ?? []).filter(source => {
            const area = CoverLetterSources.area(source);
            if (area && allowed[area] === false) return false;
            if (!area && source.kind === "user" && allowed.documents === false) return false;
            return source.on !== false && CoverLetterSources.text(source).trim();
        });
    }
}
