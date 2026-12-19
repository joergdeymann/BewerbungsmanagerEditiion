import { IndustryConstants } from "../../constants/IndustryConstants.js";
import { ParserConstants } from "../../constants/ParserConstants.js"
import { SectionParser } from "./SectionParser.js"
import { SectionPart } from "./SectionPart.js"
import { RequirementSplitter } from "./RequirementSplitter.js"
import { TextCleaner } from "./TextCleaner.js"
import { CompanyExtractor } from "../extractors/CompanyExtractor.js"
import { CompanyNameExtractor } from "../extractors/CompanyNameExtractor.js"
import { ContactExtractor } from "../extractors/ContactExtractor.js"
import { JobExtractor } from "../extractors/JobExtractor.js"
import { QualificationExtractor } from "../extractors/QualificationExtractor.js"
import { BenefitExtractor } from "../extractors/BenefitExtractor.js"
import { WorkLocationResolver } from "../extractors/WorkLocationResolver.js"
import { BenefitConstants } from "../../constants/BenefitConstants.js"
import { ProfessionConstants } from "../../constants/ProfessionConstants.js"
import { LineParser } from "./LineParser.js"
import { CompanyScorer } from "../scoring/CompanyScorer.js"
import { SectionSorter } from "./SectionSorter.js"
import { CompanyConstants } from "../../constants/CompanyConstants.js"

export class ParseText {
    constructor(text, evidence = {}) {
        this.lines = [];
        this.text = '';
        this.evidence = evidence ?? {};

        this.add(text);
    }

    add(text) {
        if (!text) return;
        this.lines.push(...new TextCleaner(text).lines);
        this.text += text;
    }

    parse() {
        const sectionParser = new SectionParser(ParserConstants.SECTION_HEADLINES);
        const sections = sectionParser.parse(ParseText.markCompanyBox(this.lines));
        // Firmenabschnitte mit eigener Überschrift? (vor dem Umsortieren - danach kann es einen ohne Überschrift geben)
        const headedCompany = ["companyInformation", "contact", "team"].some(name => sections[name]?.lines?.length);
        const generalBefore = [...(sections["general"]?.lines ?? [])];
        // Fließtext in die richtige Gruppe: Jobvorstellung, Firma, Sonstiges (Vergütung) - SectionSorter
        SectionSorter.sort(sections, 0);
        ParseText.dropCallToAction(sections);

        const qualificationLines = this.moveBenefits(sections, this.moveRequirements(sections));

        const companyContent = sections["companyInformation"]?.lines??[];
        const contactContent = sections["contact"]?.lines??[];
        const teamContent = sections["team"]?.lines??[];
        let addressContent = [...contactContent, ...companyContent,...teamContent];
        // Ohne eigene Firmenabschnitte (z. B. nur die LinkedIn-Info-Seite) zaehlt der Gesamttext.
        if (!headedCompany) addressContent = generalBefore.length ? generalBefore : addressContent;

        const company = new CompanyExtractor(addressContent, companyContent).extractCompany();
        // Branche aus eindeutigen Fachbegriffen der Firmentexte (nicht aus Aufgaben oder Anforderungen)
        if (!company.industry) company.industry = IndustryConstants.label(IndustryConstants.matchStrong([...generalBefore, ...companyContent, ...addressContent]));
        this.fillCompanyFromHeader(company, sections["general"]?.lines ?? []);
        this.scoreCompany(company);

        const job = new JobExtractor(sections, contactContent, this.lines).extractJob();
        job.workLocation = new WorkLocationResolver(this.lines).resolve(job.workLocation, company.branches?.locations);
        const contacts = this.dropJobTitleRoles(new ContactExtractor(this.lines).extractContacts(), job.title);

        const qualifications = new QualificationExtractor(qualificationLines).extractQualifications();
        // Berufsfeld aus Stellenbezeichnung und erkannten Kenntnissen (ProfessionConstants)
        const skillTags = [
            ...["required", "preferred", "personal"].flatMap(key => qualifications?.[key]?.tags ?? []),
            ...(job.tasks ?? []).flatMap(task => new LineParser(String(task?.text ?? task ?? "")).getTags())
        ];
        job.field = ProfessionConstants.detect(job.title, skillTags);

        return {
            sections: sections,
            company,
            contacts,
            job,
            qualifications,
            benefits: this.benefitsWithOther(sections),
        };
    }

