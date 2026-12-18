// server/support/SupportHandler.js
import { AccessControl } from "../AccessControl.js";
import { Logger } from "../Logger.js";
import { RateLimiter } from "../RateLimiter.js";
import { MailLayout } from "../account/MailLayout.js";
import { SupportStore } from "./SupportStore.js";
import { SupportPresence } from "./SupportPresence.js";

/**
 * Support: Benutzer schreiben ihr Anliegen in der App (Footer "Support"), der Admin antwortet im Adminbereich
 * (Glocke mit Anzahl offener Anfragen), die Antwort erscheint beim Benutzer in der App (Glocke) und - wenn eine
 * E-Mail-Adresse bekannt ist (Konto oder angegeben) - zusätzlich per Mail.
 *
 * Benutzer (nur eigene Anfragen; Konto oder Browser-Kennung):
 *   GET  /api/support[?window=1]      -> { tickets, unread, supportOnline } (meldet "online", window = Fenster offen)
 *   POST /api/support                 { subject, text, email?, appVersion? }
 *   POST /api/support/reply           { id, text }
 *   POST /api/support/read            { id }
 *   POST /api/support/close|reopen    { id }
 * Admin:
 *   GET  /api/admin/support[?panel=1] -> { tickets (mit presence je Benutzer), open } (panel: Admin ist "online")
 *   GET  /api/admin/support/count     -> { open }
 * Live-Sitzung (Benutzer und Admin online, server/support/SupportPresence.js): keine Grenze für die Anzahl der
 * Nachrichten (nur eine Obergrenze je Anfrage).
 *   POST /api/admin/support/reply     { id, text }
 *   POST /api/admin/support/read|close|reopen|delete { id }
 *   POST /api/admin/support/label     { id, label: "urgent"|"unanswered"|"open"|"done" }
 */
export class SupportHandler {
    constructor({ dataDir, getMailer = () => null, accounts = null, now = Date.now, createLimiter = new RateLimiter(5, 60 * 60 * 1000, now), replyLimiter = new RateLimiter(30, 60 * 60 * 1000, now) }) {
        this.store = new SupportStore({ dataDir, now });
        this.presence = new SupportPresence({ dataDir, now });
        this.getMailer = getMailer;
        this.accounts = accounts;
        this.createLimiter = createLimiter;
        this.replyLimiter = replyLimiter;
    }

