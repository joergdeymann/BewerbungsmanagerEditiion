// server/admin/AdminHandler.js
import { AccessControl } from "../AccessControl.js";
import { SETTINGS } from "./SettingsDefinitions.js";

/**
 * Routen /api/admin/... (nur Admin): Einstellungen lesen und speichern, Haken der Einrichtungsanleitung,
 * Testmail, Verbindung zu PayPal/Stripe prüfen, Überblick.
 */
export class AdminHandler {
    /**
     * @param {{settings: import("./SettingsStore.js").SettingsStore, onChange: Function, getMailer: Function, getPayment: Function, fetch?: Function}} options
     */
    constructor(options) {
        this.settings = options.settings;
        this.onChange = options.onChange;
        this.getMailer = options.getMailer;
        this.getPayment = options.getPayment;
        this.fetch = options.fetch ?? fetch;
        this.hosted = options.hosted ?? false;
        this.cronUrl = options.cronUrl ?? null;
        this.cronState = options.cronState ?? null;
        this.cronRun = options.cronRun ?? null;
        this.cronRules = options.cronRules ?? null;
        this.documentsCrypto = options.documentsCrypto ?? null;
    }

    /**
     * Was sieht der Server von dieser Anfrage? (Prüfen nach der Einrichtung beim Webhosting)
     */
    async system(req) {
        const headers = ["x-forwarded-for", "x-real-ip", "x-forwarded-proto", "x-forwarded-host", "host"];
        return {
            hosted: this.hosted,
            mode: this.hosted ? "Webhosting (Plesk/Passenger)" : "Eigener Server / PC",
            node: process.versions.node,
            pid: process.pid,
            clientIp: AccessControl.clientIp(req),
            https: AccessControl.isHttps(req),
            origin: AccessControl.appOrigin(req).origin,
            appUrl: process.env.APP_URL || null,
            socket: req.socket?.remoteAddress ?? "(Unix-Socket)",
            headers: Object.fromEntries(headers.map(name => [name, req.headers[name] ?? null])),
            cronUrl: this.cronUrl ? await this.cronUrl(req) : null,
            cron: this.cronState ? await this.cronState() : null,
            cronRules: this.cronRules ? this.cronRules() : null,
            documentsCrypto: this.documentsCrypto ? this.documentsCrypto() : null
        };
    }

    async handle(req, res, pathname) {
        if (!pathname.startsWith("/api/admin/")) return false;
        const send = (status, body) => {
            res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            res.end(JSON.stringify(body));
            return true;
        };
        if (!AccessControl.isAdmin(req)) return send(404, { error: "Unbekannte Anfrage." });

        try {
            const route = `${req.method} ${pathname.slice("/api/admin".length)}`;
            if (route === "GET /settings") return send(200, this.overview());
            if (route === "GET /invoice-preview") {
                const xml = new URL(req.url, "http://localhost").searchParams.get("format") === "xml";
                const content = this.getPayment().invoicePreview(xml ? "xml" : "pdf");
                res.writeHead(200, {
                    "Content-Type": xml ? "application/xml; charset=utf-8" : "application/pdf",
                    "Content-Disposition": xml ? 'attachment; filename="Muster-E-Rechnung.xml"' : 'inline; filename="Musterrechnung.pdf"',
                    "X-Content-Type-Options": "nosniff",
                    "Cache-Control": "no-store"
                });
                res.end(content);
                return true;
            }
            if (route === "GET /system") return send(200, await this.system(req));
            if (route === "POST /cron-run" && this.cronRun) return send(200, await this.cronRun());
            if (route === "GET /einvoice-check") return send(200, this.getPayment().eInvoiceCheck());
            if (req.method !== "POST") return send(404, { error: "Unbekannte Anfrage." });
            if (!AccessControl.isSameOrigin(req)) return send(403, { error: "Anfrage nicht erlaubt." });
            const body = await AdminHandler.readJson(req);

            if (route === "POST /settings") {
                const errors = await this.settings.update(body.values);
                if (errors.length) return send(400, { error: errors.join("\n"), errors });
                await this.onChange();
                return send(200, { ok: true, ...this.overview() });
            }
            if (route === "POST /checklist") {
                await this.settings.setChecklist(body.step, Boolean(body.done));
                return send(200, { ok: true, checklist: this.settings.checklist });
            }
            if (route === "POST /test-mail") return send(200, await this.testMail(body.to));
            if (route === "POST /check") return send(200, await this.check(body.target));
            return send(404, { error: "Unbekannte Anfrage." });
        } catch (error) {
            return send(error.status ?? 500, { error: error.message || "Fehler." });
        }
    }

