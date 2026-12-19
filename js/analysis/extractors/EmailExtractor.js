import { CompanyConstants } from "../../constants/CompanyConstants.js";
import { RegionPreference } from "../RegionPreference.js";
export class EmailExtractor {
    constructor(lines) {
        this.lines = lines;
    }

    extractEmails() {
        // frisches Regex-Objekt mit 'g'-Flag pro Aufruf,
        // um Statefulness durch lastIndex zu vermeiden (siehe COMPANY_TYPE_REGEX-Problem)
        const regex = new RegExp(CompanyConstants.EMAIL_PATTERN.source, 'gi');

        const found = this.lines.flatMap(line =>
            [...line.matchAll(regex)].map(m => m[0])
        );

        return [...new Set(found)];
    }

    /** Mehrere Adressen (sales@firma.at, sales@firma.de): die des bevorzugten Landes (RegionPreference). */
    extractFirstEmail() {
        return RegionPreference.email(this.extractEmails());
    }
}