    static COMPANY_BOX_HEADING = "Über das Unternehmen";
    static COMPANY_BOX_WINDOW = 30;
    static COMPANY_BOX_MIN_LABELS = 3;
    static COMPANY_BOX_LEAD_LINES = 4;
    static COMPANY_PROSE_MIN_WORDS = 12;
    static COMPANY_PROSE_MAX_LINES = 8;

    /**
     * Firmenkasten am Ende einer Anzeige (LinkedIn: Name, Leitsatz, Größe, "Folgen", dann zweizeilig "Website",
     * "Telefon", "Branche", "Größe", "Hauptsitz", "Gegründet", "Spezialgebiete" ...) hat keine Überschrift und
     * landete sonst im Abschnitt davor (z.B. Benefits). Vor den Kasten kommt eine Überschrift der Firmeninfo.
     * Erkannt an mindestens COMPANY_BOX_MIN_LABELS verschiedenen Labelzeilen (CompanyConstants.COMPANY_INFO_LABELS).
     * @param {string[]} lines Bereinigte Zeilen.
     * @returns {string[]} Zeilen mit eingefügter Überschrift (oder unverändert).
     */
    static markCompanyBox(lines) {
        const labelKey = line => {
            const lower = String(line ?? "").trim().toLowerCase();
            return Object.entries(CompanyConstants.COMPANY_INFO_LABELS).find(([, labels]) => labels.includes(lower))?.[0] ?? null;
        };
        for (let index = 0; index < lines.length; index++) {
            if (!labelKey(lines[index])) continue;
            const keys = new Set(lines.slice(index, index + ParseText.COMPANY_BOX_WINDOW).map(labelKey).filter(Boolean));
            if (keys.size < ParseText.COMPANY_BOX_MIN_LABELS) continue;
            let start = index;
            const follow = lines.slice(Math.max(0, index - 6), index).map(line => line.trim().toLowerCase()).lastIndexOf("folgen");
            if (follow >= 0) start = Math.max(0, index - 6) + follow;
            // Name, Leitsatz und Größe direkt davor gehören dazu
            const isLead = line => {
                const text = String(line ?? "").trim();
                return CompanyConstants.SIZE_LINE_REGEX.test(text)
                    || (CompanyConstants.COMPANY_TYPE_PATTERN.test(text) && text.split(/\s+/).length <= 6)
                    || (/\.$/.test(text) && text.split(/\s+/).length <= 12 && !/\d/.test(text));
            };
            for (let lead = 0; lead < ParseText.COMPANY_BOX_LEAD_LINES && start > 0 && isLead(lines[start - 1]); lead++) start--;
            // Davor oft der Firmentext mit Impressum-/Datenschutz-Link und Trennzeile ("--"): gehört auch dazu.
            // Fließtext nur, wenn ein solcher Anker da ist (sonst könnten Benefits mitwandern).
            let anchored = false;
            while (start > 0 && (ParserConstants.LEGAL_LINK_REGEX.test(lines[start - 1].trim()) || ParserConstants.SEPARATOR_LINE_REGEX.test(lines[start - 1].trim()))) {
                start--;
                anchored = true;
            }
            const isProse = line => {
                const text = String(line ?? "").trim();
                return text.split(/\s+/).length >= ParseText.COMPANY_PROSE_MIN_WORDS && /[.!]$/.test(text)
                    && !new SectionParser(ParserConstants.SECTION_HEADLINES).findSection(text);
            };
            for (let prose = 0; anchored && prose < ParseText.COMPANY_PROSE_MAX_LINES && start > 0 && isProse(lines[start - 1]); prose++) start--;
            const before = new SectionParser(ParserConstants.SECTION_HEADLINES).findSection(lines[start - 1] ?? "");
            if (before === "companyInformation") return lines;
            return [...lines.slice(0, start), ParseText.COMPANY_BOX_HEADING, ...lines.slice(start)];
        }
        return lines;
    }