    static async readJson(req) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > 64 * 1024) throw Object.assign(new Error("Anfrage zu groß."), { status: 413 });
            chunks.push(chunk);
        }
        try {
            return JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}");
        } catch {
            throw Object.assign(new Error("Ungültige Anfrage."), { status: 400 });
        }
    }

    overview() {
        const settings = this.settings.view();
        const groups = {};
        settings.forEach(setting => {
            groups[setting.group] ??= { complete: true, any: false, hasRequired: false };
            if (setting.required) groups[setting.group].hasRequired = true;
            if (setting.required && !setting.isSet) groups[setting.group].complete = false;
            if (setting.isSet) groups[setting.group].any = true;
        });
        // Schritte ohne Pflichtfelder (z.B. Stripe) gelten erst als vollständig, wenn etwas eingetragen ist
        Object.values(groups).forEach(group => {
            if (!group.hasRequired) group.complete = group.any;
            delete group.hasRequired;
        });
        return {
            settings,
            groups,
            checklist: this.settings.checklist,
            runtime: {
                host: this.settings.env.HOST || "127.0.0.1",
                port: this.settings.env.PORT || "3000",
                node: process.version,
                payment: this.getPayment()?.config() ?? null
            }
        };
    }

    async testMail(to) {
        const address = String(to ?? "").trim();
        if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) throw Object.assign(new Error("Bitte eine gültige E-Mail-Adresse eingeben."), { status: 400 });
        const mailer = this.getMailer();
        const result = await mailer.send({
            to: address,
            subject: "Testmail - Bewerbungsmanager",
            text: "Hallo,\n\ndiese Testmail kommt aus dem Adminbereich des Bewerbungsmanagers. Der Mailversand funktioniert.\n\nBewerbungsmanager"
        });
        return result.sent
            ? { ok: true, message: `Testmail an ${address} verschickt. Bitte auch im Spam-Ordner nachsehen.` }
            : { ok: true, message: `Kein Mailserver eingestellt - die Mail wurde nur gespeichert (${result.file}).` };
    }

    /**
     * Verbindung prüfen: PayPal (Anmeldung mit Client-ID/Secret), Stripe (Kontostand lesen).
     */
    async check(target) {
        const env = this.settings.env;
        if (target === "paypal") {
            const id = env.PAYPAL_CLIENT_ID;
            const secret = env.PAYPAL_CLIENT_SECRET;
            if (!id || !secret) return { ok: false, message: "Client-ID und Secret fehlen." };
            const base = env.PAYPAL_API_BASE || (env.PAYPAL_MODE === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
            const response = await this.fetch(`${base}/v1/oauth2/token`, {
                method: "POST",
                headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
                body: "grant_type=client_credentials"
            }).catch(() => null);
            if (!response) return { ok: false, message: "PayPal ist nicht erreichbar." };
            return response.ok
                ? { ok: true, message: `Verbindung zu PayPal (${env.PAYPAL_MODE === "live" ? "Live" : "Sandbox"}) funktioniert.` }
                : { ok: false, message: `PayPal lehnt die Anmeldung ab (${response.status}) - Client-ID/Secret und Modus prüfen.` };
        }
        if (target === "stripe") {
            const key = env.STRIPE_SECRET_KEY;
            if (!key) return { ok: false, message: "Geheimer Schlüssel fehlt." };
            const base = env.STRIPE_API_BASE || "https://api.stripe.com";
            const response = await this.fetch(`${base}/v1/balance`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
            if (!response) return { ok: false, message: "Stripe ist nicht erreichbar." };
            return response.ok
                ? { ok: true, message: `Verbindung zu Stripe funktioniert (${key.startsWith("sk_live") ? "Live" : "Testmodus"}).` }
                : { ok: false, message: `Stripe lehnt den Schlüssel ab (${response.status}).` };
        }
        throw Object.assign(new Error("Unbekannte Prüfung."), { status: 400 });
    }

    /** Keys, die nur mit Neustart wirken (nicht im Adminbereich pflegbar). */
    static get restartOnly() {
        return ["HOST", "PORT"];
    }

    static get keys() {
        return SETTINGS.map(setting => setting.key);
    }
}
