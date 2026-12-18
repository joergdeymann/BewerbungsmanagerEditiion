// server/ZipLookupHandler.js
import { AccessControl } from "./AccessControl.js";
import { RateLimiter } from "./RateLimiter.js";
import { Logger } from "./Logger.js";

/**
 * Postleitzahl zu einem Ort (und ggf. einer Straße) in Deutschland über die freie Schnittstelle OpenPLZ API
 * (openplzapi.org, Open Data). Eine Google-Suche ist dafür nicht erlaubt (Nutzungsbedingungen) und nicht nötig.
 * Route GET /api/geo/zip?city=<Ort>&street=<Straße>:
 * - nur von der eigenen Seite, begrenzte Anzahl je Nutzer, nur diese feste Adresse (kein freier Abruf),
 * - Antwort nur, wenn die Postleitzahl eindeutig ist (große Städte haben viele - dann mit Straße),
 * - Ergebnisse werden im Speicher gemerkt (gleiche Frage = keine neue Anfrage).
 */
export class ZipLookupHandler {
    static BASE = "https://openplzapi.org/de/";
    static TIMEOUT_MS = 8000;
    static MAX_BYTES = 512 * 1024;
    static NAME_REGEX = /^[\p{L}][\p{L}0-9 .'()/-]{0,79}$/u;
    static CACHE_MAX = 500;

    /** @param {{fetch?: Function, rateLimiter?: RateLimiter}} [options] */
    constructor(options = {}) {
        this.fetch = options.fetch ?? globalThis.fetch;
        this.rateLimiter = options.rateLimiter ?? new RateLimiter(30, 60 * 1000);
        this.cache = new Map();
    }

    send(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(body));
    }

    async handle(req, res, url) {
        if (!AccessControl.isSameOrigin(req)) return this.send(res, 403, { error: "Anfrage nicht erlaubt." });
        if (!this.rateLimiter.allow(AccessControl.clientIp(req))) return this.send(res, 429, { error: "Zu viele Abfragen in kurzer Zeit." });
        if (url.pathname === "/api/geo/city" || url.pathname === "/api/geo/check") return this.handleZip(res, url);
        const city = String(url.searchParams.get("city") ?? "").trim();
        const street = String(url.searchParams.get("street") ?? "").trim();
        if (!ZipLookupHandler.NAME_REGEX.test(city) || (street && !ZipLookupHandler.NAME_REGEX.test(street))) {
            return this.send(res, 400, { error: "Ungültiger Ort oder ungültige Straße." });
        }
        try {
            return this.send(res, 200, await this.lookup(city, street));
        } catch (error) {
            Logger.logError("ZipLookupHandler", error);
            return this.send(res, 502, { error: "Die Postleitzahl konnte nicht nachgeschlagen werden." });
        }
    }

