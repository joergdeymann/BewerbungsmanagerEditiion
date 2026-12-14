// server/LegalHandler.js
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Route /api/legal/<impressum|datenschutz|agb|widerruf>: liefert den Text aus legal/<name>.html, die Platzhalter
 * {{...}} gefüllt mit den Angaben des Betreibers aus den Einstellungen (LEGAL_*, PAYMENT_*, INVOICE_VAT_RATE).
 * Fehlt eine Pflichtangabe, steht dort ein markierter Hinweis.
 * AGB und Widerrufsbelehrung sind Muster - der Adminbereich (Schritt "AGB und Widerruf") weist darauf hin.
 */
export class LegalHandler {
    static PAGES = ["impressum", "datenschutz", "agb", "widerruf"];
    static DEFAULT_HOSTER = "netcup GmbH, Emmy-Noether-Straße 10, 76131 Karlsruhe, Deutschland";

    constructor(baseDir, env = process.env) {
        this.dir = path.join(baseDir, "legal");
        this.env = env;
    }

    static escape(value) {
        return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    missing(name) {
        return `<mark class="legal-missing">[${name} in den Einstellungen eintragen]</mark>`;
    }

    value(name) {
        const value = String(this.env[name] ?? "").trim();
        return value ? LegalHandler.escape(value) : this.missing(name);
    }

    /**
     * @returns {Object<string, string>} Platzhalter -> HTML.
     */
    placeholders() {
        const email = String(this.env.LEGAL_EMAIL ?? "").trim();
        const phone = String(this.env.LEGAL_PHONE ?? "").trim();
        const smtp = String(this.env.SMTP_HOST ?? "").trim();
        const appUrl = String(this.env.APP_URL ?? "").trim().replace(/\/$/, "");
        const withdrawUrl = `${appUrl}/#/widerrufen`;
        const cents = Number(String(this.env.PAYMENT_PRICE_CENTS_PER_MONTH ?? "").trim() || 200);
        const rawRate = String(this.env.INVOICE_VAT_RATE ?? "").trim();
        const rate = rawRate === "" ? 19 : Number(rawRate);
        return {
            PHONE_INLINE: phone ? `, Telefon: ${LegalHandler.escape(phone)}` : "",
            EMAIL_PLAIN: email ? LegalHandler.escape(email) : this.missing("LEGAL_EMAIL"),
            WITHDRAW_LINK: `<a href="#/widerrufen">${LegalHandler.escape(appUrl ? withdrawUrl : "Vertrag widerrufen")}</a> (Schaltfläche "Vertrag widerrufen" unten auf jeder Seite)`,
            PRICE_MONTH: LegalHandler.escape(new Intl.NumberFormat("de-DE", { style: "currency", currency: String(this.env.PAYMENT_CURRENCY || "EUR") }).format((Number.isFinite(cents) ? cents : 200) / 100)),
            VAT_NOTE: rate > 0 ? `Alle Preise sind Endpreise und enthalten die gesetzliche Umsatzsteuer (${LegalHandler.escape(rate)} %).`
                : "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).",
            AI_PRICE: LegalHandler.escape(new Intl.NumberFormat("de-DE", { style: "currency", currency: String(this.env.PAYMENT_CURRENCY || "EUR") }).format((Number(String(this.env.AI_PRICE_CENTS ?? "").trim()) >= 1 ? Math.round(Number(this.env.AI_PRICE_CENTS)) : 5) / 100)),
            MIN_MONTHS: LegalHandler.escape(String(this.env.PAYMENT_MIN_MONTHS ?? "").trim() || "1"),
            MAX_MONTHS: LegalHandler.escape(String(this.env.PAYMENT_MAX_MONTHS ?? "").trim() || "24"),
            NAME: this.value("LEGAL_NAME"),
            STREET: this.value("LEGAL_STREET"),
            CITY: this.value("LEGAL_CITY"),
            EMAIL_LINK: email ? `<a href="mailto:${LegalHandler.escape(email)}">${LegalHandler.escape(email)}</a>` : this.missing("LEGAL_EMAIL"),
            PHONE_LINE: phone ? `<br>Telefon: ${LegalHandler.escape(phone)}` : "",
            HOSTER: LegalHandler.escape(String(this.env.LEGAL_HOSTER ?? "").trim() || LegalHandler.DEFAULT_HOSTER),
            LOG_DAYS: LegalHandler.escape(String(this.env.LEGAL_LOG_DAYS ?? "").trim() || "14"),
            MAIL_PROVIDER: LegalHandler.escape(String(this.env.LEGAL_MAIL_PROVIDER ?? "").trim() || (smtp ? `des Hosters (${smtp})` : "des Hosters")),
            DATE: LegalHandler.escape(String(this.env.LEGAL_DATE ?? "").trim() || "Dezember 2026")
        };
    }

    /**
     * @param {string} name impressum oder datenschutz.
     * @returns {Promise<string|null>} HTML oder null.
     */
    async render(name) {
        if (!LegalHandler.PAGES.includes(name)) return null;
        const template = await fs.readFile(path.join(this.dir, `${name}.html`), "utf-8");
        const values = this.placeholders();
        return template
            .replace(/<!--[\s\S]*?-->/g, "")
            .replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => values[key] ?? match)
            .trim();
    }

    /**
     * Text ohne HTML (für Mail-Anhänge, z.B. AGB und Widerrufsbelehrung zur Vertragsbestätigung).
     * @param {string} name Seite.
     * @returns {Promise<string|null>}
     */
    async text(name) {
        const html = await this.render(name);
        if (html === null) return null;
        return html
            .replace(/<mark[^>]*>([\s\S]*?)<\/mark>/g, "$1")
            .replace(/<a [^>]*href="#\/widerrufen"[^>]*>[\s\S]*?<\/a>/g, () => `${String(this.env.APP_URL ?? "").trim().replace(/\/$/, "")}/#/widerrufen`)
            .replace(/<h2>([\s\S]*?)<\/h2>/g, "$1\n" )
            .replace(/<h3>([\s\S]*?)<\/h3>/g, "\n$1\n")
            .replace(/<li>/g, "- ")
            .replace(/<br\s*\/?>/g, "\n")
            .replace(/<\/(p|li|div)>/g, "\n")
            .replace(/<[^>]+>/g, "")
            .replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
            .split("\n").map(line => line.replace(/\s+/g, " ").trim()).join("\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }

    /**
     * Firmendaten für den Footer (eine Zeile): Name · Straße · Ort · E-Mail - nur vorhandene Angaben.
     * @returns {string} Text (ohne HTML).
     */
    footerLine() {
        return ["LEGAL_NAME", "LEGAL_STREET", "LEGAL_CITY", "LEGAL_EMAIL"]
            .map(name => String(this.env[name] ?? "").trim())
            .filter(Boolean)
            .join(" · ");
    }

    async handle(req, res, pathname) {
        if (pathname === "/api/legal/footer" && req.method === "GET") {
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
            res.end(JSON.stringify({ line: this.footerLine() }));
            return true;
        }

        const match = /^\/api\/legal\/([a-z]+)$/.exec(pathname);
        if (!match || req.method !== "GET") return false;

        try {
            const html = await this.render(match[1]);
            if (html === null) {
                res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify({ error: "Seite nicht gefunden." }));
                return true;
            }
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
            res.end(html);
        } catch (error) {
            res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ error: "Text nicht verfügbar." }));
        }
        return true;
    }
}
