// js/analysis/RegionPreference.js
/**
 * Bevorzugtes Land, wenn eine Seite mehrere Möglichkeiten nennt (z.B. "Vertrieb Österreich +43 ..." und
 * "Vertrieb Deutschland +49 ..."): das Land aus der Spracheinstellung des Browsers (de-AT -> Österreich), sonst
 * Deutschland. Nur zur Auswahl unter mehreren Treffern - ein einzelner Treffer bleibt immer.
 */
export class RegionPreference {
    static COUNTRIES = {
        DE: { phone: ["+49", "0049"], tld: "de" },
        AT: { phone: ["+43", "0043"], tld: "at" },
        CH: { phone: ["+41", "0041"], tld: "ch" },
        LI: { phone: ["+423", "00423"], tld: "li" },
        LU: { phone: ["+352", "00352"], tld: "lu" }
    };
    static override = null;

    /** @returns {string} "DE", "AT", "CH" ... (Standard DE). */
    static country() {
        if (RegionPreference.override) return RegionPreference.override;
        const languages = typeof navigator !== "undefined" ? [...(navigator.languages ?? []), navigator.language].filter(Boolean) : [];
        for (const language of languages) {
            const region = /^[a-z]{2,3}-([A-Z]{2})\b/i.exec(language)?.[1]?.toUpperCase();
            if (region && RegionPreference.COUNTRIES[region]) return region;
        }
        return "DE";
    }

    static isForeignPhone(phone, country) {
        const value = String(phone).replace(/\s+/g, "");
        const own = RegionPreference.COUNTRIES[country].phone;
        if (own.some(prefix => value.startsWith(prefix))) return false;
        // Mit Vorwahl eines anderen Landes
        return /^(\+|00)\d/.test(value);
    }

    /** Erste Telefonnummer des bevorzugten Landes (oder ohne Ländervorwahl), sonst die erste. */
    static phone(phones) {
        const list = (phones ?? []).filter(Boolean);
        if (list.length < 2) return list[0] ?? "";
        const country = RegionPreference.country();
        return list.find(phone => !RegionPreference.isForeignPhone(phone, country)) ?? list[0];
    }

    /** E-Mail: eine mit fremder Landesendung (.at, .ch ...) tritt hinter eine mit der eigenen (oder .com/.eu) zurück. */
    static email(emails) {
        const list = (emails ?? []).filter(Boolean);
        if (list.length < 2) return list[0] ?? "";
        const own = RegionPreference.COUNTRIES[RegionPreference.country()].tld;
        const foreign = Object.values(RegionPreference.COUNTRIES).map(item => item.tld).filter(tld => tld !== own);
        const tld = email => String(email).toLowerCase().split(".").pop();
        return list.find(email => tld(email) === own) ?? list.find(email => !foreign.includes(tld(email))) ?? list[0];
    }
}