    /**
     * @returns {Promise<{zip: string, count: number, source: string}>} zip leer, wenn nicht eindeutig.
     */
    async lookup(city, street = "") {
        const key = `${city.toLowerCase()}|${street.toLowerCase()}`;
        if (this.cache.has(key)) return this.cache.get(key);
        const cityName = city.replace(/\s*\([^)]*\)/g, "").trim();
        const query = street
            ? `Streets?name=${encodeURIComponent(ZipLookupHandler.streetName(street))}&locality=${encodeURIComponent(cityName)}`
            : `Localities?name=${encodeURIComponent(cityName)}`;
        const items = await this.load(query);
        const zips = [...new Set(items
            .filter(item => !street || String(item.locality ?? item.name ?? "").toLowerCase() === cityName.toLowerCase() || !item.locality)
            .map(item => String(item.postalCode ?? "").trim())
            .filter(zip => /^\d{5}$/.test(zip)))];
        const result = { zip: zips.length === 1 ? zips[0] : "", count: zips.length, source: "OpenPLZ API" };
        if (this.cache.size >= ZipLookupHandler.CACHE_MAX) this.cache.delete(this.cache.keys().next().value);
        this.cache.set(key, result);
        return result;
    }

    /**
     * /api/geo/city?zip=: Orte zur PLZ. /api/geo/check?zip=&city=&street=: passen Ort und Straße zur PLZ?
     * Antwort { cities, cityOk, streetOk, streetZips } - null heißt "nicht geprüft".
     */
    async handleZip(res, url) {
        const zip = String(url.searchParams.get("zip") ?? "").trim();
        const city = String(url.searchParams.get("city") ?? "").trim();
        const street = String(url.searchParams.get("street") ?? "").trim();
        if (!/^\d{5}$/.test(zip) || (city && !ZipLookupHandler.NAME_REGEX.test(city)) || (street && !ZipLookupHandler.NAME_REGEX.test(street))) {
            return this.send(res, 400, { error: "Ungültige Postleitzahl, Ort oder Straße." });
        }
        try {
            const cities = await this.cities(zip);
            if (url.pathname === "/api/geo/city") return this.send(res, 200, { cities, source: "OpenPLZ API" });
            return this.send(res, 200, { ...(await this.check(zip, city, street, cities)), cities, source: "OpenPLZ API" });
        } catch (error) {
            Logger.logError("ZipLookupHandler", error);
            return this.send(res, 502, { error: "Die Postleitzahl konnte nicht geprüft werden." });
        }
    }

    /** Orte (Namen) zu einer Postleitzahl. */
    async cities(zip) {
        const key = `zip|${zip}`;
        if (this.cache.has(key)) return this.cache.get(key);
        const items = await this.load(`Localities?postalCode=${encodeURIComponent(zip)}`);
        const names = [...new Set(items.filter(item => String(item.postalCode ?? zip) === zip).map(item => String(item.name ?? "").trim()).filter(Boolean))];
        this.remember(key, names);
        return names;
    }

    async check(zip, city, street, cities) {
        const same = (a, b) => ZipLookupHandler.simple(a) === ZipLookupHandler.simple(b);
        const cityOk = city && cities.length ? cities.some(name => same(name, city)) : null;
        if (!street) return { cityOk, streetOk: null, streetZips: [] };
        const name = ZipLookupHandler.streetName(street);
        const inZip = await this.load(`Streets?name=${encodeURIComponent(name)}&postalCode=${encodeURIComponent(zip)}`);
        if (inZip.some(item => !item.postalCode || String(item.postalCode) === zip)) return { cityOk, streetOk: true, streetZips: [zip] };
        // Straße im Ort mit anderer PLZ?
        const place = city || cities[0] || "";
        const inCity = place ? await this.load(`Streets?name=${encodeURIComponent(name)}&locality=${encodeURIComponent(place)}`) : [];
        const streetZips = [...new Set(inCity.map(item => String(item.postalCode ?? "")).filter(value => /^\d{5}$/.test(value)))];
        return { cityOk, streetOk: false, streetZips };
    }

    /** Vergleich ohne Groß-/Kleinschreibung, Klammerzusätze und Satzzeichen ("Oldenburg (Oldb)" = "Oldenburg"). */
    static simple(value) {
        return String(value ?? "").toLowerCase().replace(/\s*\([^)]*\)/g, "").replace(/[^\p{L}\d]+/gu, " ").trim();
    }

    remember(key, value) {
        if (this.cache.size >= ZipLookupHandler.CACHE_MAX) this.cache.delete(this.cache.keys().next().value);
        this.cache.set(key, value);
    }

    /** "Eichendorffstraße 33" -> "Eichendorffstraße", "Hauptstr." -> "Hauptstraße". */
    static streetName(street) {
        return street.replace(/\s+\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?$/, "").replace(/str\.$/i, "straße").trim();
    }

    async load(query) {
        const response = await this.fetch(ZipLookupHandler.BASE + query, {
            headers: { Accept: "application/json" },
            redirect: "error",
            signal: AbortSignal.timeout(ZipLookupHandler.TIMEOUT_MS)
        });
        if (response.status === 404) return [];
        if (!response.ok) throw new Error(`OpenPLZ antwortet mit ${response.status}`);
        const text = await response.text();
        if (Buffer.byteLength(text) > ZipLookupHandler.MAX_BYTES) throw new Error("Antwort zu groß");
        const data = JSON.parse(text);
        return Array.isArray(data) ? data : [];
    }
}
