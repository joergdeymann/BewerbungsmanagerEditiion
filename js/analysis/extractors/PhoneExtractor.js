import { CompanyConstants } from "../../constants/CompanyConstants.js";
import { RegionPreference } from "../RegionPreference.js";
export class PhoneExtractor {
    constructor(lines) {
        this.lines = lines;
    }

    extractPhoneNumbers() {
        const regex = new RegExp(CompanyConstants.PHONE_PATTERN.source, 'g');

        const found = this.lines.flatMap(line =>
            [...line.matchAll(regex)].map(m => m[0].trim())
        );

        return [...new Set(found)];
    }

    /** Mehrere Nummern (z.B. Vertrieb Österreich und Deutschland): die des bevorzugten Landes (RegionPreference). */
    extractFirstPhoneNumber() {
        return RegionPreference.phone(this.extractPhoneNumbers());
    }
}