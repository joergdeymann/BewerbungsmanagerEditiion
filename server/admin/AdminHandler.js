// server/admin/AdminHandler.js
import { AccessControl } from "../AccessControl.js";
import { SETTINGS } from "./SettingsDefinitions.js";
import { MailLayout } from "../account/MailLayout.js";
import { MailLog } from "../account/Mailer.js";
import dns from "node:dns/promises";
import { PaymentModule } from "../../payment/server/PaymentModule.js";
import { ServerVersion } from "../ServerVersion.js";
import { AppVersion } from "../../js/constants/AppVersion.js";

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
        // Server neu starten (Plesk/Passenger: tmp/restart.txt, dann Prozess beenden) - server.js
        this.restart = options.restart ?? null;
        this.restartPlanner = options.restartPlanner ?? null;
        this.improvements = options.improvements ?? null;
        this.samples = options.samples ?? null;
        this.fillSamples = options.fillSamples ?? null;
        // Adminbereich → KI (Kosten je Anfrage, Aufladungen bei Mistral, Abfrage bei Mistral) - server/ai/AiAdmin.js
        this.ai = options.ai ?? null;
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
            documentsCrypto: this.documentsCrypto ? this.documentsCrypto() : null,
            version: await ServerVersion.status(AppVersion.VERSION)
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
            // Schlüssel für vertrauliche Werte (server/SecretBox.js): Stand, Sicherung, Wiederherstellung
            if (route === "GET /secrets") return send(200, this.settings.secretsState());
            if (route === "GET /secrets/key") {
                const key = this.settings.box.exportKey();
                res.writeHead(200, {
                    "Content-Type": "text/plain; charset=utf-8",
                    "Content-Disposition": `attachment; filename="bewerbungsmanager-secrets-key-${this.settings.box.fingerprint()}.txt"`,
                    "Cache-Control": "no-store",
                    "X-Content-Type-Options": "nosniff"
                });
                res.end(`${key}\n`);
                return true;
            }
            if (route === "GET /mail-log") return send(200, { entries: await MailLog.read() });
            if (route === "POST /cron-run" && this.cronRun) return send(200, await this.cronRun());
            if (route === "GET /einvoice-check") return send(200, this.getPayment().eInvoiceCheck());
            if (this.ai && (route === "GET /ai" || route === "GET /ai/mistral" || route === "GET /ai/fill")) return send(200, await this.ai.handle(route));
            if (route === "GET /improvements") return send(200, this.improvements ? await this.improvements.list() : { boards: [], items: [] });
            // Beispielseiten der Jobbörsen (beim eigenen Import gesammelt, server/admin/SampleStore.js)
            // KI-Ergänzungen (ohne Konto) - Liste und einzelne Datei
            if (this.fillSamples && route === "GET /ai-fill-samples") return send(200, await this.fillSamples.list());
            if (this.fillSamples && route === "GET /ai-fill-samples/file") {
                const sample = await this.fillSamples.read(new URL(req.url, "http://localhost").searchParams.get("name")).catch(() => null);
                return sample ? send(200, sample) : send(404, { error: "Nicht gefunden." });
            }
            if (this.samples && route === "GET /jobboard-samples/state") return send(200, { enabled: await this.samples.enabled() });
            if (this.samples && route === "GET /jobboard-samples") return send(200, { samples: await this.samples.list(), ...(await this.samples.state()) });
            if (this.samples && route === "GET /jobboard-samples/file") {
                const params = new URL(req.url, "http://localhost").searchParams;
                const content = await this.samples.file(params.get("board"), params.get("name"));
                res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Disposition": `attachment; filename="${params.get("name")}.html"`, "Content-Security-Policy": "sandbox", "Cache-Control": "no-store" });
                res.end(content);
                return true;
            }
            if (this.samples && route === "GET /jobboard-samples/zip") {
                const zip = await this.samples.zip();
                res.writeHead(200, { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="jobboard-beispiele.zip"', "Cache-Control": "no-store" });
                res.end(zip);
                return true;
            }
            if (this.samples && route === "POST /jobboard-samples") {
                if (!AccessControl.isSameOrigin(req)) return send(403, { error: "Anfrage nicht erlaubt." });
                if (!(await this.samples.enabled())) return send(200, { ok: false, disabled: true });
                return send(200, { ok: true, ...(await this.samples.save(await AdminHandler.readJson(req, 4 * 1024 * 1024))) });
            }
            if (route === "GET /restart-plan") {
                return send(200, this.restartPlanner ? await this.restartPlanner.status() : { plan: null, news: [], accounts: 0 });
            }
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
            if (route === "POST /restart") {
                // Geplant: Zeitpunkt, Hinweis in der App, Mail an alle Kunden (server/RestartPlanner.js); sonst sofort
                // (mit Hinweis nach dem Vorlauf, ohne Hinweis sofort)
                if (body?.mode === "plan") {
                    if (!this.restartPlanner) return send(400, { error: "Planen ist hier nicht möglich." });
                    const plan = await this.restartPlanner.schedule(body, AccessControl.appOrigin(req).origin);
                    return send(200, { ok: true, plan, ...(await this.restartPlanner.status()) });
                }
                // Sofort mit Hinweis: erst nach dem Vorlauf neu starten, damit alle ihre Eingaben abschließen können
                if (body?.warn && this.restartPlanner) {
                    const plan = await this.restartPlanner.soon(body);
                    return send(200, { ok: true, plan, ...(await this.restartPlanner.status()) });
                }
                if (!this.restart) return send(400, { error: "Neustart ist hier nicht möglich." });
                return send(200, await this.restart());
            }
            if (route === "POST /restart-deploy") {
                // Was nach einem Push (Git-Bereitstellung) passiert: now | warn (mit Vorlauf) | off
                if (!this.restartPlanner) return send(400, { error: "Hier nicht möglich." });
                await this.restartPlanner.setDeploy(body);
                return send(200, { ok: true, ...(await this.restartPlanner.status()) });
            }
            if (this.samples && route === "POST /jobboard-samples/state") {
                if ("enabled" in body) await this.samples.setEnabled(body.enabled);
                if ("uploadEnabled" in body) await this.samples.setUploadEnabled(body.uploadEnabled);
                return send(200, await this.samples.state());
            }
            // Noch nicht übertragene Seiten ins Testdaten-Repository (TestdataUploader)
            if (this.samples && route === "POST /jobboard-samples/upload-pending") return send(200, await this.samples.uploadPending());
            if (this.samples && route === "POST /jobboard-samples/delete") {
                await this.samples.remove(String(body.board ?? ""), String(body.name ?? ""), { remote: true });
                return send(200, { ok: true });
            }
            if (route === "POST /restart-cancel") {
                if (this.restartPlanner) await this.restartPlanner.cancel();
                return send(200, { ok: true, ...(this.restartPlanner ? await this.restartPlanner.status() : {}) });
            }
            if (route === "POST /secrets/restore") return send(200, await this.settings.restoreKey(String(body.key ?? "")));
            if (route === "POST /secrets/drop-unreadable") return send(200, await this.settings.dropUnreadable());
            if (route === "POST /test-mail") return send(200, await this.testMail(body.to));
            if (route === "POST /mail-dns") return send(200, await this.mailDns());
            if (route === "POST /check") return send(200, await this.check(body.target));
            if (this.ai && route.startsWith("POST /ai/")) {
                const result = await this.ai.handle(route, body);
                if (result) return send(200, result);
            }
            return send(404, { error: "Unbekannte Anfrage." });
        } catch (error) {
            return send(error.status ?? 500, { error: error.message || "Fehler." });
        }
    }

    static async readJson(req, maxBytes = 64 * 1024) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > maxBytes) throw Object.assign(new Error("Anfrage zu groß."), { status: 413 });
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

    /**
     * Prüft die DNS-Einträge der Absender-Domain, die über "Posteingang oder Spam" entscheiden:
     * SPF (TXT v=spf1), DKIM (key1/key2 bei netcup-Webhosting, default bei Plesk), DMARC (_dmarc TXT).
     * WEB.DE verlangt DKIM, SPF allein reicht nicht.
     * @param {Function} [resolveTxt] DNS-Abfrage (Tests).
     */
    async mailDns(resolveTxt = name => dns.resolveTxt(name)) {
        const from = String(process.env.SMTP_FROM || process.env.SMTP_USER || "").trim();
        const address = (/<([^>]+)>/.exec(from)?.[1] ?? from).trim();
        const domain = address.split("@")[1]?.toLowerCase();
        if (!domain) throw Object.assign(new Error("Bitte zuerst den Absender (SMTP_FROM) eintragen."), { status: 400 });
        const lookup = async name => {
            try {
                const records = await Promise.race([
                    resolveTxt(name),
                    new Promise((_, reject) => setTimeout(() => reject(new Error("Zeitüberschreitung")), 5000))
                ]);
                return records.map(parts => parts.join(""));
            } catch {
                return [];
            }
        };
        const spf = (await lookup(domain)).find(record => /^v=spf1\b/i.test(record)) ?? null;
        const dkim = [];
        for (const selector of ["key1", "key2", "default"]) {
            if ((await lookup(`${selector}._domainkey.${domain}`)).some(record => /(^|;)\s*p=[A-Za-z0-9+/]/.test(record) || /v=DKIM1/i.test(record))) dkim.push(selector);
        }
        const dmarc = (await lookup(`_dmarc.${domain}`)).find(record => /^v=DMARC1/i.test(record)) ?? null;
        const user = String(process.env.SMTP_USER ?? "").split("@")[1]?.toLowerCase();
        const lines = [`Absender-Domain: ${domain}`];
        lines.push(spf ? `✓ SPF vorhanden: ${spf}` : "✗ SPF fehlt - TXT-Eintrag für die Domain anlegen (netcup-Webhosting: v=spf1 mx a include:_spf.webhosting.systems ~all).");
        lines.push(dkim.length ? `✓ DKIM-Schlüssel gefunden (${dkim.join(", ")})` : "✗ DKIM fehlt - WEB.DE verlangt DKIM. netcup-Webhosting: CNAME key1._domainkey -> key1._domainkey.webhosting.systems und key2._domainkey -> key2._domainkey.webhosting.systems; in Plesk unter E-Mail -> Mail-Einstellungen DKIM einschalten.");
        lines.push(dmarc ? `✓ DMARC vorhanden: ${dmarc}` : "✗ DMARC fehlt - TXT-Eintrag _dmarc anlegen, z.B. v=DMARC1; p=none; rua=mailto:dmarc@" + domain + " (Adresse für die Berichte frei wählbar, muss existieren)");
        if (user && user !== domain) lines.push(`✗ Absender (${domain}) und Postfach (${user}) haben verschiedene Domains - der Absender sollte die Adresse des Postfachs sein.`);
        lines.push("Ob die Signatur wirklich passt, zeigt eine empfangene Mail: bei WEB.DE \"Quelltext anzeigen\" -> dkim=pass, spf=pass, dmarc=pass.");
        const ok = Boolean(spf && dkim.length && dmarc) && !(user && user !== domain);
        return { ok, spf, dkim, dmarc, domain, message: lines.join("\n") };
    }

    async testMail(to) {
        const address = String(to ?? "").trim();
        if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) throw Object.assign(new Error("Bitte eine gültige E-Mail-Adresse eingeben."), { status: 400 });
        const mailer = this.getMailer();
        const result = await mailer.send({
            to: address,
            subject: "Testmail - Bewerbungsmanager",
            // So sehen die Mails an Kunden aus (Anrede, Unterschrift, Fußzeile, HTML)
            ...MailLayout.compose({ lines: [
                "diese Testmail kommt aus dem Adminbereich des Bewerbungsmanagers. Der Mailversand funktioniert.",
                "",
                "So sehen auch die Mails an Ihre Kunden aus: Anrede, Grußformel, Unterschrift und Ihre Anbieterangaben unten."
            ] })
        });
        return result.sent
            ? { ok: true, message: `Testmail an ${address} verschickt. Bitte auch im Spam-Ordner nachsehen.` }
            : { ok: true, message: `Kein Mailserver eingestellt - die Mail wurde nur gespeichert (${result.file}).` };
    }

    /**
     * Verbindung prüfen: PayPal (Anmeldung mit Client-ID/Secret), Stripe (Kontostand lesen).
     */
    /**
     * Verbindung zu PayPal bzw. Stripe prüfen - beide Sätze Zugangsdaten (Test und Live), der aktive ist markiert.
     */
    async check(target) {
        if (target === "testdata") {
            const uploader = this.samples?.uploader;
            return uploader ? await uploader.check() : { ok: false, message: "Nicht verfügbar." };
        }
        const env = this.settings.env;
        const { paypalModes, stripeModes, paypal, stripe } = PaymentModule.providerConfig(env);
        if (target === "paypal") {
            const lines = [];
            let activeOk = false;
            for (const [mode, config] of Object.entries(paypalModes)) {
                const name = mode === "live" ? "Live" : "Sandbox";
                const active = mode === paypal.mode ? " (aktiv)" : "";
                if (!config.clientId || !config.secret) {
                    lines.push(`${name}${active}: nicht eingetragen`);
                    continue;
                }
                const base = env.PAYPAL_API_BASE || (mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
                const response = await this.fetch(`${base}/v1/oauth2/token`, {
                    method: "POST",
                    headers: { Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
                    body: "grant_type=client_credentials"
                }).catch(() => null);
                const ok = Boolean(response?.ok);
                if (active && ok) activeOk = true;
                lines.push(`${ok ? "✓" : "✗"} ${name}${active}: ${!response ? "PayPal ist nicht erreichbar" : ok ? "Verbindung funktioniert" : `Anmeldung abgelehnt (${response.status}) - Client-ID/Secret prüfen`}`);
            }
            return { ok: activeOk, message: lines.join("\n") };
        }
        if (target === "stripe") {
            const lines = [];
            let activeOk = false;
            for (const [mode, config] of Object.entries(stripeModes)) {
                const name = mode === "live" ? "Live" : "Test";
                const active = mode === stripe.mode ? " (aktiv)" : "";
                if (!config.secretKey) {
                    lines.push(`${name}${active}: nicht eingetragen${active ? " - Kreditkarte läuft dann über PayPal" : ""}`);
                    continue;
                }
                const wrongKind = mode === "live" ? !/^(sk|rk)_live_/.test(config.secretKey) : /^(sk|rk)_live_/.test(config.secretKey);
                const base = env.STRIPE_API_BASE || "https://api.stripe.com";
                const response = await this.fetch(`${base}/v1/balance`, { headers: { Authorization: `Bearer ${config.secretKey}` } }).catch(() => null);
                const ok = Boolean(response?.ok) && !wrongKind;
                if (active && ok) activeOk = true;
                lines.push(`${ok ? "✓" : "✗"} ${name}${active}: ${wrongKind ? `das ist kein ${name}-Schlüssel (${mode === "live" ? "sk_live_..." : "sk_test_..."} erwartet)` : !response ? "Stripe ist nicht erreichbar" : response.ok ? "Verbindung funktioniert" : `Schlüssel abgelehnt (${response.status})`}`);
            }
            return { ok: activeOk, message: lines.join("\n") };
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
