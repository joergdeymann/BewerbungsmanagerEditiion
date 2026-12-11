// server/AccessControl.js
import net from "node:net";
import { SecurityConstants } from "./SecurityConstants.js";

/**
 * Wer fragt an?
 *
 * Eigener Server / eigener PC: Admin ist, wer direkt am Rechner des Servers anfragt (localhost, nicht über den
 * vorgeschalteten Webserver), z.B. am eigenen PC oder per SSH-Tunnel. Ein Webserver davor (Apache, nginx)
 * muss X-Forwarded-For setzen (Apache macht das von selbst).
 *
 * Webhosting mit Plesk (Passenger, HOSTING_MODE=plesk): Jede Anfrage kommt über den Webserver des Hosters,
 * localhost bedeutet dort nichts. Admin ist nur, wer sich mit dem Admin-Schlüssel angemeldet hat (AdminAuth,
 * req.adminSession). IP und Protokoll kommen aus den Kopfzeilen des Webservers, die Adresse aus APP_URL.
 */
export class AccessControl {

    /**
     * Läuft das Programm hinter dem Webserver eines Webhostings (Plesk/Passenger)?
     * HOSTING_MODE=plesk erzwingt es, HOSTING_MODE=server schaltet es ab; sonst erkannt an Passenger.
     */
    static isHosted(env = process.env) {
        const mode = String(env.HOSTING_MODE ?? "").trim().toLowerCase();
        if (mode === "plesk" || mode === "hosting") return true;
        if (mode === "server") return false;
        return env.IN_PASSENGER === "1" || typeof globalThis.PhusionPassenger !== "undefined";
    }

    /**
     * @param {import("node:http").IncomingMessage} req Anfrage.
     * @returns {boolean} true für den Admin.
     */
    static isAdmin(req) {
        if (req.adminSession === true) return true;
        if (AccessControl.isHosted()) return false;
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
        if (AccessControl.isHosted()) {
            // Der Webserver des Hosters setzt X-Real-IP (überschreibt Angaben des Browsers) bzw. hängt die
            // Adresse an X-Forwarded-For hinten an
            const real = String(req.headers["x-real-ip"] ?? "").split(",")[0].trim();
            if (real) return real;
            const last = String(req.headers["x-forwarded-for"] ?? "").split(",").map(part => part.trim()).filter(Boolean).pop();
            return last || socketAddress || "unbekannt";
        }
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
        if (AccessControl.isHosted()) {
            if (process.env.APP_URL) return String(process.env.APP_URL).trim().toLowerCase().startsWith("https:");
            return String(req.headers["x-forwarded-proto"] || "").toLowerCase().split(",")[0].trim() === "https";
        }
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
        const viaProxy = AccessControl.isHosted() || AccessControl.isLoopback(req.socket?.remoteAddress);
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
