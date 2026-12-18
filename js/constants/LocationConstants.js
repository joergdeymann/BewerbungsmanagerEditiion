export class LocationConstants {

    // Signalwörter, die auf einen Ort ohne PLZ hindeuten
    static LOCATION_KEYWORDS_REGEX = /\b(standort|sitz|firmensitz|hauptsitz|niederlassung|filiale|arbeitsort|einsatzort)\b\s*:?\s*/i;

    // ein Ortsname direkt nach dem Signalwort, inkl. mehrteiliger Namen
    // ("Frankfurt am Main", "Rheine")
    static CITY_NAME_REGEX = /[\p{Lu}][\p{L}ß]*(?:\s(?:am|an|im|in|bei|der)\s[\p{Lu}][\p{L}ß]*|[\s-][\p{Lu}][\p{L}ß]*)*/u;

        // gängige Länderkürzel (Kfz-Kennzeichen-Format), wie sie vor PLZ in Adressen stehen
    static COUNTRY_CODES = new Set([
        'D', 'A', 'CH', 'F', 'I', 'NL', 'B', 'L', 'E', 'P', 'PL', 'CZ',
        'HU', 'DK', 'S', 'N', 'FIN', 'GB', 'IRL', 'GR', 'RO', 'BG',
        'HR', 'SK', 'SI', 'LT', 'LV', 'EST'
    ]);

    // optionales Länderkürzel + Bindestrich, dann PLZ (4-5 Ziffern, je nach Land), dann Ort
    static ZIP_CITY_REGEX = /\b(?:([A-Z]{1,3})-)?(\d{4,5})[\s,]+([\p{Lu}][\p{L}ß]*(?:[\s-][\p{Lu}][\p{L}]*)*)/gu;
    
    // Kopfzeile von Jobbörsen: "Ort, [Bundesland,] Land · ..." (ohne PLZ)
    static HEADER_LOCATION_REGEX = /^([\p{Lu}][\p{L}ß]*(?:[\s-][\p{Lu}][\p{L}ß]*)*)(?:\s*\([^)]*\))?,\s*(?:[\p{Lu}][\p{L}ß]*(?:[\s-][\p{Lu}][\p{L}ß]*)*,\s*)?(Deutschland|Österreich|Schweiz|Germany|Austria|Switzerland)\b/u;

    // Zeile besteht nur aus einer solchen Ortsangabe.
    static HEADER_LOCATION_ONLY_REGEX = new RegExp(LocationConstants.HEADER_LOCATION_REGEX.source + '\\s*$', 'u');

    static HEADER_COUNTRY_NAMES = { germany: 'Deutschland', austria: 'Österreich', switzerland: 'Schweiz' };

    // Bundesländer (deutsch und englisch, wie LinkedIn sie schreibt): stehen in Adressen zwischen Ort und PLZ
    // ("Oldenburg, Lower Saxony 26122, DE") und sind nie der Ort. Stadtstaaten fehlen bewusst (Ort = Land).
    static REGIONS = new Set([
        'baden-württemberg', 'baden-wurttemberg', 'bayern', 'bavaria', 'brandenburg', 'hessen', 'hesse',
        'mecklenburg-vorpommern', 'mecklenburg-western pomerania', 'niedersachsen', 'lower saxony',
        'nordrhein-westfalen', 'north rhine-westphalia', 'rheinland-pfalz', 'rhineland-palatinate', 'saarland',
        'sachsen', 'saxony', 'sachsen-anhalt', 'saxony-anhalt', 'schleswig-holstein', 'thüringen', 'thuringia',
        'niederösterreich', 'lower austria', 'oberösterreich', 'upper austria', 'steiermark', 'styria',
        'tirol', 'tyrol', 'kärnten', 'carinthia', 'vorarlberg', 'burgenland'
    ]);

    static isRegion(value) {
        return LocationConstants.REGIONS.has(String(value ?? '').trim().toLowerCase());
    }

    // Englische Namen (LinkedIn zeigt Adressen oft englisch) -> deutsch
    static GERMAN_NAMES = {
        // Bundesländer
        'bavaria': 'Bayern', 'hesse': 'Hessen', 'lower saxony': 'Niedersachsen', 'mecklenburg-western pomerania': 'Mecklenburg-Vorpommern',
        'north rhine-westphalia': 'Nordrhein-Westfalen', 'rhineland-palatinate': 'Rheinland-Pfalz', 'saxony': 'Sachsen',
        'saxony-anhalt': 'Sachsen-Anhalt', 'thuringia': 'Thüringen', 'baden-wurttemberg': 'Baden-Württemberg',
        'lower austria': 'Niederösterreich', 'upper austria': 'Oberösterreich', 'styria': 'Steiermark', 'tyrol': 'Tirol', 'carinthia': 'Kärnten',
        // Orte
        'munich': 'München', 'cologne': 'Köln', 'nuremberg': 'Nürnberg', 'hanover': 'Hannover', 'brunswick': 'Braunschweig',
        'dusseldorf': 'Düsseldorf', 'duesseldorf': 'Düsseldorf', 'osnabruck': 'Osnabrück', 'munster': 'Münster', 'lubeck': 'Lübeck',
        'gottingen': 'Göttingen', 'wurzburg': 'Würzburg', 'saarbrucken': 'Saarbrücken', 'tubingen': 'Tübingen', 'furth': 'Fürth',
        'cottbus': 'Cottbus', 'frankfurt': 'Frankfurt am Main', 'frankfurt am main': 'Frankfurt am Main', 'vienna': 'Wien',
        'zurich': 'Zürich', 'geneva': 'Genf', 'lucerne': 'Luzern', 'kiel': 'Kiel', 'gelsenkirchen': 'Gelsenkirchen'
    };

    /** Deutscher Name eines Orts oder Bundeslands ("Lower Saxony" -> "Niedersachsen", "Munich" -> "München"). */
    static germanName(value) {
        const text = String(value ?? '').trim();
        return LocationConstants.GERMAN_NAMES[text.toLowerCase()] ?? text;
    }

    /**
     * Adresszeile von LinkedIn lesbar machen: Hausnummer nach hinten ("15/17Stau" -> "Stau 15/17"), Orte und
     * Bundesländer deutsch ("Oldenburg, Lower Saxony 26122, DE" -> "Oldenburg, Niedersachsen 26122, DE").
     * Der Aufbau (Kommas, PLZ, Länderkürzel am Ende) bleibt, damit die Zeile weiter zerlegt werden kann.
     */
    static normalizeAddressLine(line) {
        const parts = String(line ?? '').split(',').map(part => part.trim());
        if (parts.length < 2) return String(line ?? '');
        const first = parts[0].match(/^(\d{1,4}\s?[a-zA-Z]?(?:\s?[-/]\s?\d{1,4}\s?[a-zA-Z]?)?)\s*([\p{Lu}][\p{L}.\- ]+)$/u);
        if (first) parts[0] = `${first[2].trim()} ${first[1].replace(/\s+/g, '')}`;
        return parts.map((part, index) => {
            if (index === 0) return part;
            const withZip = part.match(/^(.*?)(\s+\d{4,5})$/);
            if (withZip) return `${LocationConstants.germanName(withZip[1])}${withZip[2]}`;
            return LocationConstants.germanName(part);
        }).join(', ');
    }

    static DEFAULT_COUNTRY = 'Deutschland';

    // ISO-Länderkürzel, wie sie nach der PLZ stehen ("49076, DE") -> Kfz-Kürzel
    static ISO_CODES = { DE: 'D', AT: 'A', CH: 'CH', FR: 'F', IT: 'I', NL: 'NL', BE: 'B', LU: 'L', ES: 'E', PT: 'P', PL: 'PL', CZ: 'CZ', DK: 'DK', SE: 'S', NO: 'N', FI: 'FIN', GB: 'GB', UK: 'GB', IE: 'IRL', GR: 'GR' };

    /**
     * Ist der Text ein Land (Kfz- oder ISO-Kürzel, ausgeschriebener Name)? Liefert den Ländernamen oder "".
     * @param {string} value z.B. "DE", "D", "Deutschland", "Germany".
     */
    static countryOf(value) {
        const text = String(value ?? '').trim();
        if (!text) return '';
        const upper = text.toUpperCase();
        const code = LocationConstants.ISO_CODES[upper] ?? (LocationConstants.COUNTRY_NAMES[upper] ? upper : '');
        if (code) return LocationConstants.COUNTRY_NAMES[code];
        const lower = text.toLowerCase();
        const header = LocationConstants.HEADER_COUNTRY_NAMES[lower];
        if (header) return header;
        return Object.values(LocationConstants.COUNTRY_NAMES).find(name => name.toLowerCase() === lower) ?? '';
    }

    // Länderkürzel (Kfz-Kennzeichen-Format) -> ausgeschriebener Ländername
    static COUNTRY_NAMES = {
        D: 'Deutschland',
        A: 'Österreich',
        CH: 'Schweiz',
        F: 'Frankreich',
        I: 'Italien',
        NL: 'Niederlande',
        B: 'Belgien',
        L: 'Luxemburg',
        E: 'Spanien',
        P: 'Portugal',
        PL: 'Polen',
        CZ: 'Tschechien',
        HU: 'Ungarn',
        DK: 'Dänemark',
        S: 'Schweden',
        N: 'Norwegen',
        FIN: 'Finnland',
        GB: 'Vereinigtes Königreich',
        IRL: 'Irland',
        GR: 'Griechenland',
        RO: 'Rumänien',
        BG: 'Bulgarien',
        HR: 'Kroatien',
        SK: 'Slowakei',
        SI: 'Slowenien',
        LT: 'Litauen',
        LV: 'Lettland',
        EST: 'Estland'
    };

    // Region der Browsersprache (z. B. "de-AT" -> "AT") -> Länderkürzel; nur die unterstützten Länder.
    static REGION_CODES = { DE: 'D', AT: 'A', CH: 'CH' };

    // Länderkürzel zu einem ausgeschriebenen Ländernamen ("Deutschland" -> "D"), "" wenn unbekannt.
    static codeForCountry(name) {
        const wanted = (name ?? '').trim().toLowerCase();
        const entry = Object.entries(LocationConstants.COUNTRY_NAMES)
            .find(([, countryName]) => countryName.toLowerCase() === wanted);

        return entry ? entry[0] : '';
    }

    // Länderkürzel nach den Browsereinstellungen (navigator.languages), sonst "D" (Deutschland).
    static defaultCountryCode(nav = globalThis.navigator) {
        const tags = [...(nav?.languages ?? []), nav?.language].filter(Boolean);

        for (const tag of tags) {
            const code = LocationConstants.REGION_CODES[(tag.split('-')[1] ?? '').toUpperCase()];
            if (code) return code;
        }
        return LocationConstants.REGION_CODES.DE;
    }

    // Liefert zu einem Länderkürzel den ausgeschriebenen Namen (Fallback: Default).
    static countryName(code) {
        if (!code) return LocationConstants.DEFAULT_COUNTRY;

        return LocationConstants.COUNTRY_NAMES[code.toUpperCase()]
            ?? LocationConstants.DEFAULT_COUNTRY;
    }

}
