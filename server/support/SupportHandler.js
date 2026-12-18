// server/support/SupportHandler.js
import { AccessControl } from "../AccessControl.js";
import { Logger } from "../Logger.js";
import { RateLimiter } from "../RateLimiter.js";
import { MailLayout } from "../account/MailLayout.js";
import { MailPreferences } from "../account/MailPreferences.js";
import { SupportStore } from "./SupportStore.js";
import { SupportPresence } from "./SupportPresence.js";
import { SupportModerators } from "./SupportModerators.js";

/**
 * Support: Benutzer schreiben ihr Anliegen in der App (Footer "Support"), der Support (Admin und Moderatoren)
 * antwortet - der Admin im Adminbereich, Moderatoren in der App unter #/moderation. Die Antwort erscheint beim
 * Benutzer in der App (Glocke) und - wenn eine E-Mail-Adresse bekannt ist und er nicht abbestellt hat (Art
 * "support", MailPreferences) und nicht gerade online ist - zusätzlich per Mail mit Abbestell-Link.
 *
 * Benutzer (nur eigene Anfragen; Konto oder Browser-Kennung):
 *   GET  /api/support[?window=1]      -> { tickets, unread, supportOnline, moderator } (meldet "online")
 *   POST /api/support                 { subject, text, email?, appVersion? }
 *   POST /api/support/reply           { id, text }
 *   POST /api/support/read|close|reopen { id }
 * Support (Admin: /api/admin/support, Moderator: /api/moderator/support - gleiche Routen):
 *   GET  ""[?panel=1&open=<id>]       -> { tickets (mit presence, viewers), open, staff }
 *   GET  /count                       -> { open }
 *   POST /reply { id, text }, /read|close|reopen { id }, /label { id, label }
 *   nur Admin: POST /delete { id }; GET /moderators; POST /moderators/add { email, name }, /moderators/remove { accountId }
 * Moderator selbst: GET /api/moderator/me, POST /api/moderator/accept|leave, POST /api/moderator/notify { enabled }
 * Live-Sitzung (Benutzer und Support online, server/support/SupportPresence.js): keine Grenze für die Anzahl der
 * Nachrichten (nur eine Obergrenze je Anfrage), keine Benachrichtigungs-Mails.
 */
export class SupportHandler {
    static MAIL_TOPIC = "support";

    constructor({ dataDir, getMailer = () => null, accounts = null, now = Date.now, createLimiter = new RateLimiter(5, 60 * 60 * 1000, now), replyLimiter = new RateLimiter(30, 60 * 60 * 1000, now) }) {
        this.store = new SupportStore({ dataDir, now });
        this.presence = new SupportPresence({ dataDir, now });
        this.moderators = new SupportModerators({ dataDir, now });
        this.getMailer = getMailer;
        this.accounts = accounts;
        this.createLimiter = createLimiter;
        this.replyLimiter = replyLimiter;
    }