    /**
     * Aufforderung zur Bewerbung ("Neugierig?", "Bewirb dich ...", "Noch mehr Infos findest du -> hier") aus den
     * Inhaltsabschnitten entfernen (ParserConstants.CALL_TO_ACTION_REGEX). Ansprechpartner bleiben unberührt.
     * @param {object} sections Abschnitte (werden angepasst).
     */
    static dropCallToAction(sections) {
        const junk = line => {
            const text = String(line).trim();
            return ParserConstants.CALL_TO_ACTION_REGEX.test(text) || ParserConstants.LEGAL_LINK_REGEX.test(text) || ParserConstants.SEPARATOR_LINE_REGEX.test(text);
        };
        for (const name of ["benefits", "tasks", "qualifications", "other", "intro", "personal", "companyInformation"]) {
            if (!sections[name]?.lines) continue;
            sections[name].lines = sections[name].lines.filter(line => !junk(line));
        }
    }

    /**
     * Die Position eines Ansprechpartners ist nie die Stellenbezeichnung der Anzeige (steht der Name allein in
     * einer Zeile direkt vor dem Kopfbereich der nächsten Seite, wäre sonst der Jobtitel seine "Position").
     * @param {object[]} contacts Gefundene Ansprechpartner.
     * @param {string} title Erkannte Stellenbezeichnung.
     * @returns {object[]} Ansprechpartner ohne Stellenbezeichnung als Position.
     */
    dropJobTitleRoles(contacts, title) {
        const same = value => (value ?? "").trim().toLowerCase() === (title ?? "").trim().toLowerCase();
        return contacts.map(contact => (title && same(contact.role) ? { ...contact, role: "" } : contact));
    }

    /**
     * Verschiebt Anforderungen, die im Aufgabenabschnitt stehen, in die Qualifikationen
     * (siehe RequirementSplitter, ParserConstants.REQUIREMENT_MARKERS).
     * @param {object} sections Geparste Abschnitte (werden angepasst).
     * @returns {string[]} Zeilen fuer die Qualifikationen.
     */
    moveRequirements(sections) {
        const own = sections["qualifications"]?.lines ?? [];
        if (!sections["tasks"]) return own;

        const { tasks, requirements } = new RequirementSplitter().split(sections["tasks"].lines);
        if (!requirements.length) return own;

        sections["tasks"].lines = tasks;
        sections["qualifications"] ??= new SectionPart("qualifications");
        sections["qualifications"].lines = [...requirements, ...own];
        return sections["qualifications"].lines;
    }

