// server/AddressGuard.js
import net from "node:net";
import { SecurityConstants } from "./SecurityConstants.js";

/**
 * Prüft Ziel-Adressen von /api/fetch-url: nur öffentliche Adressen, keine lokalen, privaten oder reservierten
 * Netze (Schutz vor Server-Side-Request-Forgery).
 */
export class AddressGuard {
    /**
     * @param {Array} [subnets] Gesperrte Bereiche [Adresse, Präfix, Typ].
     * @param {string[]} [allowedPorts] Erlaubte Ports ("" = Standard-Port).
     */
    constructor(subnets = SecurityConstants.BLOCKED_SUBNETS, allowedPorts = SecurityConstants.FETCH_ALLOWED_PORTS) {
        this.allowedPorts = allowedPorts;
        this.blockList = new net.BlockList();
        subnets.forEach(([address, prefix, type]) => this.blockList.addSubnet(address, prefix, type));
    }

    /**
     * @param {string} address IP-Adresse (IPv4 oder IPv6).
     * @returns {boolean} true, wenn die Adresse gesperrt ist (auch bei ungültiger Adresse).
     */
    isBlocked(address) {
        const embedded = this.embeddedIpv4(address);
        if (embedded) return this.isBlocked(embedded);

        const type = net.isIPv4(address) ? "ipv4" : net.isIPv6(address) ? "ipv6" : null;
        if (!type) return true;
        return this.blockList.check(address, type);
    }

    /**
     * IPv4 in IPv6 (::ffff:a.b.c.d, ::ffff:7f00:1, NAT64 64:ff9b::a.b.c.d) als IPv4 zurückgeben.
     * @param {string} address IP-Adresse.
     * @returns {string|null} IPv4-Adresse oder null.
     */
    embeddedIpv4(address) {
        if (!net.isIPv6(address)) return null;

        const match = address.toLowerCase().match(/^(?:::ffff:(?:0:)?|64:ff9b::)(.+)$/);
        if (!match) return null;
        if (net.isIPv4(match[1])) return match[1];

        const hex = match[1].match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
        if (!hex) return null;
        const high = parseInt(hex[1], 16);
        const low = parseInt(hex[2], 16);
        return [high >> 8, high & 255, low >> 8, low & 255].join(".");
    }

    /**
     * Prüft die Adresse selbst (ohne DNS): Protokoll, Port, Zugangsdaten, Rechnername.
     * @param {string} value Adresse.
     * @returns {URL|null} Geprüfte Adresse oder null, wenn sie nicht erlaubt ist.
     */
    parseUrl(value) {
        let url;
        try {
            url = new URL(value);
        } catch {
            return null;
        }

        if (!/^https?:$/.test(url.protocol)) return null;
        if (!this.allowedPorts.includes(url.port)) return null;
        if (url.username || url.password) return null;

        const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
        if (!host || host === "localhost" || host.endsWith(".localhost")) return null;
        if (net.isIP(host) && this.isBlocked(host)) return null;
        return url;
    }
}
