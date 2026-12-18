import { LineParser } from "./LineParser.js";
import { SectionPart } from "./SectionPart.js";
import { CompanyConstants } from "../../constants/CompanyConstants.js";
import { ParserConstants } from "../../constants/ParserConstants.js";

export class SectionParser {

    // Überschriften mit mehr Wörtern als das werden nicht mehr als
    // allOf-Kandidat behandelt.
    static MAX_HEADING_WORDS = 6;
    // Längste Überschrift überhaupt ("Was du für diese spannende Aufgabe bei uns mitbringen solltest")
    static MAX_TITLE_WORDS = 10;

    constructor(sectionHeaders) {
        this.linecount = 0;
        this.currentSectionName = "general";
        this.sections = {
            general: new SectionPart("general")
        };

        this.sectionDefinitions = sectionHeaders.map(section => ({
            name: section.name,
            titles: section.titles.map(title =>
                title.toLowerCase()
            ),
            allOf: (section.allOf || []).map(group =>
                group.map(term => term.toLowerCase())
            ),
            patterns: section.patterns || []
        }));
    }

    addLine(line) {
        this.linecount++;

        let sectionName = this.findSection(line);
        // "Was dich erwartet" nach Aufgaben/Anforderungen = Angebot (ParserConstants.OFFER_OR_TASK_TITLES)
        if (sectionName === "tasks" && (this.sections.tasks?.lines?.length || this.sections.qualifications)
            && ParserConstants.OFFER_OR_TASK_TITLES.some(title => line.trim().toLowerCase().replace(/[:?!.]+$/, "").startsWith(title))) {
            sectionName = "benefits";
        }

        if (sectionName) {
            this.startSection(sectionName, line);
            return;
        }

        this.addContentLine(line);
    }

    startSection(sectionName, line) {
        this.currentSectionName = sectionName;

        if (!this.sections[sectionName]) {
            this.sections[sectionName] =
                new SectionPart(sectionName);
        }

        this.sections[sectionName].addHeadline(
            line,
            this.linecount
        );
    }

    addContentLine(line) {
        const section = this.sections[this.currentSectionName];
        const parser = new LineParser(line);

        section.addTags(parser.getTags());
        section.addLine(line);
    }

    findSection(line) {
        const lowerLine = line.toLowerCase();

        // Label der Firmeninfo ("Unternehmensgröße", "Branche: ...") ist kein Abschnittsanfang,
        // auch wenn es mit einem Titel beginnt ("unternehmen").
        if (CompanyConstants.isInfoLabelLine(line)) return null;

        // Ein Satz ist keine Überschrift: "Anforderungen analysieren, technische Konzepte erarbeiten sowie ..."
        // (beginnt nur zufällig mit einem Titel). Überschriften sind kurz; mit Komma/Punkt höchstens wenige Wörter.
        // Ausnahme: Titel als Beschriftung mit Inhalt dahinter ("Ansprechpartner (#gerneperdu) Jochen Vos, ...",
        // "Ansprechpartner: ...").
        const words = lowerLine.trim().split(/\s+/).length;
        if (words > SectionParser.MAX_TITLE_WORDS || (words > SectionParser.MAX_HEADING_WORDS && /[,;]|\.\s|\.$/.test(lowerLine))) {
            return this.labelSection(lowerLine);
        }

        for (const sectionDefinition of this.sectionDefinitions) {
            if (
                this.matchesTitles(
                    lowerLine,
                    sectionDefinition.titles
                ) ||
                this.matchesAllOf(
                    lowerLine,
                    sectionDefinition.allOf
                ) ||
                this.matchesPatterns(line, sectionDefinition.patterns)
            ) {
                return sectionDefinition.name;
            }
        }

        return null;
    }

    /** Langer Satz, der mit "Titel:" oder "Titel (" beginnt -> Abschnitt des Titels, sonst null. */
    labelSection(lowerLine) {
        const text = lowerLine.trim();
        for (const definition of this.sectionDefinitions) {
            if (definition.titles.some(title => text.startsWith(title) && /^\s*[:(]/.test(text.slice(title.length)))) return definition.name;
        }
        return null;
    }

    // Exakter Treffer oder Überschrift beginnt mit dem Suchbegriff.
    matchesTitles(lowerLine, titles) {
        return titles.some(title =>
            lowerLine.startsWith(title)
        );
    }

    // Kurze Überschrift nach Muster (z. B. "Über OLB"), höchstens MAX_HEADING_WORDS Wörter.
    matchesPatterns(line, patterns = []) {
        if (!patterns?.length) return false;
        const text = line.trim();
        if (text.split(/\s+/).length > SectionParser.MAX_HEADING_WORDS) return false;
        return patterns.some(pattern => pattern.test(text));
    }

    // Alle Begriffe einer Gruppe müssen vorkommen.
    matchesAllOf(lowerLine, groups) {
        if (!groups.length) {
            return false;
        }

        const wordCount = lowerLine.split(/\s+/).length;

        if (wordCount > SectionParser.MAX_HEADING_WORDS) {
            return false;
        }

        return groups.some(group =>
            group.every(term =>
                lowerLine.includes(term)
            )
        );
    }

    addLines(lines) {
        for (const line of lines) {
            this.addLine(line);
        }
    }

    parse(lines) {
        this.addLines(lines);
        return this.sections;
    }

    getSections() {
        return this.sections;
    }
}