    /**
     * Zeilen in Anforderungen oder Aufgaben, die Benefits sind (beginnen mit "Benefits", "Wir bieten" ... oder
     * nennen mindestens zwei bekannte Benefits), wandern zu den Benefits.
     * @param {object} sections Abschnitte (werden angepasst).
     * @param {string[]} qualificationLines Zeilen der Anforderungen.
     * @returns {string[]} Anforderungen ohne diese Zeilen.
     */
    moveBenefits(sections, qualificationLines) {
        const extractor = new BenefitExtractor([]);
        const tags = BenefitConstants.BENEFIT_TAGS.flatMap(rubric => rubric.tags);
        const isBenefit = line => {
            const text = line.trim();
            if (ParserConstants.BENEFIT_LINE_REGEX.test(text)) return true;
            const lower = text.toLowerCase();
            return tags.filter(tag => extractor.containsKeyword(lower, tag.toLowerCase())).length >= ParserConstants.BENEFIT_LINE_MIN_TAGS;
        };
        const moved = [];
        const keep = lines => lines.filter(line => {
            if (!isBenefit(line)) return true;
            moved.push(line);
            return false;
        });
        const qualifications = keep(qualificationLines);
        if (sections["qualifications"]) sections["qualifications"].lines = qualifications;
        if (sections["tasks"]) sections["tasks"].lines = keep(sections["tasks"].lines);
        // "Warum wir?" (Selbstbeschreibung): eine Zeile mit mehreren Benefits ("Weitere Benefits: ... JobRad, 30 Tage
        // Urlaub") gehört zu den Benefits, der übrige Text bleibt Firmenbeschreibung
        if (sections["companyInformation"]) sections["companyInformation"].lines = keep(sections["companyInformation"].lines);
        if (moved.length) {
            sections["benefits"] ??= new SectionPart("benefits");
            sections["benefits"].lines = [...sections["benefits"].lines, ...moved];
        }
        return qualifications;
    }

    /**
     * Benefits aus dem Benefit-Abschnitt; Stichwörter (z. B. "13 Gehälter" -> "13. Gehalt", Bonus) auch aus
     * Sonstiges (Vergütung) - der Text dort bleibt bei Sonstiges.
     */
    benefitsWithOther(sections) {
        const benefits = new BenefitExtractor(sections["benefits"]?.lines ?? []).extractBenefits();
        const fromOther = new BenefitExtractor(sections["other"]?.lines ?? []).extractBenefits().tags;
        return { ...benefits, tags: [...new Set([...benefits.tags, ...fromOther])] };
    }

    /**
     * Punktesystem über alle Seiten und die Stellendaten (CompanyScorer): bester Firmenname und beste Adresse.
     * Ohne Hinweise auf etwas Besseres bleibt die bisherige Erkennung.
     * @param {object} company Ergebnis des CompanyExtractor (wird angepasst).
     */
    scoreCompany(company) {
        const pages = this.evidence.pages?.length ? this.evidence.pages : CompanyScorer.pagesFromText(this.text);
        const scorer = new CompanyScorer(pages, this.evidence.facts ?? []);
        const name = scorer.bestName(company.name);
        if (name && name !== company.name) {
            company.name = name;
            company.legalForm = CompanyConstants.matchLegalForm(name) || company.legalForm;
        }
        // Satzteile sind kein Firmenname ("deine", "unser", "des")
        if (/^(?:deine?[nmrs]?|unsere?[nmrs]?|ihre?[nmrs]?|eure?[nmrs]?|meine?[nmrs]?|die|der|das|des|dem|den|ein|eine[nmrs]?|wir|uns|sie|du|dich|dir)$/i.test(String(company.name ?? "").trim())) company.name = "";
        const address = scorer.bestAddress({ street: company.street, location: company.location });
        if (address) {
            company.street = address.street;
            company.location = address.location;
        }
    }

    /**
     * Findet die Analyse keinen Firmennamen mit Rechtsform, wird er in den Kopfzeilen vor der ersten
     * Ueberschrift gesucht (Jobboersen nennen dort die Firma). Nur ueber die Rechtsform
     * (GmbH, AG, ...), damit keine Zufallstreffer entstehen.
     */
    fillCompanyFromHeader(company, generalLines) {
        // Ein sicherer Treffer (Name mit Rechtsform) bleibt; sonst gilt die Kopfzeile mehr als eine Häufigkeitsschätzung.
        if (company.name && company.legalForm) return;

        const header = generalLines.slice(0, ParserConstants.HEADER_LINES);
        const name = new CompanyNameExtractor(header).extractBySuffix();
        if (!name) return;

        company.name = name;
        company.legalForm = company.legalForm || new CompanyExtractor(header).extractLegalForm(name);
    }
}
