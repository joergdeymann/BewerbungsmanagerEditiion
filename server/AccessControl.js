// server/AccessControl.js
import net from "node:net";
import { SecurityConstants } from "./SecurityConstants.js";

/**
 * Wer fragt an? Admin ist, wer direkt am Rechner des Servers anfragt (localhost, nicht über den
 * vorgeschalteten Webserver), z.B. am eigenen PC oder per SSH-Tunnel. Ein Webserver davor (Apache, nginx)
 * muss X-Forwarded-For setzen (Apache macht das von selbst).
 */
export class AccessControl {

    /**
     * @param {import("node:http").IncomingMessage} req Anfrage.
     * @returns {boolean} true für den Admin.
     */
    static isAdmin(req) {
        return AccessControl.isLoopback(req.socket?.remoteAddress) && !AccessControl.isForwarded(req);
    }

    static isForwarded(req) {
        return SecurityConstants.FORWARDED_HEADERS.some(header => req.headers[header] !== undefined);
    }

    static isLoopback(address = "") {
        const plain = address.replace(/^::ffff:/i, "");
        if (net.isIPv4(plain)) return plain.startsWith("127.");
        return plain === "::1";
    }

    /**
     * IP-Adresse des Nutzers: über den eigenen Webserver die zuletzt angehängte Adresse aus X-Forwarded-For,
     * sonst die Adresse der Verbindung.
     * @param {import("node:http").IncomingMessage} req Anfrage.
     * @returns {string} IP-Adresse.
     */
    static clientIp(req) {
        const socketAddress = req.socket?.remoteAddress || "";
        const forwarded = req.headers["x-forwarded-for"];
        if (forwarded && AccessControl.isLoopback(socketAddress)) {
            const last = String(forwarded).split(",").map(part => part.trim()).filter(Boolean).pop();
            if (last) return last;
        }
        return socketAddress;
    }

    /**
     * Über HTTPS? Direkt (TLS) oder über den eigenen Webserver (X-Forwarded-Proto).
     * @param {import("node:http").IncomingMessage} req Anfrage.
     * @returns {boolean}
     */
    static isHttps(req) {
        if (req.socket?.encrypted) return true;
        return AccessControl.isLoopback(req.socket?.remoteAddress)
            && String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
    }

    /**
     * Adresse der App, wie der Browser sie sieht (für Passkeys und Links in E-Mails). APP_URL hat Vorrang;
     * sonst Host und Protokoll der Anfrage (über den eigenen Webserver aus X-Forwarded-*).
     * @param {import("node:http").IncomingMessage} req Anfrage.
     * @returns {{origin: string, hostname: string}}
     */
    static appOrigin(req) {
        if (process.env.APP_URL) {
            const url = new URL(process.env.APP_URL);
            return { origin: url.origin, hostname: url.hostname };
        }
        const viaProxy = AccessControl.isLoopback(req.socket?.remoteAddress);
        const host = String((viaProxy && req.headers["x-forwarded-host"]) || req.headers.host || "localhost").split(",")[0].trim();
        const url = new URL(`${AccessControl.isHttps(req) ? "https" : "http"}://${host}`);
        return { origin: url.origin, hostname: url.hostname };
    }

    /**
     * Nur Anfragen der eigenen Seite (der Browser setzt Sec-Fetch-Site); Aufrufe ohne den Header (z.B. direkt
     * im Adressfeld) sind erlaubt.
     * @param {import("node:http").IncomingMessage} req Anfrage.
     * @returns {boolean} true, wenn die Anfrage von der eigenen Seite kommt.
     */
    static isSameOrigin(req) {
        const site = req.headers["sec-fetch-site"];
        return !site || site === "same-origin" || site === "none";
    }
}
