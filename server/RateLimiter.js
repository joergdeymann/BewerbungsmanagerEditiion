// server/RateLimiter.js
import { SecurityConstants } from "./SecurityConstants.js";

/**
 * Begrenzt die Anfragen je Schlüssel (z.B. IP-Adresse) in einem festen Zeitfenster.
 */
export class RateLimiter {
    constructor(limit = SecurityConstants.RATE_LIMIT_COUNT, windowMs = SecurityConstants.RATE_LIMIT_WINDOW_MS, now = Date.now) {
        this.limit = limit;
        this.windowMs = windowMs;
        this.now = now;
        this.entries = new Map();
    }

    /**
     * @param {string} key Schlüssel, z.B. die IP-Adresse.
     * @returns {boolean} true, wenn die Anfrage erlaubt ist.
     */
    allow(key) {
        const now = this.now();
        const entry = this.entries.get(key);

        if (!entry || now - entry.start >= this.windowMs) {
            this.cleanup(now);
            this.entries.set(key, { start: now, count: 1 });
            return true;
        }

        entry.count++;
        return entry.count <= this.limit;
    }

    cleanup(now) {
        if (this.entries.size < 1000) return;
        this.entries.forEach((entry, key) => {
            if (now - entry.start >= this.windowMs) this.entries.delete(key);
        });
    }
}