    static send(res, status, data) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(data));
    }

    static async readJson(req, maxBytes = 32 * 1024) {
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

    /** Besitzer der Anfragen: Konto, sonst Kennung des Browsers (Cookie). */
    static owner(req) {
        if (req.account?.id) return `a:${req.account.id}`;
        if (req.anonUserId) return `u:${req.anonUserId}`;
        return "";
    }

    async handle(req, res, pathname, method) {
        const admin = pathname === "/api/admin/support" || pathname.startsWith("/api/admin/support/");
        if (!admin && pathname !== "/api/support" && !pathname.startsWith("/api/support/")) return false;
        try {
            if (!AccessControl.isSameOrigin(req)) return SupportHandler.send(res, 403, { error: "Anfrage nicht erlaubt." }), true;
            if (admin) {
                if (!AccessControl.isAdmin(req)) return SupportHandler.send(res, 403, { error: "Nur für den Admin." }), true;
                SupportHandler.send(res, 200, await this.handleAdmin(req, pathname.slice("/api/admin/support".length), method));
            } else {
                SupportHandler.send(res, 200, await this.handleUser(req, pathname.slice("/api/support".length), method));
            }
        } catch (error) {
            if (!error.status) Logger.logError("SupportHandler", error);
            SupportHandler.send(res, error.status ?? 500, { error: error.status ? error.message : "Fehler beim Support." });
        }
        return true;
    }

    static query(req, name) {
        try {
            return new URL(req.url ?? "", "http://localhost").searchParams.get(name);
        } catch {
            return null;
        }
    }

    async handleUser(req, route, method) {
        const owner = SupportHandler.owner(req);
        if (!owner) throw Object.assign(new Error("Bitte Cookies erlauben oder anmelden, damit wir dir antworten können."), { status: 400 });
        if (method === "GET" && route === "") {
            const tickets = await this.store.listFor(owner);
            // Nur wer Anfragen hat, wird als "online" gemerkt
            if (tickets.length) await this.presence.touch(owner, SupportHandler.query(req, "window") === "1").catch(() => {});
            return {
                tickets, unread: tickets.filter(ticket => ticket.unread).length, accountEmail: req.account?.email ?? "",
                supportOnline: tickets.length ? await this.presence.adminOnline() : false
            };
        }
        if (method !== "POST") throw Object.assign(new Error("Nicht gefunden."), { status: 404 });
        const body = await SupportHandler.readJson(req);
        const ip = AccessControl.clientIp?.(req) ?? "";
        if (route === "") {
            if (!this.createLimiter.allow(owner) || (ip && !this.createLimiter.allow(`ip:${ip}`))) {
                throw Object.assign(new Error("Zu viele Anfragen - bitte später noch einmal versuchen."), { status: 429 });
            }
            const email = req.account?.email ? "" : body.email;
            const ticket = await this.store.create(owner, { subject: body.subject, text: body.text, email, appVersion: body.appVersion });
            this.notifyAdmin(req, ticket, true);
            return { ticket };
        }
        const id = String(body.id ?? "");
        if (route === "/reply") {
            // Live-Sitzung: Support ist gerade da - schnelles Hin und Her ohne Grenze
            const live = await this.presence.live(owner);
            if (!live && !this.replyLimiter.allow(owner)) throw Object.assign(new Error("Zu viele Nachrichten - bitte später noch einmal versuchen."), { status: 429 });
            const result = await this.store.reply(id, "user", body.text, owner, { live });
            if (!live) this.notifyAdmin(req, result.user, false);
            return { ticket: result.user };
        }
        if (route === "/read") return { ok: await this.store.markRead(id, owner) };
        if (route === "/close") return { ok: await this.store.setStatus(id, "closed", owner) };
        if (route === "/reopen") return { ok: await this.store.setStatus(id, "open", owner) };
        throw Object.assign(new Error("Nicht gefunden."), { status: 404 });
    }

    async handleAdmin(req, route, method) {
        if (method === "GET" && route === "") {
            if (SupportHandler.query(req, "panel") === "1") await this.presence.touchAdmin().catch(() => {});
            const tickets = await Promise.all((await this.store.listAdmin()).map(async ({ owner, ...ticket }) => ({ ...ticket, presence: await this.presence.of(owner) })));
            return { tickets, open: await this.store.openCount() };
        }
        if (method === "GET" && route === "/count") return { open: await this.store.openCount() };
        if (method !== "POST") throw Object.assign(new Error("Nicht gefunden."), { status: 404 });
        const body = await SupportHandler.readJson(req);
        const id = String(body.id ?? "");
        if (route === "/reply") {
            const owner = await this.store.ownerOf(id);
            const presence = await this.presence.of(owner);
            // Für den Admin gilt nur die Obergrenze je Anfrage
            const result = await this.store.reply(id, "admin", body.text, null, { live: true });
            // Benutzer ist gerade da: er sieht die Antwort sofort - keine Mail bei jedem Hin und Her
            const mailed = presence.online ? false : await this.notifyUser(req, result.ticket, String(body.text ?? "").trim());
            const { owner: hidden, ...ticket } = result.admin;
            return { ticket: { ...ticket, presence }, mailed, live: presence.online };
        }
        if (route === "/read") return { ok: await this.store.markRead(id) };
        if (route === "/close") return { ok: await this.store.setStatus(id, "closed") };
        if (route === "/reopen") return { ok: await this.store.setStatus(id, "open") };
        if (route === "/delete") return { ok: await this.store.remove(id) };
        if (route === "/label") {
            const { owner, ...ticket } = await this.store.setLabel(id, String(body.label ?? ""));
            return { ticket: { ...ticket, presence: await this.presence.of(owner) } };
        }
        throw Object.assign(new Error("Nicht gefunden."), { status: 404 });
    }

    /** Admin per Mail benachrichtigen (an MAIL_REPLY_TO bzw. LEGAL_EMAIL) - ohne den Text der Anfrage. */
    notifyAdmin(req, ticket, isNew) {
        const to = String(process.env.SUPPORT_NOTIFY_EMAIL || process.env.MAIL_REPLY_TO || process.env.LEGAL_EMAIL || "").trim();
        const mailer = this.getMailer();
        if (!to || !mailer) return;
        const origin = AccessControl.appOrigin(req).origin;
        mailer.send({
            to,
            subject: `${isNew ? "Neue Support-Anfrage" : "Neue Nachricht im Support"}: ${ticket.subject} - Bewerbungsmanager`,
            ...MailLayout.compose({
                origin,
                audience: "owner",
                lines: [
                    isNew ? `Es ist eine neue Support-Anfrage eingegangen: "${ticket.subject}".` : `In der Anfrage "${ticket.subject}" hat der Benutzer geantwortet.`,
                    `Beantworten im Adminbereich (Glocke oben rechts): ${origin}/admin/`
                ]
            })
        }).catch(error => Logger.logError("SupportHandler.notifyAdmin", error));
    }

    /** Benutzer per Mail über die Antwort informieren (Konto-Adresse bzw. angegebene Adresse). */
    async notifyUser(req, ticket, text) {
        const mailer = this.getMailer();
        let to = ticket.email || "";
        if (!to && ticket.owner.startsWith("a:") && this.accounts) {
            try {
                to = (await this.accounts.get(ticket.owner.slice(2)))?.email ?? "";
            } catch {
                to = "";
            }
        }
        if (!to || !mailer) return false;
        const origin = AccessControl.appOrigin(req).origin;
        try {
            await mailer.send({
                to,
                subject: `Antwort auf Ihre Anfrage: ${ticket.subject} - Bewerbungsmanager`,
                ...MailLayout.compose({
                    origin,
                    lines: [
                        `wir haben auf Ihre Anfrage "${ticket.subject}" geantwortet:`,
                        ...text.split("\n"),
                        `Sie können direkt in der App antworten (Glocke oben bzw. "Support" unten): ${origin}/`
                    ]
                })
            });
            return true;
        } catch (error) {
            Logger.logError("SupportHandler.notifyUser", error);
            return false;
        }
    }
}
