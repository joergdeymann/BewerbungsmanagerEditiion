// server/ProxyHandler.js
import { Logger } from "./Logger.js";
import { SafeFetch, SafeFetchError } from "./SafeFetch.js";
import { RateLimiter } from "./RateLimiter.js";
import { AccessControl } from "./AccessControl.js";
import { JobBoardConstants } from "../shared/JobBoardConstants.js";

/**
 * Route /api/fetch-url?url=...: lädt eine fremde Seite für den Import, beschränkt auf das Nötigste:
 * nur öffentliche http/https-Adressen (auch nach Weiterleitungen), nur HTML/Text, Zeit- und Größengrenze,
 * begrenzte Anzahl Anfragen je Nutzer, nur von der eigenen Seite aus. Keine Jobbörsen, die automatisches Auslesen
 * untersagen (shared/JobBoardConstants.js) - die nur über das Lesezeichen.
 */
export class ProxyHandler {
    /**
     * @param {{safeFetch?: SafeFetch, rateLimiter?: RateLimiter}} [options]
     */
    constructor(options = {}) {
        this.safeFetch = options.safeFetch ?? new SafeFetch();
        this.rateLimiter = options.rateLimiter ?? new RateLimiter();
    }

    async handleFetchUrl(req, res, url) {
        if (!AccessControl.isSameOrigin(req)) {
            this.sendError(res, 403, "Anfrage nicht erlaubt.");
            return;
        }

        if (!this.rateLimiter.allow(AccessControl.clientIp(req))) {
            this.sendError(res, 429, "Zu viele Abrufe in kurzer Zeit. Bitte kurz warten.");
            return;
        }

        const target = url.searchParams.get("url");
        if (!target) {
            this.sendError(res, 400, "Ungültige oder fehlende URL.");
            return;
        }

        // Jobbörsen, deren Nutzungsbedingungen automatisches Auslesen untersagen: nur über das Lesezeichen
        const board = JobBoardConstants.find(target);
        if (board?.serverFetch === false) {
            this.sendError(res, 403, JobBoardConstants.bookmarkletOnly(board.name));
            return;
        }

        try {
            const result = await this.safeFetch.fetchText(target);
            const ok = result.status >= 200 && result.status < 300;

            res.writeHead(ok ? 200 : result.status, { "Content-Type": "text/plain; charset=utf-8" });
            res.end(result.text);
        } catch (error) {
            const known = error instanceof SafeFetchError;
            if (!known || error.status >= 500) {
                // Non-blocking Logger
                Logger.logError("ProxyHandler", error);
            }
            this.sendError(res, known ? error.status : 502, known ? error.message : "Die URL konnte nicht abgerufen werden.");
        }
    }

    sendError(res, status, message) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: message }));
    }
}
