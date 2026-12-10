// server/account/Totp.js
import crypto from "node:crypto";
import { AccountConstants } from "./AccountConstants.js";

/**
 * Einmalcodes für Code-Apps (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis ...), RFC 6238.
 */
export class Totp {
    static ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

    /** @returns {string} Neues Geheimnis (Base32, 160 Bit). */
    static createSecret() {
        return Totp.toBase32(crypto.randomBytes(20));
    }

    static toBase32(buffer) {
        let bits = "";
        for (const byte of buffer) bits += byte.toString(2).padStart(8, "0");
        let output = "";
        for (let index = 0; index < bits.length; index += 5) {
            output += Totp.ALPHABET[parseInt(bits.slice(index, index + 5).padEnd(5, "0"), 2)];
        }
        return output;
    }

    static fromBase32(text) {
        const clean = String(text).toUpperCase().replace(/[^A-Z2-7]/g, "");
        let bits = "";
        for (const char of clean) bits += Totp.ALPHABET.indexOf(char).toString(2).padStart(5, "0");
        const bytes = [];
        for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(parseInt(bits.slice(index, index + 8), 2));
        return Buffer.from(bytes);
    }

    /**
     * @param {string} secret Geheimnis (Base32).
     * @param {number} step Zeitschritt.
     * @returns {string} Code.
     */
    static code(secret, step) {
        const counter = Buffer.alloc(8);
        counter.writeBigUInt64BE(BigInt(step));
        const hash = crypto.createHmac("sha1", Totp.fromBase32(secret)).update(counter).digest();
        const offset = hash[hash.length - 1] & 0x0f;
        const number = (hash.readUInt32BE(offset) & 0x7fffffff) % 10 ** AccountConstants.TOTP_DIGITS;
        return String(number).padStart(AccountConstants.TOTP_DIGITS, "0");
    }

    static step(now = Date.now()) {
        return Math.floor(now / 1000 / AccountConstants.TOTP_STEP_SECONDS);
    }

    /**
     * Prüft einen Code (aktueller Zeitschritt ± Toleranz). Ein Code gilt nur einmal (lastStep).
     * @param {string} secret Geheimnis.
     * @param {string} input Eingabe des Nutzers.
     * @param {number} [lastStep] Zuletzt benutzter Zeitschritt.
     * @param {number} [now] Zeitpunkt.
     * @returns {number|null} Zeitschritt des passenden Codes oder null.
     */
    static verify(secret, input, lastStep = -1, now = Date.now()) {
        const code = String(input ?? "").replace(/\s/g, "");
        if (!/^\d{6}$/.test(code)) return null;

        const current = Totp.step(now);
        for (let delta = -AccountConstants.TOTP_WINDOW; delta <= AccountConstants.TOTP_WINDOW; delta++) {
            const step = current + delta;
            if (step <= lastStep) continue;
            const expected = Totp.code(secret, step);
            if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return step;
        }
        return null;
    }

    /**
     * Link für Code-Apps (auf dem Handy öffnet er die App direkt).
     * @param {string} secret Geheimnis.
     * @param {string} account Kontoname (E-Mail).
     * @param {string} issuer Anbieter (z.B. Domain).
     * @returns {string} otpauth-Link.
     */
    static uri(secret, account, issuer = AccountConstants.TOTP_ISSUER) {
        const label = encodeURIComponent(`${issuer}:${account}`);
        return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${AccountConstants.TOTP_DIGITS}&period=${AccountConstants.TOTP_STEP_SECONDS}`;
    }
}
