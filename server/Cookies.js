// server/Cookies.js
/**
 * Cookies lesen und setzen (mehrere Set-Cookie in einer Antwort).
 */
export class Cookies {
    static read(header = "", name) {
        for (const part of String(header ?? "").split(";")) {
            const index = part.indexOf("=");
            if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
        }
        return null;
    }

    static append(res, value) {
        const current = res.getHeader?.("Set-Cookie");
        if (!current) res.setHeader("Set-Cookie", value);
        else res.setHeader("Set-Cookie", [].concat(current, value));
    }
}
