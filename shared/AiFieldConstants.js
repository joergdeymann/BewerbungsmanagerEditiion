// shared/AiFieldConstants.js
/**
 * Felder, die die KI beim Import ergänzen darf ("Fehlende Felder mit KI ergänzen"). Gemeinsam für App (welche Felder
 * fehlen, wo die Antwort hingehört) und Server (Antwortform für die KI, Prüfung der Antwort).
 * kind: text (max Zeichen), email, url, phone, zip, longtext.
 */
export class AiFieldConstants {
    static FIELDS = [
        { key: "companyName", label: "Firmenname", kind: "text", max: 120, hint: "Name des Arbeitgebers mit Rechtsform, wie er in der Anzeige steht" },
        { key: "companyIndustry", label: "Branche", kind: "text", max: 80, hint: "Branche der Firma" },
        { key: "companyWebsite", label: "Webseite der Firma", kind: "url", max: 200, hint: "Hauptadresse der Firmen-Webseite (https://...)" },
        { key: "careerUrl", label: "Karriereportal", kind: "url", max: 300, hint: "Adresse der Karriereseite oder des Bewerbungsportals der Firma" },
        { key: "companyEmail", label: "E-Mail der Firma", kind: "email", max: 120, hint: "allgemeine oder Bewerbungs-E-Mail der Firma (nicht die eines Bewerbers)" },
        { key: "companyPhone", label: "Telefon der Firma", kind: "phone", max: 40, hint: "allgemeine Telefonnummer der Firma" },
        { key: "companyStreet", label: "Straße (Firma)", kind: "text", max: 80, hint: "Straße der Firmenanschrift ohne Hausnummer" },
        { key: "companyHouseNumber", label: "Hausnummer (Firma)", kind: "text", max: 12, hint: "Hausnummer der Firmenanschrift" },
        { key: "companyZip", label: "PLZ (Firma)", kind: "zip", max: 5, hint: "Postleitzahl der Firmenanschrift" },
        { key: "companyCity", label: "Ort (Firma)", kind: "text", max: 80, hint: "Ort der Firmenanschrift" },
        { key: "companyDescription", label: "Firmenbeschreibung", kind: "longtext", max: 1500, hint: "kurze Beschreibung der Firma in 2-5 Sätzen, nur aus dem Text" },
        { key: "jobTitle", label: "Stellenbezeichnung", kind: "text", max: 150, hint: "Titel der ausgeschriebenen Stelle" },
        { key: "workCity", label: "Arbeitsort", kind: "text", max: 80, hint: "Ort, an dem gearbeitet wird" },
        { key: "workZip", label: "PLZ Arbeitsort", kind: "zip", max: 5, hint: "Postleitzahl des Arbeitsortes" },
        { key: "contactName", label: "Ansprechpartner", kind: "text", max: 100, hint: "Vor- und Nachname der Ansprechperson für die Bewerbung" },
        { key: "contactRole", label: "Funktion Ansprechpartner", kind: "text", max: 100, hint: "Funktion oder Abteilung der Ansprechperson" },
        { key: "contactEmail", label: "E-Mail Ansprechpartner", kind: "email", max: 120, hint: "E-Mail der Ansprechperson" },
        { key: "contactPhone", label: "Telefon Ansprechpartner", kind: "phone", max: 40, hint: "Telefonnummer der Ansprechperson" }
    ];

    static byKey(key) {
        return AiFieldConstants.FIELDS.find(field => field.key === key) ?? null;
    }

    /**
     * Antwort der KI prüfen und bereinigen: nur bekannte, angefragte Felder, passende Form, Länge begrenzt.
     * @param {object} values Antwort ({ key: value }).
     * @param {string[]} requested Angefragte Felder.
     * @returns {object} Gültige Werte.
     */
    static validate(values, requested) {
        const result = {};
        for (const key of requested ?? []) {
            const field = AiFieldConstants.byKey(key);
            let value = values?.[key];
            if (!field || typeof value !== "string") continue;
            value = value.replace(/\s+/g, field.kind === "longtext" ? " " : " ").trim();
            if (!value || value.length > field.max) continue;
            if (/^(?:unbekannt|nicht angegeben|keine angabe|n\/a|none|null|-|—)$/i.test(value)) continue;
            if (field.kind === "email" && !/^[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}$/i.test(value)) continue;
            if (field.kind === "url" && !/^https?:\/\/[^\s<>"]+\.[a-z]{2,}[^\s<>"]*$/i.test(value)) continue;
            if (field.kind === "phone" && !/^[+\d][\d ()/.-]{5,}$/.test(value)) continue;
            if (field.kind === "zip" && !/^\d{4,5}$/.test(value)) continue;
            if (/<\s*\/?\s*[a-z]/i.test(value)) continue;
            result[key] = value;
        }
        return result;
    }
}