    static send(res, status, data) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(data));
    }

    static fail(status, message) {
        return Object.assign(new Error(message), { status });
    }

    static async readJson(req, maxBytes = 32 * 1024) {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > maxBytes) throw SupportHandler.fail(413, "Anfrage zu groß.");
            chunks.push(chunk);
        }
        try {
            return JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}");
        } catch {
            throw SupportHandler.fail(400, "Ungültige Anfrage.");
        }
    }

    /** Besitzer der Anfragen: Konto, sonst Kennung des Browsers (Cookie). */
    static owner(req) {
        if (req.account?.id) return `a:${req.account.id}`;
        if (req.anonUserId) return `u:${req.anonUserId}`;
        return "";
    }

    static query(req, name) {
        try {
            return new URL(req.url ?? "", "http://localhost").searchParams.get(name);
        } catch {
            return null;
        }
    }

    /** Zweiter Faktor am Konto (Passkey oder Code-App) - Pflicht für Moderatoren. */
    static secured(account) {
        return Boolean((account?.passkeys?.length ?? 0) > 0 || account?.totp);
    }

    async handle(req, res, pathname, method) {
        const area = pathname === "/api/support" || pathname.startsWith("/api/support/") ? "user"
            : pathname === "/api/admin/support" || pathname.startsWith("/api/admin/support/") ? "admin"
                : pathname === "/api/moderator" || pathname.startsWith("/api/moderator/") ? "moderator" : null;
        if (!area) return false;
        try {
            if (!AccessControl.isSameOrigin(req)) throw SupportHandler.fail(403, "Anfrage nicht erlaubt.");
            let result;
            if (area === "user") {
                result = await this.handleUser(req, pathname.slice("/api/support".length), method);
            } else if (area === "admin") {
                if (!AccessControl.isAdmin(req)) throw SupportHandler.fail(403, "Nur für den Admin.");
                result = await this.handleStaff(req, pathname.slice("/api/admin/support".length), method, { id: "admin", name: "Admin", admin: true });
            } else {
                result = await this.handleModerator(req, pathname.slice("/api/moderator".length), method);
            }
            SupportHandler.send(res, 200, result);
        } catch (error) {
            if (!error.status) Logger.logError("SupportHandler", error);
            SupportHandler.send(res, error.status ?? 500, { error: error.status ? error.message : "Fehler beim Support." });
        }
        return true;
    }

    // ---------- Benutzer ----------

    async handleUser(req, route, method) {
        const owner = SupportHandler.owner(req);
        if (!owner) throw SupportHandler.fail(400, "Bitte Cookies erlauben oder anmelden, damit wir dir antworten können.");
        if (method === "GET" && route === "") {
            const tickets = await this.store.listFor(owner);
            // Nur wer Anfragen hat, wird als "online" gemerkt
            if (tickets.length) await this.presence.touch(owner, SupportHandler.query(req, "window") === "1").catch(() => {});
            return {
                tickets, unread: tickets.filter(ticket => ticket.unread).length, accountEmail: req.account?.email ?? "",
                mailOff: req.account ? !MailPreferences.wants(req.account, SupportHandler.MAIL_TOPIC) : undefined,
                supportOnline: tickets.length ? await this.presence.adminOnline() : false,
                moderator: await this.moderatorState(req.account)
            };
        }
        if (method !== "POST") throw SupportHandler.fail(404, "Nicht gefunden.");
        const body = await SupportHandler.readJson(req);
        const ip = AccessControl.clientIp?.(req) ?? "";
        if (route === "") {
            if (!this.createLimiter.allow(owner) || (ip && !this.createLimiter.allow(`ip:${ip}`))) {
                throw SupportHandler.fail(429, "Zu viele Anfragen - bitte später noch einmal versuchen.");
            }
            const email = req.account?.email ? "" : body.email;
            const ticket = await this.store.create(owner, { subject: body.subject, text: body.text, email, appVersion: body.appVersion });
            this.notifyStaff(req, ticket, true);
            return { ticket };
        }
        const id = String(body.id ?? "");
        if (route === "/reply") {
            // Live-Sitzung: Support ist gerade da - schnelles Hin und Her ohne Grenze
            const live = await this.presence.live(owner);
            if (!live && !this.replyLimiter.allow(owner)) throw SupportHandler.fail(429, "Zu viele Nachrichten - bitte später noch einmal versuchen.");
            const result = await this.store.reply(id, "user", body.text, owner, { live });
            if (!live) this.notifyStaff(req, result.user, false);
            return { ticket: result.user };
        }
        if (route === "/read") return { ok: await this.store.markRead(id, owner) };
        if (route === "/close") return { ok: await this.store.setStatus(id, "closed", owner) };
        if (route === "/reopen") return { ok: await this.store.setStatus(id, "open", owner) };
        throw SupportHandler.fail(404, "Nicht gefunden.");
    }

    // ---------- Moderator ----------

    /** Stand für die App: null (kein Moderator) oder { invited, accepted, secured, open }. */
    async moderatorState(account) {
        if (!account) return null;
        const entry = await this.moderators.get(account.id);
        if (!entry) return null;
        const accepted = Boolean(entry.acceptedAt);
        const secured = SupportHandler.secured(account);
        return { name: entry.name, invited: true, accepted, secured, notify: entry.notify !== false, open: accepted && secured ? await this.store.openCount() : 0 };
    }

    async handleModerator(req, route, method) {
        const account = req.account;
        if (!account) throw SupportHandler.fail(401, "Bitte anmelden.");
        const entry = await this.moderators.get(account.id);
        if (!entry) throw SupportHandler.fail(403, "Du bist kein Moderator.");
        if (method === "GET" && route === "/me") return { moderator: await this.moderatorState(account) };
        if (method === "POST" && route === "/accept") {
            await SupportHandler.readJson(req);
            await this.moderators.accept(account.id);
            return { moderator: await this.moderatorState(account) };
        }
        if (method === "POST" && route === "/leave") {
            await SupportHandler.readJson(req);
            await this.moderators.remove(account.id);
            return { moderator: null };
        }
        if (method === "POST" && route === "/notify") {
            const body = await SupportHandler.readJson(req);
            await this.moderators.setNotify(account.id, body.enabled);
            return { moderator: await this.moderatorState(account) };
        }
        if (!entry.acceptedAt) throw SupportHandler.fail(403, "Bitte zuerst die Moderator-Rolle annehmen.");
        if (!SupportHandler.secured(account)) throw SupportHandler.fail(403, "Für die Moderation brauchst du einen Passkey oder die Code-App an deinem Konto (Mein Konto → Anmeldung).");
        if (route === "/support" || route.startsWith("/support/")) {
            return this.handleStaff(req, route.slice("/support".length), method, { id: account.id, name: entry.name, admin: false });
        }
        throw SupportHandler.fail(404, "Nicht gefunden.");
    }

    // ---------- Support (Admin und Moderatoren) ----------

    /** Ansicht für den Support; Moderatoren ohne E-Mail-Adresse des Kunden. */
    async staffView({ owner, ...ticket }, staff, online) {
        const view = { ...ticket, presence: await this.presence.of(owner), viewers: online.filter(item => item.ticket === ticket.id && item.id !== staff.id).map(item => item.name) };
        if (!staff.admin) {
            view.hasEmail = Boolean(ticket.email);
            view.email = "";
        }
        return view;
    }

    async handleStaff(req, route, method, staff) {
        if (method === "GET" && route === "") {
            if (SupportHandler.query(req, "panel") === "1") await this.presence.touchStaff(staff, SupportHandler.query(req, "open") ?? "").catch(() => {});
            const online = await this.presence.staffOnline();
            const tickets = await Promise.all((await this.store.listAdmin()).map(ticket => this.staffView(ticket, staff, online)));
            return { tickets, open: await this.store.openCount(), staff: online.map(item => item.name), admin: staff.admin, me: staff.name, meId: staff.id };
        }
        if (method === "GET" && route === "/count") return { open: await this.store.openCount() };
        if (staff.admin && method === "GET" && route === "/moderators") return { moderators: await this.moderatorList() };
        if (method !== "POST") throw SupportHandler.fail(404, "Nicht gefunden.");
        const body = await SupportHandler.readJson(req);
        const id = String(body.id ?? "");
        const online = await this.presence.staffOnline();
        if (route === "/reply") {
            const owner = await this.store.ownerOf(id);
            const presence = await this.presence.of(owner);
            // Für den Support gilt nur die Obergrenze je Anfrage
            const result = await this.store.reply(id, "admin", body.text, null, { live: true, by: { id: staff.id, name: staff.name } });
            if (!staff.admin) await this.moderators.counted(staff.id).catch(() => {});
            // Benutzer ist gerade da: er sieht die Antwort sofort - keine Mail bei jedem Hin und Her
            const mailed = presence.online ? false : await this.notifyUser(req, result.ticket, String(body.text ?? "").trim());
            return { ticket: await this.staffView(result.admin, staff, online), mailed, live: presence.online };
        }
        if (route === "/read") return { ok: await this.store.markRead(id) };
        if (route === "/close") return { ok: await this.store.setStatus(id, "closed") };
        if (route === "/reopen") return { ok: await this.store.setStatus(id, "open") };
        if (route === "/label") return { ticket: await this.staffView(await this.store.setLabel(id, String(body.label ?? "")), staff, online) };
        if (!staff.admin) throw SupportHandler.fail(403, "Nur für den Admin.");
        if (route === "/delete") return { ok: await this.store.remove(id) };
        if (route === "/moderators/add") return { moderators: await this.addModerator(req, body) };
        if (route === "/moderators/remove") {
            await this.moderators.remove(String(body.accountId ?? ""));
            return { moderators: await this.moderatorList() };
        }
        throw SupportHandler.fail(404, "Nicht gefunden.");
    }

    async moderatorList() {
        const list = await this.moderators.list();
        return Promise.all(list.map(async entry => {
            const account = this.accounts ? await this.accounts.get(entry.accountId).catch(() => null) : null;
            return { ...entry, exists: Boolean(account), secured: SupportHandler.secured(account) };
        }));
    }

    async addModerator(req, body) {
        const email = SupportStore.email(body.email);
        if (!email) throw SupportHandler.fail(400, "Bitte die E-Mail-Adresse des Kontos eingeben.");
        const account = this.accounts ? await this.accounts.findByEmail(email).catch(() => null) : null;
        if (!account) throw SupportHandler.fail(404, "Zu dieser E-Mail-Adresse gibt es kein Konto. Die Person muss sich zuerst in der App ein Konto anlegen.");
        const entry = await this.moderators.add(account, body.name);
        const mailer = this.getMailer();
        if (mailer) {
            const origin = AccessControl.appOrigin(req).origin;
            mailer.send({
                to: account.email,
                subject: "Einladung als Moderator - Bewerbungsmanager",
                ...MailLayout.compose({
                    origin,
                    lines: [
                        `Sie wurden eingeladen, als Moderator ("${entry.name}") auf Support-Anfragen im Bewerbungsmanager zu antworten.`,
                        "Wenn Sie das möchten, melden Sie sich in der App an und nehmen die Einladung unter Moderation an. Dafür brauchen Sie einen Passkey oder die Code-App an Ihrem Konto.",
                        `[Zur Moderation](${origin}/#/moderation)`,
                        "Wenn Sie das nicht möchten, können Sie diese Mail einfach ignorieren oder die Einladung dort ablehnen."
                    ]
                })
            }).catch(error => Logger.logError("SupportHandler.invite", error));
        }
        return this.moderatorList();
    }

    // ---------- Mails ----------

    /**
     * Support benachrichtigen (Betreiber: SUPPORT_NOTIFY_EMAIL / MAIL_REPLY_TO / LEGAL_EMAIL, dazu Moderatoren mit
     * eingeschalteter Benachrichtigung) - ohne den Text der Anfrage. Nicht, wenn gerade jemand vom Support da ist.
     */
    async notifyStaff(req, ticket, isNew) {
        try {
            if (await this.presence.adminOnline()) return;
            const mailer = this.getMailer();
            if (!mailer) return;
            const operator = String(process.env.SUPPORT_NOTIFY_EMAIL || process.env.MAIL_REPLY_TO || process.env.LEGAL_EMAIL || "").trim();
            const moderators = [];
            for (const entry of await this.moderators.list()) {
                if (!entry.acceptedAt || entry.notify === false) continue;
                const account = this.accounts ? await this.accounts.get(entry.accountId).catch(() => null) : null;
                if (account?.email && SupportHandler.secured(account)) moderators.push(account.email);
            }
            const origin = AccessControl.appOrigin(req).origin;
            const lines = [isNew ? `Es ist eine neue Support-Anfrage eingegangen: "${ticket.subject}".` : `In der Anfrage "${ticket.subject}" hat der Benutzer geantwortet.`];
            const subject = `${isNew ? "Neue Support-Anfrage" : "Neue Nachricht im Support"}: ${ticket.subject} - Bewerbungsmanager`;
            if (operator) {
                await mailer.send({ to: operator, subject, ...MailLayout.compose({ origin, audience: "owner", lines: [...lines, `Beantworten im Adminbereich (Glocke oben rechts): ${origin}/admin/`] }) });
            }
            for (const to of [...new Set(moderators)].filter(address => address !== operator)) {
                await mailer.send({ to, subject, ...MailLayout.compose({ origin, audience: "owner", lines: [...lines, `Beantworten unter Moderation: ${origin}/#/moderation`, "Diese Mails abschalten: unter Moderation \"Mail bei neuen Anfragen\"."] }) });
            }
        } catch (error) {
            Logger.logError("SupportHandler.notifyStaff", error);
        }
    }

    /** Benutzer per Mail über die Antwort informieren (Konto-Adresse bzw. angegebene Adresse), abbestellbar. */
    async notifyUser(req, ticket, text) {
        const mailer = this.getMailer();
        if (!mailer) return false;
        const origin = AccessControl.appOrigin(req).origin;
        let to = "";
        let key = "";
        if (ticket.owner.startsWith("a:")) {
            const account = this.accounts ? await this.accounts.get(ticket.owner.slice(2)).catch(() => null) : null;
            if (!account?.email || !MailPreferences.wants(account, SupportHandler.MAIL_TOPIC)) return false;
            to = account.email;
            key = await MailPreferences.key(this.accounts, account).catch(() => "");
        } else {
            if (!ticket.email || ticket.mailOff || !ticket.mailKey) return false;
            to = ticket.email;
            key = `${ticket.id}.${ticket.mailKey}`;
        }
        const links = key ? MailPreferences.links(origin, SupportHandler.MAIL_TOPIC, key) : null;
        try {
            await mailer.send({
                to,
                subject: `Antwort auf Ihre Anfrage: ${ticket.subject} - Bewerbungsmanager`,
                ...MailLayout.compose({
                    origin,
                    lines: [
                        `wir haben auf Ihre Anfrage "${ticket.subject}" geantwortet:`,
                        ...text.split("\n"),
                        "",
                        `Sie können direkt in der App antworten (Glocke oben bzw. "Support" unten): ${origin}/`,
                        "",
                        "Sie möchten bei Antworten des Supports keine E-Mail mehr bekommen? Die Antworten sehen Sie weiterhin in der App. Abbestellen geht mit einem Klick:",
                        `[Abbestellen](${links?.page || `${origin}/#/konto`})`
                    ]
                }),
                unsubscribe: links?.oneClick
            });
            return true;
        } catch (error) {
            Logger.logError("SupportHandler.notifyUser", error);
            return false;
        }
    }

    /**
     * Abbestellen ohne Konto (Schlüssel einer Anfrage) - für AccountHandler (#/abbestellen und One-Click).
     * @returns {Promise<object|null>} wie AccountHandler.unsubscribe, null wenn der Schlüssel nicht passt.
     */
    async unsubscribe(topic, key, action) {
        if (topic !== SupportHandler.MAIL_TOPIC) return null;
        const ticket = await this.store.byMailKey(key);
        if (!ticket) return null;
        if (action === "off" || action === "on") await this.store.setMailOff(ticket.id, action === "off");
        const current = await this.store.byMailKey(key);
        return { email: MailPreferences.mask(current.email), topic: MailPreferences.topic(topic), enabled: !current.mailOff };
    }
}
