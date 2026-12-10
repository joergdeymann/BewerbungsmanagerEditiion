// server/SafeFetch.js
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import zlib from "node:zlib";
import { AddressGuard } from "./AddressGuard.js";
import { SecurityConstants } from "./SecurityConstants.js";

/**
 * Fehler beim abgesicherten Abruf; status ist der HTTP-Status für die Antwort an den Browser.
 */
export class SafeFetchError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

/**
 * Ruft eine fremde Seite abgesichert ab: Die IP-Adresse wird bei jeder Verbindung (auch nach Weiterleitungen)
 * geprüft, und zwar genau die Adresse, zu der verbunden wird (kein Umgehen durch wechselnde DNS-Antworten).
 * Dazu Zeit-, Größen- und Inhaltsgrenzen.
 */
export class SafeFetch {
    /**
     * @param {{guard?: AddressGuard, lookup?: Function, timeoutMs?: number, maxBytes?: number, maxRedirects?: number}} [options]
     */
    constructor(options = {}) {
        this.guard = options.guard ?? new AddressGuard();
        this.resolve = options.lookup ?? dns.lookup;
        this.timeoutMs = options.timeoutMs ?? SecurityConstants.FETCH_TIMEOUT_MS;
        this.maxBytes = options.maxBytes ?? SecurityConstants.FETCH_MAX_BYTES;
        this.maxRedirects = options.maxRedirects ?? SecurityConstants.FETCH_MAX_REDIRECTS;
    }

    /**
     * @param {string} value Adresse.
     * @returns {Promise<{status: number, text: string, url: string}>}
     */
    async fetchText(value) {
        let url = this.checkUrl(value);
        const deadline = Date.now() + this.timeoutMs;

        for (let redirects = 0; ; redirects++) {
            const response = await this.request(url, deadline);
            const location = response.headers.location;

            if (response.statusCode >= 300 && response.statusCode < 400 && location) {
                response.resume();
                if (redirects >= this.maxRedirects) throw new SafeFetchError("Zu viele Weiterleitungen.", 502);
                url = this.checkUrl(new URL(location, url).href);
                continue;
            }

            this.checkType(response);
            const text = await this.readBody(response, deadline);
            return { status: response.statusCode, text, url: url.href };
        }
    }

    checkUrl(value) {
        const url = this.guard.parseUrl(value);
        if (!url) throw new SafeFetchError("Diese Adresse ist nicht erlaubt (nur öffentliche http/https-Adressen).", 400);
        return url;
    }

    /**
     * DNS-Auflösung mit Prüfung: gesperrte Adressen führen zum Abbruch, bevor verbunden wird.
     */
    guardedLookup() {
        return (hostname, options, callback) => {
            this.resolve(hostname, { ...options, all: true }, (error, addresses) => {
                if (error) return callback(error);

                const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options.family }];
                if (!list.length || list.some(entry => this.guard.isBlocked(entry.address))) {
                    const blocked = new Error("Gesperrte Zieladresse.");
                    blocked.code = "EBLOCKED";
                    return callback(blocked);
                }

                if (options.all) return callback(null, list);
                callback(null, list[0].address, list[0].family);
            });
        };
    }

    request(url, deadline) {
        const client = url.protocol === "https:" ? https : http;

        return new Promise((resolve, reject) => {
            const request = client.request(url, {
                method: "GET",
                lookup: this.guardedLookup(),
                agent: false,
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
                    "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "de-DE,de;q=0.9,en;q=0.7",
                    "Accept-Encoding": "gzip, deflate, br"
                }
            }, resolve);

            request.setTimeout(Math.max(1, deadline - Date.now()), () => request.destroy(this.timeoutError()));
            request.on("error", error => reject(this.translateError(error)));
            request.end();
        });
    }

    checkType(response) {
        const type = (response.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (type && !SecurityConstants.FETCH_ALLOWED_TYPES.includes(type)) {
            response.resume();
            throw new SafeFetchError(`Inhalt wird nicht geladen (Typ ${type}).`, 415);
        }
    }

    readBody(response, deadline) {
        const stream = this.decode(response);

        return new Promise((resolve, reject) => {
            const chunks = [];
            let size = 0;
            const timer = setTimeout(() => fail(this.timeoutError()), Math.max(1, deadline - Date.now()));
            const fail = error => {
                clearTimeout(timer);
                response.destroy();
                stream.destroy();
                reject(error);
            };

            stream.on("data", chunk => {
                size += chunk.length;
                if (size > this.maxBytes) {
                    fail(new SafeFetchError("Die Seite ist zu groß.", 413));
                    return;
                }
                chunks.push(chunk);
            });
            stream.on("end", () => {
                clearTimeout(timer);
                resolve(this.toText(Buffer.concat(chunks), response.headers["content-type"]));
            });
            stream.on("error", error => fail(this.translateError(error)));
            response.on("error", error => fail(this.translateError(error)));
        });
    }

    decode(response) {
        const encoding = (response.headers["content-encoding"] || "").toLowerCase();
        if (encoding === "gzip" || encoding === "x-gzip") return response.pipe(zlib.createGunzip());
        if (encoding === "deflate") return response.pipe(zlib.createInflate());
        if (encoding === "br") return response.pipe(zlib.createBrotliDecompress());
        return response;
    }

    toText(buffer, contentType = "") {
        const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1];
        try {
            return new TextDecoder(charset || "utf-8").decode(buffer);
        } catch {
            return new TextDecoder("utf-8").decode(buffer);
        }
    }

    timeoutError() {
        return new SafeFetchError("Zeitüberschreitung beim Abrufen der URL (Ziel-Server antwortet nicht).", 504);
    }

    translateError(error) {
        if (error instanceof SafeFetchError) return error;
        if (error.code === "EBLOCKED") return new SafeFetchError("Diese Adresse ist nicht erlaubt (interne oder lokale Adresse).", 400);
        if (["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"].includes(error.code)) {
            return new SafeFetchError("Der Ziel-Server ist nicht erreichbar (Domain ungültig oder Server down).", 502);
        }
        return new SafeFetchError("Die URL konnte nicht abgerufen werden.", 502);
    }
}
