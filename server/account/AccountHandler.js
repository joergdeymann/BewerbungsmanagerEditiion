// server/account/AccountHandler.js
import crypto from "node:crypto";
import path from "node:path";
import { AccountConstants } from "./AccountConstants.js";
import { AccountStore } from "./AccountStore.js";
import { SessionStore } from "./SessionStore.js";
import { SyncStore } from "./SyncStore.js";
import { JsonFileStore } from "./JsonFileStore.js";
import { LoginState } from "./LoginState.js";
import { Mailer } from "./Mailer.js";
import { SecretBox } from "../SecretBox.js";
import { Totp } from "./Totp.js";
import { WebAuthn, WebAuthnError } from "./WebAuthn.js";
import { AccessControl } from "../AccessControl.js";
import { Cookies } from "../Cookies.js";
import { RateLimiter } from "../RateLimiter.js";
import { AiCredit } from "../ai/AiCredit.js";
import { Logger } from "../Logger.js";
import { MailLayout } from "./MailLayout.js";
import { MailPreferences } from "./MailPreferences.js";

/**
 * Anmeldung und Abgleich (Routen /api/account/... und /api/sync).
 *
 * Ablauf:
 * 1. E-Mail eingeben -> Link per Mail (bestätigt die Adresse, legt beim ersten Mal das Konto an).
 * 2. Link öffnen -> angefangene Anmeldung ("pending"):
 *    - Konto ohne zweiten Faktor: einrichten (Passkey, sonst Code-App) -> Wiederherstellungscodes -> angemeldet.
 *    - Konto mit zweitem Faktor: Passkey, Code aus der App oder Wiederherstellungscode -> angemeldet.
 * Schnell-Anmeldung: nur Passkey (ohne E-Mail), der Passkey ist selbst zweistufig (Gerät + PIN/Fingerabdruck).
 * Zugang verloren: nach dem Link "Zugang wiederherstellen" anfordern -> nach 72 Stunden setzt ein neuer Link
 * den zweiten Faktor zurück (Daten bleiben). Eine Anmeldung mit zweitem Faktor in der Wartezeit bricht ab.
 * Beim Anmelden werden die Dateien des Benutzers ohne Anmeldung (dieser Browser) ins Konto übernommen.
 */
export class AccountHandler {
    /**
     * @param {{dataDir: string, userStore: object, mailer?: Mailer, now?: Function, log?: Function}} options
     */
    constructor({ dataDir, userStore, mailer = new Mailer(), now = Date.now, log = console.log }) {
        this.accounts = new AccountStore(dataDir, { now });
        // Geheimnis der Code-App verschlüsselt am Konto (server/SecretBox.js)
        this.secretBox = new SecretBox({ dataDir });
        this.sessions = new SessionStore(dataDir, now);
        this.sync = new SyncStore(this.accounts, now);
        this.links = new JsonFileStore(path.join(path.resolve(dataDir), "links.json"), () => ({}));
        this.userStore = userStore;
        this.mailer = mailer;
        this.now = now;
        this.log = log;
        // Angefangene Anmeldungen ("p:<id>"), Passkey-Challenges ("c:<id>"), Einrichtung bei Sitzung ("s:<hash>"):
        // in einer Datei, damit es auch mit mehreren Node-Prozessen (Plesk/Passenger) funktioniert
        this.state = new LoginState(path.join(path.resolve(dataDir), "login-state.json"), now);
        this.mailIpLimiter = new RateLimiter(AccountConstants.MAIL_LIMIT_IP, AccountConstants.MAIL_LIMIT_WINDOW_MS, now);
        this.mailLimiter = new RateLimiter(AccountConstants.MAIL_LIMIT_EMAIL, AccountConstants.MAIL_LIMIT_WINDOW_MS, now);
        this.loginLimiter = new RateLimiter(AccountConstants.LOGIN_LIMIT_IP, AccountConstants.LOGIN_LIMIT_WINDOW_MS, now);
    }

    // ---------- Sitzung der Anfrage ----------

    /**
     * Setzt req.account (oder null) aus dem Sitzungs-Cookie; erneuert das Cookie bei Bedarf.
     */
    async resolve(req, res) {
        req.sessionToken = Cookies.read(req.headers.cookie, AccountConstants.SESSION_COOKIE);
        req.account = null;
        const session = await this.sessions.resolve(req.sessionToken).catch(() => null);
        if (!session) return null;

        const account = await this.accounts.get(session.accountId).catch(() => null);
        if (!account) return null;

        if (session.refresh) Cookies.append(res, this.sessions.cookie(req.sessionToken, AccessControl.isHttps(req)));
        await this.touch(account);
        req.account = account;
        return account;
    }

    /**
     * Nutzung merken (höchstens einmal je Stunde): unbenutzte Konten werden nach 30 Tagen gelöscht.
     */
    async touch(account) {
        const now = this.now();
        if (now - (Date.parse(account.lastSeenAt ?? "") || 0) < AccountConstants.LAST_SEEN_REFRESH_MS) return;
        await this.accounts.update(account.id, data => { data.lastSeenAt = new Date(now).toISOString(); });
    }

    /**
     * Läuft beim Start und regelmäßig (server.js):
     * - Angefangene Konten (nie ein zweiter Faktor eingerichtet) ohne Nutzung seit 30 Tagen: ohne Rückfrage löschen.
     * - Fertige Konten: Daten bleiben. Ist die Zahlung abgelaufen (paidUntil), gehen Erinnerungen raus
     *   (paymentSchedule); nach 60 Tagen wird das Konto mit allen Daten gelöscht.
     * @param {{baseUrl?: string}} [options] Adresse der App für die Mails (sonst APP_URL).
     * @returns {Promise<string[]>} Gelöschte E-Mail-Adressen.
     */
    async cleanup(options = {}) {
        const now = this.now();
        const day = 24 * 60 * 60 * 1000;
        const removed = [];

        for (const id of await this.accounts.listIds()) {
            const account = await this.accounts.get(id).catch(() => null);
            if (!account) continue;

            // Zugang wiederherstellen: Schutzfrist vorbei -> Mail mit Einmal-Link (24 Stunden gültig)
            if (account.accessRecovery && !account.accessRecovery.linkSentAt && Date.parse(account.accessRecovery.readyAt) <= now) {
                await this.sendRecoveryLink(account, options.baseUrl);
            }

            if (!this.hasSecondFactor(account)) {
                if (AccountStore.lastActivity(account) < now - AccountConstants.UNFINISHED_ACCOUNT_MAX_IDLE_DAYS * day) {
                    await this.removeAccountData(account);
                    removed.push(account.email);
                }
                continue;
            }

            const paidUntil = Date.parse(account.paidUntil ?? "");
            if (!Number.isFinite(paidUntil) || paidUntil > now) continue;

            // Gekündigt: auf Wunsch zum Ende löschen, sonst 60 Tage aufheben (nur ein Hinweis vor dem Löschen)
            const cancelled = account.cancelled && account.cancelled.accessUntil === account.paidUntil ? account.cancelled : null;
            if (cancelled?.deleteData) {
                await this.removeAccountData(account);
                await this.mailTo(account.email, options.baseUrl, "Ihr Konto wurde gelöscht - Bewerbungsmanager", [
                    `wie bei der Kündigung gewünscht, haben wir Ihr Konto zum ${AccountHandler.formatDay(paidUntil)} mit allen Daten gelöscht.`,
                    "",
                    "Vielen Dank, dass Sie den Bewerbungsmanager genutzt haben."
                ]);
                removed.push(account.email);
                continue;
            }

            const deleteAt = paidUntil + AccountConstants.PAYMENT_GRACE_DAYS * day;
            if (now >= deleteAt) {
                await this.removeAccountData(account);
                await this.mailTo(account.email, options.baseUrl, "Ihr Konto wurde gelöscht - Bewerbungsmanager", [
                    `die Laufzeit Ihres Kontos ist am ${AccountHandler.formatDay(paidUntil)} abgelaufen.`,
                    "Wie angekündigt, haben wir Ihr Konto mit allen Bewerbungen und Dateien gelöscht.",
                    "",
                    "Vielen Dank, dass Sie den Bewerbungsmanager genutzt haben."
                ]);
                removed.push(account.email);
                continue;
            }

            if (cancelled) await this.sendCancelledNotice(account, paidUntil, deleteAt, now, options.baseUrl);
            else await this.sendPaymentReminder(account, paidUntil, deleteAt, now, options.baseUrl);
        }
        return removed;
    }

    /** Gekündigtes Konto: nur ein Hinweis 2 Tage vor dem Löschen (keine Zahlungserinnerungen). */
    async sendCancelledNotice(account, paidUntil, deleteAt, now, baseUrl) {
        const day = 24 * 60 * 60 * 1000;
        if (now < deleteAt - AccountConstants.FINAL_REMINDER_DAYS_BEFORE * day) return;
        if (account.paymentNotice?.paidUntil === account.paidUntil && account.paymentNotice.cancelledNotice) return;
        await this.accounts.update(account.id, data => { data.paymentNotice = { paidUntil: account.paidUntil, sent: 99, cancelledNotice: true }; });
        await this.mailTo(account.email, baseUrl, "Hinweis: Ihr gekündigtes Konto wird in 2 Tagen gelöscht - Bewerbungsmanager", [
            `Ihr Konto ist gekündigt und seit dem ${AccountHandler.formatDay(paidUntil)} nicht mehr aktiv.`,
            `Am ${AccountHandler.formatDay(deleteAt)} löschen wir es mit allen Bewerbungen und Dateien.`,
            "",
            "Möchten Sie weitermachen, können Sie auf der Konto-Seite wieder eine Laufzeit buchen.",
            "Tipp: Unter \"Daten\" können Sie vorher eine Sicherung herunterladen."
        ]);
    }

    /**
     * Bezahlbaustein: Kündigung. Bezahlte Zeit auf accessUntil kürzen und merken, ob die Daten zum Ende gelöscht
     * werden sollen (sofort, wenn die Zeit schon vorbei ist - z.B. beim Widerruf).
     */
    /**
     * Kündigung aus dem Bezahlbaustein. Zwei Schritte: sofort die bezahlte Zeit kürzen (notify: false), die
     * Sammelmail kommt, sobald alle Erstattungen erledigt bzw. ausgereizt sind (onlyNotify: true). Ohne diese
     * Angaben beides auf einmal.
     */
    async contractCancelled(info) {
        const { customerId, accessUntil, deleteData, deleteNow = false, withdrawal } = info;
        const account = await this.accounts.get(customerId).catch(() => null);
        const now = this.now();
        if (!info.onlyNotify) {
            if (!account) return;
            await this.accounts.update(account.id, data => {
                data.paidUntil = accessUntil;
                data.cancelled = { at: new Date(now).toISOString(), accessUntil, deleteData: Boolean(deleteData), withdrawal: Boolean(withdrawal) };
                data.paymentNotice = null;
            });
        }
        const email = info.email ?? account?.email;
        if (info.notify !== false && email) await this.contractCancelMail({ ...info, email, since: info.createdAt ? Date.parse(info.createdAt) : now });
        // Beim "Vertrag kündigen und Konto löschen" löscht die Konto-Route gleich danach (mit Abmelden)
        if (!info.onlyNotify && account && deleteData && !deleteNow && Date.parse(accessUntil) <= now + 60 * 1000) {
            await this.removeAccountData(await this.accounts.get(account.id));
        }
    }

    /** Die eine Mail zur Kündigung (Kunde) und die Sammelmail an den Betreiber. */
    async contractCancelMail({ email, since, accessUntil, deleteData, deleteNow = false, withdrawal, refundCents = null, waivedCents = 0, refunds = null, withdrawalRecord = null }) {
        const account = { email };
        const now = since;
        const until = AccountHandler.formatDay(accessUntil);
        const endsNow = deleteNow || Date.parse(accessUntil) <= now + 60 * 1000;
        const euro = cents => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);

        // Eine Mail für alles: Kündigung, Eingang des Widerrufs, Erstattung je Zahlung, Rechnungskorrekturen im Anhang
        const list = Array.isArray(refunds) ? refunds : null;
        const received = withdrawalRecord
            ? new Date(withdrawalRecord.createdAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "full", timeStyle: "medium" })
            : null;
        const refundLines = (list ?? []).filter(item => item.refund && (item.refund.amountCents > 0 || item.refund.waivedCents > 0)).map(item => {
            const target = AccountHandler.refundTargetText(item.payment, item.refund);
            const amount = euro(item.refund.amountCents || item.refund.waivedCents || 0);
            const state = {
                done: `erstattet - zurück auf ${target}`,
                open: `wird auf ${target} überwiesen`,
                processing: `wird erstattet - zurück auf ${target}`,
                retrying: `wird erstattet - zurück auf ${target}`,
                failed: `konnte nicht automatisch erstattet werden - wir erledigen das für Sie (zurück auf ${target})`,
                waived: "keine Erstattung möglich (keine Kontoangaben)"
            }[item.refund.status] ?? item.refund.status;
            return `  ${item.payment.reference}:  ${amount} ${state}`;
        });
        const corrections = (list ?? []).map(item => item.correction).filter(Boolean);
        const files = corrections.flatMap(correction => [
            { filename: `${correction.number}.pdf`, content: correction.pdf, contentType: "application/pdf" },
            { filename: `${correction.number}.xml`, content: correction.xml, contentType: "application/xml" }
        ]).filter(file => file.content);
        const pending = (list ?? []).some(item => ["open", "failed", "processing"].includes(item.refund?.status));

        await this.mailTo(account.email, null, withdrawal ? "Bestätigung Ihres Widerrufs und Ihrer Kündigung - Bewerbungsmanager" : "Ihre Kündigung ist bestätigt - Bewerbungsmanager", [
            withdrawal ? "wir haben Ihren Widerruf bzw. Ihre Kündigung erhalten und bestätigen sie hiermit." : "wir haben Ihre Kündigung erhalten und bestätigen sie hiermit.",
            "",
            received ? `  Eingang:  ${received} Uhr` : "",
            received ? `  Vertrag:  ${withdrawalRecord.contract.replace(/^Kündigung im Konto:\s*/, "")}` : "",
            "",
            endsNow ? "Die bezahlte Nutzung endet sofort." : `Sie können Ihr Konto noch bis zum ${until} nutzen.`,
            deleteData
                ? (endsNow ? "Wie gewünscht, wird Ihr Konto mit allen Daten jetzt gelöscht." : `Wie gewünscht, löschen wir Ihr Konto mit allen Daten zum ${until}.`)
                : "Ihre Daten bewahren wir danach noch 60 Tage auf. In dieser Zeit können Sie Ihr Konto mit einer neuen Laufzeit wieder aktivieren; danach wird es gelöscht.",
            ...(list ? [
                "",
                refundLines.length ? "Erstattung:" : "Eine Erstattung fällt nicht an (nur der angefangene Monat ist offen).",
                ...refundLines,
                refundLines.length > 1 && refundCents ? `  Zusammen:  ${euro(refundCents)}` : "",
                "",
                corrections.length ? `Die Rechnungskorrektur${corrections.length > 1 ? "en" : ""} ${corrections.map(correction => correction.number).join(", ")} finden Sie im Anhang (PDF und E-Rechnung). Je nach Anbieter sehen Sie die Gutschrift nach wenigen Tagen.` : "",
                "",
                pending ? "Für noch offene Erstattungen erhalten Sie eine Bestätigung mit der Rechnungskorrektur, sobald sie erfolgt sind." : ""
            ] : [
                refundCents === 0 ? "" : "Zur Erstattung erhalten Sie eine gesonderte E-Mail."
            ]),
            waivedCents > 0
                ? `Sie haben keine Kontoangaben gemacht. Ohne Kontoinhaber und IBAN können wir Ihnen ${euro(waivedCents)} nicht zurückzahlen und der ${withdrawal ? "gesetzlichen Pflicht zur Rückzahlung nach Ihrem Widerruf" : "Pflicht zur Erstattung"} nicht nachkommen.`
                : ""
        ].filter(line => line !== null && line !== undefined && line !== false).filter((line, index, all) => line !== "" || (index > 0 && all[index - 1] !== "")), files);

        // Betreiber: ebenfalls eine Mail (Widerruf, Erstattungen, was noch zu tun ist, Kopien der Rechnungskorrekturen)
        const owner = AccountHandler.ownerEmail();
        if (owner && list) {
            const todo = list.filter(item => ["open", "failed"].includes(item.refund?.status)).map(item => item.refund.status === "open"
                ? (item.refund.iban
                    ? `  ${item.payment.reference}: ${euro(item.refund.amountCents)} an ${item.refund.holder} überweisen, IBAN ${item.refund.iban}, Zweck "Erstattung ${item.payment.reference}" (GiroCode im Adminbereich).`
                    : `  ${item.payment.reference}: ${euro(item.refund.amountCents)} auf das Absenderkonto zurücküberweisen (Kontoauszug), Zweck "Erstattung ${item.payment.reference}".`)
                : `  ${item.payment.reference}: automatische Erstattung über ${item.payment.provider} fehlgeschlagen (${item.refund.error}) - im Adminbereich "Erneut versuchen" oder beim Anbieter von Hand.`);
            await this.mailTo(owner, null, `${withdrawal ? "Widerruf" : "Kündigung"}: ${account.email}${refundCents ? ` - Erstattung ${euro(refundCents)}` : ""} - Bewerbungsmanager`, [
                `${account.email} hat ${withdrawal ? "widerrufen (Kündigung im Konto innerhalb von 14 Tagen)" : "gekündigt"}.`,
                received ? `Eingang: ${received} Uhr (${withdrawalRecord.contract}).` : "",
                endsNow ? "Nutzung endet sofort." : `Nutzung bis ${until}.`,
                deleteData ? "Konto wird gelöscht." : "",
                "",
                refundLines.length ? "Erstattungen:" : "Keine Erstattung.",
                ...refundLines,
                todo.length ? "" : "",
                todo.length ? "Noch zu tun:" : "",
                ...todo,
                todo.length ? "Danach im Adminbereich unter \"Zahlungen & Rechnungen\" auf \"Überwiesen\" bzw. \"Erstattet\" klicken (erstellt die Rechnungskorrektur)." : "",
                corrections.length ? `Rechnungskorrekturen im Anhang: ${corrections.map(correction => correction.number).join(", ")}.` : ""
            ].filter(line => line !== null && line !== undefined).filter((line, index, all) => line !== "" || (index > 0 && all[index - 1] !== "")), files, "owner");
        }
    }

    /** Wohin eine Erstattung geht (Text für Mails). */
    static refundTargetText(payment, refund) {
        if (payment.provider === "bank") return refund?.iban ? `Ihr Bankkonto (IBAN …${refund.iban.slice(-4)})` : "das Konto, von dem Sie überwiesen haben";
        return payment.method === "card" ? "Ihre Kreditkarte" : "Ihr PayPal-Konto";
    }

    /**
     * Zeitpunkte der Erinnerungen nach Ablauf der Zahlung (ms ab paidUntil).
     * @returns {number[]} z.B. bei 60 Tagen: Tag 20, 40, 58.
     */
    static paymentSchedule() {
        const day = 24 * 60 * 60 * 1000;
        const grace = AccountConstants.PAYMENT_GRACE_DAYS;
        const steps = AccountConstants.PAYMENT_REMINDERS;
        const schedule = Array.from({ length: steps }, (_, index) => Math.round(grace * (index + 1) / (steps + 1)) * day);
        schedule.push((grace - AccountConstants.FINAL_REMINDER_DAYS_BEFORE) * day);
        return schedule;
    }

    /**
     * Schickt die fällige Erinnerung (je Ablaufdatum jede höchstens einmal; waren mehrere fällig - z.B. Server
     * war aus -, geht nur die letzte raus).
     */
    async sendPaymentReminder(account, paidUntil, deleteAt, now, baseUrl) {
        const schedule = AccountHandler.paymentSchedule();
        const since = now - paidUntil;
        let due = -1;
        schedule.forEach((offset, index) => { if (since >= offset) due = index; });
        if (due === -1) return;

        const notice = account.paymentNotice?.paidUntil === account.paidUntil ? account.paymentNotice : { paidUntil: account.paidUntil, sent: -1 };
        if (notice.sent >= due) return;

        const last = due === schedule.length - 1;
        const daysLeft = Math.max(1, Math.ceil((deleteAt - now) / (24 * 60 * 60 * 1000)));
        await this.accounts.update(account.id, data => { data.paymentNotice = { paidUntil: account.paidUntil, sent: due }; });
        await this.mailTo(account.email, baseUrl,
            last ? "Letzte Erinnerung: Ihr Konto wird in 2 Tagen gelöscht - Bewerbungsmanager" : "Erinnerung: Laufzeit Ihres Kontos abgelaufen - Bewerbungsmanager",
            [
                `die Laufzeit Ihres Kontos ist am ${AccountHandler.formatDay(paidUntil)} abgelaufen.`,
                `Ohne Verlängerung wird Ihr Konto am ${AccountHandler.formatDay(deleteAt)} (in ${daysLeft} Tagen) mit allen Bewerbungen und Dateien gelöscht.`,
                "",
                process.env.PAYMENT_INFO || "Verlängern können Sie auf der Konto-Seite unter \"Laufzeit verlängern\" - per PayPal, Kreditkarte oder Überweisung.",
                "",
                "Tipp: Unter \"Daten\" können Sie jederzeit eine Sicherung herunterladen."
            ]);
    }

    /**
     * Mail außerhalb einer Anfrage (Aufräumen, Zahlungen); Fehler beim Versand verhindern den Ablauf nicht.
     * Aufbau (Anrede, Gruß, Unterschrift, Fußzeile, HTML) aus MailLayout; audience "owner" für Mails an den Betreiber.
     */
    async mailTo(email, baseUrl, subject, lines, attachments = [], audience = "customer") {
        const origin = baseUrl || process.env.APP_URL || "";
        try {
            const { text, html } = MailLayout.compose({ lines, audience, origin });
            await this.mailer.send({ to: email, subject, attachments, text, html });
        } catch (error) {
            Logger.logError("AccountHandler.mailTo", error);
        }
    }

    static formatDay(value) {
        return new Date(value).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "long", year: "numeric" });
    }

    /**
     * Admin: Zahlung erfassen (bezahlt bis). Setzt die Erinnerungen zurück.
     * @param {string} email Konto.
     * @param {string|null} paidUntil Datum (YYYY-MM-DD) oder null (keine Zahlungspflicht).
     */
    /**
     * Bezahlbaustein: Zahlung bestätigt -> Laufzeit verlängern (ab heute bzw. ab Ende der bezahlten Zeit),
     * Erinnerungen zurücksetzen. Die Bestätigung mit Rechnung schickt paymentEvent("paid").
     * @param {{customerId: string, months: number, amountCents: number, currency: string, reference: string}} info
     * @returns {Promise<{periodStart: string, periodEnd: string}|null>} Leistungszeitraum (für die Rechnung).
     */
    async extendPaid(info) {
        const account = await this.accounts.get(info.customerId).catch(() => null);
        if (!account) return null;
        if (info.product === "credit") {
            // KI-Guthaben aufladen: keine Laufzeit, kein Leistungszeitraum
            await this.accounts.update(account.id, data => { AiCredit.book(data, info.amountCents, "topup", info.reference, this.now()); });
            return null;
        }

        const now = this.now();
        const current = Date.parse(account.paidUntil ?? "");
        const start = new Date(Number.isFinite(current) && current > now ? current : now);
        const until = new Date(start);
        until.setMonth(until.getMonth() + info.months);
        if (until.getDate() !== start.getDate()) until.setDate(0); // 31.01. + 1 Monat -> 28./29.02.

        await this.accounts.update(account.id, data => {
            data.paidUntil = until.toISOString();
            data.paymentNotice = null;
            data.cancelled = null;  // neu gekauft: Kündigung ist erledigt
        });
        return { periodStart: start.toISOString(), periodEnd: until.toISOString() };
    }

    /**
     * Vertragstext für die Bestellbestätigung (§ 312f BGB): Bestellung, Preis, Zustimmungen, Widerruf.
     */
    static contractLines(payment, amount) {
        const rawRate = String(process.env.INVOICE_VAT_RATE ?? "").trim();
        const rate = rawRate === "" ? 19 : Number(rawRate);
        const app = String(process.env.APP_URL ?? "").replace(/\/$/, "");
        const ordered = new Date(payment.consent?.at ?? payment.createdAt);
        if (payment.product === "credit") {
            return [
                "Bestellbestätigung:",
                `  Leistung:     Bewerbungsmanager - ${payment.label ?? "KI-Guthaben"} (wird je Anschreiben verbraucht, verfällt nicht)`,
                `  Preis:        ${amount}${rate > 0 ? ` inkl. ${rate} % Umsatzsteuer` : " (keine Umsatzsteuer, § 19 UStG)"}`,
                `  Zahlungsart:  ${{ paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[payment.method] ?? payment.method}`,
                `  Bestellt am:  ${ordered.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" })} Uhr, Kennung ${payment.reference}`,
                "",
                "Sie haben die AGB akzeptiert und ausdrücklich verlangt, dass das Guthaben sofort - vor Ablauf der",
                "Widerrufsfrist - nutzbar ist. Bei einem Widerruf erstatten wir das noch nicht verbrauchte Guthaben.",
                `Widerrufen können Sie online: ${app}/#/widerrufen (Schaltfläche "Vertrag widerrufen" unten auf jeder Seite).`,
                "AGB und Widerrufsbelehrung finden Sie im Anhang dieser E-Mail."
            ];
        }
        return [
            "Bestellbestätigung:",
            `  Leistung:     Bewerbungsmanager - Nutzung mit Konto, Laufzeit ${payment.months === 1 ? "1 Monat" : `${payment.months} Monate`} (endet automatisch)`,
            `  Preis:        ${amount}${rate > 0 ? ` inkl. ${rate} % Umsatzsteuer` : " (keine Umsatzsteuer, § 19 UStG)"}`,
            `  Zahlungsart:  ${{ paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[payment.method] ?? payment.method}`,
            `  Bestellt am:  ${ordered.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" })} Uhr, Kennung ${payment.reference}`,
            "",
            "Sie haben die AGB akzeptiert und ausdrücklich verlangt, dass wir vor Ablauf der Widerrufsfrist mit der",
            "Leistung beginnen. Ihnen ist bekannt, dass Sie bei einem Widerruf einen anteiligen Betrag (Wertersatz) für",
            "die bis dahin bereitgestellte Zeit zahlen.",
            `Widerrufen können Sie online: ${app}/#/widerrufen (Schaltfläche "Vertrag widerrufen" unten auf jeder Seite).`,
            "AGB und Widerrufsbelehrung finden Sie im Anhang dieser E-Mail."
        ];
    }

    /** AGB und Widerrufsbelehrung als Textanhänge (dauerhafter Datenträger). */
    async legalAttachments() {
        if (!this.legal) return [];
        const result = [];
        for (const [name, file] of [["agb", "AGB.txt"], ["widerruf", "Widerrufsbelehrung.txt"]]) {
            try {
                const text = await this.legal.text(name);
                if (text) result.push({ filename: file, content: Buffer.from(text.replace(/\n/g, "\r\n"), "utf-8"), contentType: "text/plain; charset=utf-8" });
            } catch (error) {
                Logger.logError("AccountHandler.legalAttachments", error);
            }
        }
        return result;
    }

    /** Empfänger der Kopien (Rechnungen, Widerrufe) für den Betreiber. */
    static ownerEmail() {
        return String(process.env.INVOICE_COPY_EMAIL || process.env.LEGAL_EMAIL || "").trim() || null;
    }

    /**
     * Bezahlbaustein: Ereignisse -> Mails (Bankdaten und Bestellbestätigung bei Überweisung, Zahlung mit Rechnung
     * und E-Rechnung, Ablehnung, Eingangsbestätigung eines Widerrufs).
     */
    async paymentEvent(type, payment, details = {}) {
        if (type === "withdrawal") return this.withdrawalEvent(payment, details.withdrawal);
        if (type === "refund") return this.refundEvent(payment, details);
        if (!payment?.customerEmail) return;
        const amount = new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format(payment.amountCents / 100);
        if (type === "bank-pending" && details.bank) {
            const bank = details.bank;
            const what = payment.product === "credit" ? (payment.label ?? "KI-Guthaben") : payment.months === 1 ? "1 Monat" : `${payment.months} Monate`;
            await this.mailTo(payment.customerEmail, null, `Bestellung und Überweisung für ${what} - Bewerbungsmanager`, [
                "vielen Dank für Ihre Bestellung. Bitte überweisen Sie den Betrag auf folgendes Konto:",
                "",
                `Empfänger:        ${bank.holder}`,
                `IBAN:             ${bank.iban}`,
                bank.bic ? `BIC:              ${bank.bic}` : "",
                `Betrag:           ${amount}`,
                `Verwendungszweck: ${bank.purpose}`,
                "",
                payment.product === "credit"
                    ? "Sobald der Betrag eingegangen ist, schreiben wir das Guthaben gut und senden Ihnen die Rechnung."
                    : "Sobald der Betrag eingegangen ist, schalten wir die Laufzeit frei und senden Ihnen die Rechnung.",
                "",
                ...AccountHandler.contractLines(payment, amount)
            ].filter(line => line !== null), await this.legalAttachments());
        }
        if (type === "paid") {
            const invoice = details.invoice;
            const until = details.period?.periodEnd;
            let creditLine = "";
            if (payment.product === "credit") {
                const account = await this.accounts.get(payment.customerId).catch(() => null);
                creditLine = `Ihr KI-Guthaben beträgt jetzt ${new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format(AiCredit.balance(account) / 100)}.`;
            }
            const files = invoice ? [
                { filename: `${invoice.number}.pdf`, content: invoice.pdf, contentType: "application/pdf" },
                ...(invoice.xml ? [{ filename: `${invoice.number}.xml`, content: invoice.xml, contentType: "application/xml" }] : [])
            ] : [];
            // Bei PayPal/Karte ist das die erste Mail zur Bestellung - mit Vertragstext und AGB
            const confirmation = payment.method !== "bank" && payment.consent;
            await this.mailTo(payment.customerEmail, null, `Zahlung erhalten${invoice ? ` - Rechnung ${invoice.number}` : ""} - Bewerbungsmanager`, [
                `vielen Dank - Ihre Zahlung über ${amount} (${payment.reference}) ist eingegangen.`,
                until ? `Ihr Konto ist jetzt bezahlt bis zum ${AccountHandler.formatDay(until)}.` : creditLine,
                "",
                invoice ? `Die Rechnung ${invoice.number} finden Sie im Anhang - als PDF und als E-Rechnung (XML nach EN 16931${invoice.xrechnung ? ", XRechnung" : ""}).` : "",
                invoice ? "Beides steht Ihnen auch auf der Konto-Seite zur Verfügung." : "",
                ...(confirmation ? ["", ...AccountHandler.contractLines(payment, amount)] : [])
            ].filter((line, index, all) => line !== "" || (all[index - 1] !== "" && index > 0)), [...files, ...(confirmation ? await this.legalAttachments() : [])]);

            const owner = AccountHandler.ownerEmail();
            if (owner && invoice) {
                await this.mailTo(owner, null, `Rechnungskopie ${invoice.number} - Bewerbungsmanager`, [
                    `Kopie der Rechnung ${invoice.number} an ${payment.customerEmail} (${payment.reference}).`,
                    `Betrag: ${amount}, Zahlungsart: ${payment.method}, bezahlt am ${AccountHandler.formatDay(payment.paidAt ?? Date.now())}.`,
                    invoice.missing?.length ? `Für XRechnung fehlt noch: ${invoice.missing.join(", ")}.` : "E-Rechnung im Format XRechnung 3.0.",
                    "Die Dateien liegen auch auf dem Server unter invoices/."
                ], files, "owner");
            }
        }
        if (type === "rejected") {
            await this.mailTo(payment.customerEmail, null, "Ihre Überweisung konnte nicht zugeordnet werden - Bewerbungsmanager", [
                `zu Ihrer Bestellung ${payment.reference} (${amount}) konnten wir leider keinen Geldeingang zuordnen.`,
                "Falls Sie bereits überwiesen haben, antworten Sie bitte kurz auf diese E-Mail - wir kümmern uns darum."
            ]);
        }
    }

    /**
     * Erstattung (Kündigung/Widerruf): Kunde erfährt Betrag, Ziel und Stand; bei Erfolg mit Rechnungskorrektur
     * (PDF + XML), Kopie an den Betreiber. Offene oder fehlgeschlagene Erstattungen: Hinweis an den Betreiber.
     */
    async refundEvent(payment, details) {
        const refund = details.refund ?? payment?.refund;
        if (!payment || !refund) return;
        const amount = new Intl.NumberFormat("de-DE", { style: "currency", currency: payment.currency }).format(refund.amountCents / 100);
        const target = AccountHandler.refundTargetText(payment, refund);
        const correction = details.correction;
        const files = correction ? [
            { filename: `${correction.number}.pdf`, content: correction.pdf, contentType: "application/pdf" },
            { filename: `${correction.number}.xml`, content: correction.xml, contentType: "application/xml" }
        ] : [];
        const owner = AccountHandler.ownerEmail();

        if (refund.status === "done") {
            await this.mailTo(payment.customerEmail, null, `Erstattung über ${amount} - Bewerbungsmanager`, [
                `wir haben Ihnen ${amount} zu ${payment.reference} erstattet - zurück auf ${target}.`,
                payment.provider === "bank" ? "Die Gutschrift kann je nach Bank 1-2 Werktage dauern." : "Je nach Anbieter sehen Sie die Gutschrift nach wenigen Tagen.",
                "",
                correction ? `Die Rechnungskorrektur ${correction.number} finden Sie im Anhang (PDF und E-Rechnung).` : ""
            ], files);
            if (owner && correction) {
                await this.mailTo(owner, null, `Rechnungskorrektur ${correction.number} - Bewerbungsmanager`, [
                    `Erstattung ${amount} an ${payment.customerEmail} (${payment.reference}, ${refund.type === "withdrawal" ? "Widerruf" : "Kündigung"}).`,
                    `Rechnungskorrektur ${correction.number} zur Rechnung ${payment.invoice?.number ?? "-"}.`
                ], files, "owner");
            }
            return;
        }
        if (refund.status === "failed") {
            await this.mailTo(payment.customerEmail, null, `Ihre Erstattung über ${amount} - Bewerbungsmanager`, [
                `Ihre Erstattung über ${amount} zu ${payment.reference} konnte nicht automatisch ausgeführt werden. Wir erledigen sie für Sie und erstatten den Betrag zurück auf ${target}.`,
                "Sobald die Erstattung erfolgt ist, erhalten Sie eine Bestätigung mit der Rechnungskorrektur."
            ]);
        }
        if (refund.status === "open") {
            await this.mailTo(payment.customerEmail, null, `Ihre Erstattung über ${amount} - Bewerbungsmanager`, [
                `wir überweisen Ihnen ${amount} zu ${payment.reference} auf ${target}.`,
                "Sobald die Überweisung erfolgt ist, erhalten Sie eine Bestätigung mit der Rechnungskorrektur."
            ]);
        }
        if (owner && (refund.status === "open" || refund.status === "failed")) {
            await this.mailTo(owner, null, `Erstattung offen: ${amount} (${payment.reference}) - Bewerbungsmanager`, [
                `${payment.customerEmail} hat gekündigt (${refund.type === "withdrawal" ? "Widerruf, voller Betrag" : `${refund.months} Restmonat(e), halber Monatspreis`}).`,
                refund.status === "open"
                    ? (refund.iban
                        ? `Bitte ${amount} an ${refund.holder} überweisen, IBAN ${refund.iban}, Verwendungszweck "Erstattung ${payment.reference}". Im Adminbereich gibt es dafür einen GiroCode zum Scannen mit der Banking-App.`
                        : `Bitte ${amount} auf das Konto zurücküberweisen, von dem die Zahlung ${payment.reference} kam (siehe Kontoauszug), Verwendungszweck "Erstattung ${payment.reference}".`)
                    : `Die automatische Erstattung über ${payment.provider} ist fehlgeschlagen (${refund.error}). Im Adminbereich "Erneut versuchen" oder im Konto des Anbieters von Hand erstatten.`,
                "Danach im Adminbereich unter \"Zahlungen & Rechnungen\" auf \"Überwiesen\" bzw. \"Erstattet\" klicken (erstellt die Rechnungskorrektur)."
            ], [], "owner");
        }
    }

    /**
     * Eingangsbestätigung nach § 356a Abs. 4 BGB (Inhalt der Erklärung, Datum und Uhrzeit des Eingangs) an den
     * Widerrufenden, Hinweis an den Betreiber. Bestätigt nur den Eingang, nicht die Wirksamkeit.
     */
    async withdrawalEvent(payment, withdrawal) {
        if (!withdrawal) return;
        const received = new Date(withdrawal.createdAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "full", timeStyle: "medium" });
        const content = [
            `  Name:     ${withdrawal.name}`,
            `  Vertrag:  ${withdrawal.contract}`,
            `  E-Mail:   ${withdrawal.email}`
        ];
        await this.mailTo(withdrawal.email, null, "Eingangsbestätigung Ihres Widerrufs - Bewerbungsmanager", [
            `Ihre Widerrufserklärung ist am ${received} Uhr bei uns eingegangen.`,
            "",
            "Inhalt Ihrer Erklärung:",
            "  Hiermit widerrufe ich den folgenden Vertrag.",
            ...content,
            "",
            "Diese E-Mail bestätigt den Eingang. Wir prüfen den Widerruf und melden uns bei Ihnen."
        ]);
        const owner = AccountHandler.ownerEmail();
        if (owner) {
            await this.mailTo(owner, null, `Widerruf eingegangen${withdrawal.reference ? ` (${withdrawal.reference})` : ""} - Bewerbungsmanager`, [
                `Eingang: ${received} Uhr`,
                ...content,
                payment ? `Zugeordnete Zahlung: ${payment.reference}, ${payment.months} Monat(e), Status ${payment.status}, Kunde ${payment.customerEmail}${withdrawal.emailMatches ? "" : " (E-Mail weicht ab - bitte prüfen)"}.` : "Keine Zahlung automatisch zugeordnet - bitte prüfen.",
                "Erstattung (abzüglich anteiligem Wertersatz) innerhalb von 14 Tagen über dieselbe Zahlungsart; im Adminbereich unter \"Zahlungen & Rechnungen\" als erledigt markieren."
            ], [], "owner");
        }
    }

    /** Admin: Übersicht der Konten (ohne Geheimnisse). */
    async listAccounts() {
        const result = [];
        for (const id of await this.accounts.listIds()) {
            const account = await this.accounts.get(id).catch(() => null);
            if (!account) continue;
            result.push({
                id: account.id,
                email: account.email,
                createdAt: account.createdAt,
                lastSeenAt: account.lastSeenAt ?? account.lastLoginAt ?? null,
                finished: this.hasSecondFactor(account),
                passkeys: account.passkeys.length,
                totp: Boolean(account.totp),
                recoveryCodesLeft: account.recoveryCodes.length,
                paidUntil: account.paidUntil ?? null,
                // Admin sieht das geplante Löschdatum immer (folgt "Bezahlt bis"; leer, wenn Bezahlt bis leer ist)
                deleteAt: this.plannedDeleteAt(account),
                deleteRunning: Boolean(this.paymentDeleteAt(account)),
                cancelled: account.cancelled && account.cancelled.accessUntil === account.paidUntil ? account.cancelled : null,
                adminAccess: this.activeAdminAccess(account),
                adminChanges: (account.adminChanges ?? []).slice(0, 10),
                creditCents: AiCredit.balance(account),
                creditHistory: AiCredit.history(account, 10)
            });
        }
        return result.sort((a, b) => a.email.localeCompare(b.email));
    }

    paymentDeleteAt(account) {
        const paidUntil = Date.parse(account.paidUntil ?? "");
        if (!Number.isFinite(paidUntil) || paidUntil > this.now()) return null;
        if (account.cancelled?.deleteData && account.cancelled.accessUntil === account.paidUntil) return account.paidUntil;
        return new Date(paidUntil + AccountConstants.PAYMENT_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    }

    /**
     * Geplantes Löschdatum für den Admin: Bezahlt bis + 60 Tage (bei Kündigung mit Löschen: Bezahlt bis),
     * auch solange die Laufzeit noch läuft. Ohne Bezahlt bis: keins.
     */
    plannedDeleteAt(account) {
        const paidUntil = Date.parse(account.paidUntil ?? "");
        if (!Number.isFinite(paidUntil)) return null;
        if (account.cancelled?.deleteData && account.cancelled.accessUntil === account.paidUntil) return account.paidUntil;
        return new Date(paidUntil + AccountConstants.PAYMENT_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    }

    async removeAccountData(account) {
        // Restguthaben: Betreiber erfährt es (Erstattung auf Anfrage, AGB Abschnitt 4)
        const credit = AiCredit.balance(account);
        const owner = AccountHandler.ownerEmail();
        if (credit > 0 && owner) {
            await this.mailTo(owner, null, "Konto mit KI-Restguthaben gelöscht - Bewerbungsmanager", [
                `Das Konto ${account.email} wurde gelöscht. Es hatte noch ${(credit / 100).toFixed(2).replace(".", ",")} € KI-Guthaben.`,
                "Fragt der Kunde nach dem Restguthaben, bitte von Hand erstatten (PayPal bzw. Überweisung).",
                ...AiCredit.history(account, 5).map(entry => `- ${entry.at.slice(0, 10)} ${entry.type} ${(entry.cents / 100).toFixed(2)} € ${entry.ref ?? ""}`)
            ], [], "owner").catch(error => Logger.logError("AccountHandler.removeAccountData", error));
        }
        await this.userStore.removeUser(account.documentsId);
        await this.sessions.removeAccount(account.id);
        this.sync.forget(account.id);
        await this.accounts.delete(account.id);
    }

    // ---------- Routen ----------

    /**
     * @returns {Promise<boolean>} true, wenn die Route bearbeitet wurde.
     */
    async handle(req, res, pathname, method) {
        if (pathname === "/api/mail/unsubscribe") return this.oneClickUnsubscribe(req, res, method);
        if (!pathname.startsWith("/api/account/") && pathname !== "/api/sync") return false;

        const routes = {
            "GET /api/account/me": () => this.me(req),
            "POST /api/account/start": body => this.start(req, body),
            "POST /api/account/link": body => this.openLink(req, body),
            "POST /api/account/passkey/register-options": body => this.registerOptions(req, body),
            "POST /api/account/passkey/register": body => this.register(req, res, body),
            "POST /api/account/totp/setup": body => this.totpSetup(req, body),
            "POST /api/account/totp/confirm": body => this.totpConfirm(req, res, body),
            "POST /api/account/passkey/login-options": body => this.loginOptions(req, body),
            "POST /api/account/passkey/login": body => this.passkeyLogin(req, res, body),
            "POST /api/account/totp/login": body => this.totpLogin(req, res, body),
            "POST /api/account/recovery/login": body => this.recoveryLogin(req, res, body),
            "POST /api/account/recovery/new": () => this.newRecoveryCodes(req),
            "POST /api/account/access-recovery": body => this.requestAccessRecovery(req, body),
            "POST /api/account/passkey/remove": body => this.removePasskey(req, body),
            "POST /api/account/totp/remove": () => this.removeTotp(req),
            "POST /api/account/logout": () => this.logout(req, res),
            "POST /api/account/delete": body => this.deleteAccount(req, res, body),
            "POST /api/sync": body => this.syncData(req, body),
            "GET /api/account/admin/list": () => this.requireAdmin(req, () => this.listAccounts().then(accounts => ({ accounts }))),
            "POST /api/account/admin/paid": body => this.requireAdmin(req, () => this.adminUpdate(req, { email: body.email, changes: { paidUntil: body.paidUntil ?? "" } })),
            "POST /api/account/admin/update": body => this.requireAdmin(req, () => this.adminUpdate(req, body)),
            "POST /api/account/admin-access": body => this.grantAdminAccess(req, body),
            "POST /api/account/admin-access/revoke": () => this.revokeAdminAccess(req),
            "POST /api/account/mail-settings": body => this.mailSettings(req, body),
            "POST /api/account/mail-test/start": body => this.mailTestStart(req, body),
            "POST /api/account/mail-test/verify": body => this.mailTestVerify(req, body),
            "POST /api/account/mail-test": body => this.mailTestSet(req, body),
            "POST /api/account/mail/unsubscribe": body => this.unsubscribe(body)
        };

        const route = routes[`${method} ${pathname}`];
        if (!route) {
            this.send(res, 404, { error: "Unbekannte Anfrage." });
            return true;
        }

        try {
            if (method === "POST" && !AccessControl.isSameOrigin(req)) throw new AccountError(403, "Anfrage nicht erlaubt.");
            const body = method === "POST"
                ? await AccountHandler.readJson(req, pathname === "/api/sync" ? AccountConstants.SYNC_MAX_BYTES : AccountConstants.MAX_JSON_BYTES)
                : {};
            const result = await route(body);
            if (!res.headersSent) this.send(res, 200, result ?? { ok: true });
        } catch (error) {
            const known = error instanceof AccountError || error instanceof WebAuthnError;
            if (!known) Logger.logError("AccountHandler", error);
            if (!res.headersSent) this.send(res, known ? error.status : 500, { error: known ? error.message : "Interner Fehler bei der Anmeldung." });
        }
        return true;
    }

    send(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify(body));
    }

    static async readJson(req, maxBytes) {
        const type = String(req.headers["content-type"] || "");
        if (!type.includes("application/json")) throw new AccountError(415, "JSON erwartet.");

        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > maxBytes) throw new AccountError(413, "Anfrage zu groß.");
            chunks.push(chunk);
        }
        try {
            const value = JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}");
            return value && typeof value === "object" ? value : {};
        } catch {
            throw new AccountError(400, "Ungültige Anfrage.");
        }
    }

    // ---------- Status ----------

    me(req) {
        const account = req.account;
        if (!account) return { loggedIn: false };
        return {
            loggedIn: true,
            email: account.email,
            documentsId: account.documentsId,
            passkeys: account.passkeys.map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt })),
            totp: Boolean(account.totp),
            recoveryCodesLeft: account.recoveryCodes.length,
            paidUntil: account.paidUntil ?? null,
            deleteAt: this.paymentDeleteAt(account),
            cancelled: account.cancelled && account.cancelled.accessUntil === account.paidUntil
                ? { at: account.cancelled.at, deleteData: account.cancelled.deleteData } : null,
            adminAccess: this.activeAdminAccess(account),
            adminChanges: (account.adminChanges ?? []).slice(0, 5),
            mailTopics: MailPreferences.topics(account),
            mailTest: AccountHandler.mailTestState(account, this.now())
        };
    }

    // ---------- Abbestellbare E-Mails (Mein Konto → E-Mails, Link in der Mail) ----------

    /** Angemeldet: Arten an- oder abwählen, z.B. { topics: { service: false } }. */
    async mailSettings(req, body) {
        const account = this.requireAccount(req);
        const topics = body?.topics && typeof body.topics === "object" ? body.topics : {};
        const changes = Object.fromEntries(Object.entries(topics).map(([id, enabled]) => [String(id), Boolean(enabled)]));
        return { mailTopics: await MailPreferences.set(this.accounts, account.id, changes) };
    }

    // ---------- Testmodus für Bewerbungs-Mails (Mein Konto → E-Mails) ----------
    //
    // Am Konto: mailTest = { enabled, email (bestätigte Test-Adresse), pending: { email, codeHash, expires, tries } }.
    // Ist er an, öffnet die App Bewerbungs-Mails ("E-Mail öffnen", Mail an Ansprechpartner) an die Test-Adresse statt
    // an die Firma - mit Hinweis vor jedem Versand. Die eigene Konto-Adresse gilt als bestätigt, jede andere bekommt
    // einen Code (so lässt sich keine fremde Adresse eintragen).

    static mailTestState(account, now = Date.now()) {
        const test = account?.mailTest ?? {};
        const pending = test.pending && test.pending.expires > now ? test.pending.email : "";
        return { enabled: Boolean(test.enabled && test.email), email: test.email ?? "", pendingEmail: pending };
    }

    async mailTestStart(req, body) {
        const account = this.requireAccount(req);
        const email = AccountStore.normalizeEmail(body?.email);
        if (!email) throw new AccountError(400, "Bitte eine gültige E-Mail-Adresse eingeben.");
        if (email === account.email) {
            await this.accounts.update(account.id, data => { data.mailTest = { enabled: data.mailTest?.enabled ?? false, email }; });
            return { mailTest: AccountHandler.mailTestState(await this.accounts.get(account.id), this.now()) };
        }
        if (!this.mailIpLimiter.allow(AccessControl.clientIp(req)) || !this.mailLimiter.allow(email)) {
            throw new AccountError(429, "Zu viele E-Mails angefordert. Bitte später erneut versuchen.");
        }
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
        await this.accounts.update(account.id, data => {
            data.mailTest = {
                enabled: data.mailTest?.enabled ?? false,
                email: data.mailTest?.email ?? "",
                pending: { email, codeHash: AccountStore.hash(code), expires: this.now() + AccountConstants.MAIL_TEST_CODE_TTL_MS, tries: 0 }
            };
        });
        const { origin } = AccessControl.appOrigin(req);
        const minutes = Math.round(AccountConstants.MAIL_TEST_CODE_TTL_MS / 60000);
        await this.mailer.send({
            to: email,
            subject: "Test-Adresse bestätigen - Bewerbungsmanager",
            ...MailLayout.compose({
                origin,
                lines: [
                    `${account.email} möchte diese Adresse im Bewerbungsmanager als Test-Adresse eintragen: Im Testmodus gehen Bewerbungs-Mails an diese Adresse statt an die Firma.`,
                    "",
                    `Bestätigungscode: ${code}`,
                    "",
                    `Der Code ist ${minutes} Minuten gültig. Falls du das nicht angefordert hast, kannst du diese E-Mail einfach ignorieren.`
                ]
            })
        });
        return { mailTest: AccountHandler.mailTestState(await this.accounts.get(account.id), this.now()) };
    }

    async mailTestVerify(req, body) {
        const account = this.requireAccount(req);
        const code = String(body?.code ?? "").replace(/\s+/g, "");
        let result = "missing";
        await this.accounts.update(account.id, data => {
            const pending = data.mailTest?.pending;
            if (!pending || pending.expires <= this.now()) { result = "missing"; return; }
            if (pending.tries >= AccountConstants.MAIL_TEST_CODE_TRIES) { result = "locked"; return; }
            if (/^\d{6}$/.test(code) && AccountStore.hash(code) === pending.codeHash) {
                data.mailTest = { enabled: true, email: pending.email };
                result = "ok";
                return;
            }
            pending.tries++;
            result = "wrong";
        });
        if (result === "missing") throw new AccountError(400, "Kein gültiger Code angefordert - bitte die Adresse erneut eintragen.");
        if (result === "locked") throw new AccountError(429, "Zu viele Fehlversuche - bitte die Adresse erneut eintragen.");
        if (result === "wrong") throw new AccountError(400, "Der Code stimmt nicht.");
        return { mailTest: AccountHandler.mailTestState(await this.accounts.get(account.id), this.now()) };
    }

    /** { enabled: true|false } schaltet um (nur mit bestätigter Adresse), { remove: true } löscht die Test-Adresse. */
    async mailTestSet(req, body) {
        const account = this.requireAccount(req);
        if (body?.remove) {
            await this.accounts.update(account.id, data => { delete data.mailTest; });
        } else {
            if (body?.enabled && !account.mailTest?.email) throw new AccountError(400, "Bitte zuerst eine Test-Adresse eintragen und bestätigen.");
            await this.accounts.update(account.id, data => { if (data.mailTest) data.mailTest.enabled = Boolean(body?.enabled); });
        }
        return { mailTest: AccountHandler.mailTestState(await this.accounts.get(account.id), this.now()) };
    }

    /**
     * Seite #/abbestellen ohne Anmeldung: action "info" (Adresse gekürzt, Stand), "off" (abbestellen), "on" (rückgängig).
     * Der Schlüssel aus dem Link genügt - er ist zufällig und gehört nur zu diesem Konto.
     */
    async unsubscribe(body) {
        const account = await MailPreferences.resolve(this.accounts, body?.key);
        const topic = MailPreferences.topic(String(body?.topic ?? ""));
        // Ohne Konto (z.B. Support-Anfrage mit E-Mail-Adresse): eigener Schlüssel (server.js: extraUnsubscribe)
        if (!account && topic && this.extraUnsubscribe) {
            const result = await this.extraUnsubscribe(topic.id, String(body?.key ?? ""), body?.action).catch(() => null);
            if (result) return { ...result, topic: { id: topic.id, label: topic.label, text: topic.text } };
        }
        if (!account || !topic) throw new AccountError(404, "Der Link ist nicht (mehr) gültig. Abbestellen geht auch nach dem Anmelden unter Mein Konto → E-Mails.");
        if (body.action === "off" || body.action === "on") {
            await MailPreferences.set(this.accounts, account.id, { [topic.id]: body.action === "on" });
        }
        const current = await this.accounts.get(account.id);
        return { email: MailPreferences.mask(current.email), topic: { id: topic.id, label: topic.label, text: topic.text }, enabled: MailPreferences.wants(current, topic.id) };
    }

    /**
     * RFC 8058 (Kopfzeile List-Unsubscribe-Post): das Mailprogramm schickt POST - sofort abbestellen.
     * GET (Klick im Browser, Vorabruf durch Virenscanner) ändert nichts und führt zur Seite mit dem Knopf.
     */
    async oneClickUnsubscribe(req, res, method) {
        const url = new URL(req.url, "http://localhost");
        const key = url.searchParams.get("k") ?? "";
        const topic = url.searchParams.get("t") ?? "";
        if (method === "GET") {
            const target = /^[A-Za-z0-9._-]{1,120}$/.test(key) && MailPreferences.topic(topic) ? `/#/abbestellen/${topic}/${key}` : "/#/konto";
            res.writeHead(303, { Location: target, "Cache-Control": "no-store" });
            res.end();
            return true;
        }
        if (method !== "POST") {
            this.send(res, 405, { error: "Nicht erlaubt." });
            return true;
        }
        for await (const chunk of req) { if (chunk.length > 4096) break; } // Inhalt (List-Unsubscribe=One-Click) wird nicht gebraucht
        const account = await MailPreferences.resolve(this.accounts, key).catch(() => null);
        if (!account && MailPreferences.topic(topic) && this.extraUnsubscribe && await this.extraUnsubscribe(topic, key, "off").catch(() => null)) {
            this.send(res, 200, { ok: true });
            return true;
        }
        if (!account || !MailPreferences.topic(topic)) {
            this.send(res, 404, { error: "Link ungültig." });
            return true;
        }
        await MailPreferences.set(this.accounts, account.id, { [topic]: false });
        this.send(res, 200, { ok: true });
        return true;
    }

    // ---------- Freigabe für den Admin (Support) ----------

    /** Gültige Freigabe (oder null): welche Daten der Admin bis wann ändern darf. */
    activeAdminAccess(account) {
        const access = account.adminAccess;
        if (!access || Date.parse(access.until) <= this.now()) return null;
        return { fields: access.fields, until: access.until, grantedAt: access.grantedAt };
    }

    /** Benutzer erlaubt dem Admin, bestimmte Daten bis zu einem Datum zu ändern. */
    async grantAdminAccess(req, body) {
        const account = this.requireAccount(req);
        const fields = [...new Set((Array.isArray(body.fields) ? body.fields : []).map(String))]
            .filter(field => AccountConstants.ADMIN_ACCESS_FIELDS.includes(field));
        if (!fields.length) throw new AccountError(400, "Bitte auswählen, was der Admin ändern darf.");
        const until = new Date(`${String(body.until ?? "")}T23:59:59+01:00`);
        const now = this.now();
        if (Number.isNaN(until.getTime()) || until.getTime() <= now) throw new AccountError(400, "Bitte ein Datum in der Zukunft wählen.");
        if (until.getTime() > now + (AccountConstants.ADMIN_ACCESS_MAX_DAYS + 1) * 24 * 60 * 60 * 1000) {
            throw new AccountError(400, `Die Freigabe gilt höchstens ${AccountConstants.ADMIN_ACCESS_MAX_DAYS} Tage.`);
        }
        const adminAccess = { fields, until: until.toISOString(), grantedAt: new Date(now).toISOString() };
        await this.accounts.update(account.id, data => { data.adminAccess = adminAccess; });
        return { adminAccess };
    }

    async revokeAdminAccess(req) {
        const account = this.requireAccount(req);
        await this.accounts.update(account.id, data => { data.adminAccess = null; });
        return { ok: true };
    }

    /**
     * Admin ändert Kontodaten - nur, was der Benutzer freigegeben hat und solange die Freigabe gilt.
     * changes: paidUntil ("JJJJ-MM-TT" oder "" = leeren), email, resetLogin (true), clearCancellation (true).
     * Jede Änderung wird am Konto vermerkt und dem Benutzer per Mail mitgeteilt.
     */
    async adminUpdate(req, body) {
        const account = body.id ? await this.accounts.get(String(body.id)).catch(() => null) : await this.accounts.findByEmail(AccountStore.normalizeEmail(body.email));
        if (!account) throw new AccountError(404, "Konto nicht gefunden.");
        const access = this.activeAdminAccess(account);
        const changes = body.changes ?? {};
        const allowed = field => {
            if (!access?.fields.includes(field)) {
                throw new AccountError(403, "Dafür fehlt die Freigabe des Benutzers. Er erteilt sie unter Mein Konto → Persönliche Daten → Freigabe für den Support.");
            }
        };
        const done = [];
        const now = new Date(this.now()).toISOString();

        if ("paidUntil" in changes) {
            allowed("paidUntil");
            let value = null;
            if (changes.paidUntil) {
                const date = new Date(`${changes.paidUntil}T23:59:59+01:00`);
                if (Number.isNaN(date.getTime())) throw new AccountError(400, "Ungültiges Datum.");
                value = date.toISOString();
            }
            if ((account.paidUntil ?? null) !== value) {
                await this.accounts.update(account.id, data => { data.paidUntil = value; data.paymentNotice = null; });
                done.push(value ? `Bezahlt bis auf ${AccountHandler.formatDay(value)} gesetzt` : "Bezahlt bis geleert (keine Laufzeit)");
            }
        }
        if (changes.creditCents !== undefined && changes.creditCents !== "" && changes.creditCents !== null) {
            // KI-Guthaben korrigieren (z.B. nach Widerruf oder Erstattung von Restguthaben): neuer Stand in Cent
            allowed("credit");
            const target = Number(changes.creditCents);
            if (!Number.isInteger(target) || target < 0 || target > 100000) throw new AccountError(400, "Ungültiges Guthaben.");
            const before = AiCredit.balance(account);
            if (target !== before) {
                await this.accounts.update(account.id, data => {
                    AiCredit.book(data, target - before, "admin", String(changes.creditReason ?? "Korrektur durch den Support").slice(0, 80), this.now());
                });
                const euro = cents => `${(cents / 100).toFixed(2).replace(".", ",")} €`;
                done.push(`KI-Guthaben von ${euro(before)} auf ${euro(target)} geändert${changes.creditReason ? ` (${String(changes.creditReason).slice(0, 80)})` : ""}`);
            }
        }
        if (changes.clearCancellation) {
            allowed("cancellation");
            if (account.cancelled) {
                await this.accounts.update(account.id, data => { data.cancelled = null; });
                done.push("Kündigung aufgehoben");
            }
        }
        if (changes.resetLogin) {
            allowed("login");
            await this.accounts.update(account.id, data => {
                data.passkeys = [];
                data.totp = null;
                data.recoveryCodes = [];
                data.accessRecovery = null;
            });
            await this.sessions.removeAccount(account.id);
            done.push("Anmeldung zurückgesetzt (Passkeys, Code-App und Wiederherstellungscodes entfernt, alle Geräte abgemeldet)");
        }
        const oldEmail = account.email;
        if (changes.email !== undefined && AccountStore.normalizeEmail(changes.email) !== oldEmail) {
            allowed("email");
            const email = AccountStore.normalizeEmail(changes.email);
            if (!email) throw new AccountError(400, "Bitte eine gültige E-Mail-Adresse eingeben.");
            if (!(await this.accounts.changeEmail(account.id, email))) throw new AccountError(409, "Diese E-Mail-Adresse gehört schon zu einem anderen Konto.");
            done.push(`E-Mail-Adresse von ${oldEmail} auf ${email} geändert`);
        }
        if (!done.length) return { ok: true, changed: [] };

        await this.accounts.update(account.id, data => {
            data.adminChanges = [{ at: now, changes: done }, ...(data.adminChanges ?? [])].slice(0, 50);
        });
        const updated = await this.accounts.get(account.id);
        const lines = [
            "mit Ihrer Freigabe hat der Support folgende Daten Ihres Kontos geändert:",
            "",
            ...done.map(change => `- ${change}`),
            "",
            `Ihre Freigabe gilt noch bis ${AccountHandler.formatDay(access.until)}. Sie können sie unter Mein Konto → Persönliche Daten jederzeit zurückziehen.`,
            ...(changes.resetLogin ? ["", "Melden Sie sich mit dem Anmeldelink neu an und richten Sie einen neuen Passkey oder eine Code-App ein."] : [])
        ];
        await this.notify(req, updated, "Ihre Kontodaten wurden geändert - Bewerbungsmanager", lines);
        if (updated.email !== oldEmail) await this.notify(req, { ...updated, email: oldEmail }, "Ihre Kontodaten wurden geändert - Bewerbungsmanager", lines);
        return { ok: true, changed: done };
    }

    // ---------- 1. E-Mail ----------

    async start(req, body) {
        const email = AccountStore.normalizeEmail(body.email);
        if (!email) throw new AccountError(400, "Bitte eine gültige E-Mail-Adresse eingeben.");

        if (!this.mailIpLimiter.allow(AccessControl.clientIp(req)) || !this.mailLimiter.allow(email)) {
            throw new AccountError(429, "Zu viele E-Mails angefordert. Bitte später erneut versuchen.");
        }

        const token = crypto.randomBytes(32).toString("base64url");
        const now = this.now();
        await this.links.update(links => {
            Object.keys(links).forEach(key => { if (links[key].expires <= now) delete links[key]; });
            links[AccountStore.hash(token)] = { email, expires: now + AccountConstants.LINK_TTL_MS };
        });

        const { origin } = AccessControl.appOrigin(req);
        const link = `${origin}/#/konto/link/${token}`;
        const minutes = Math.round(AccountConstants.LINK_TTL_MS / 60000);
        const account = await this.accounts.findByEmail(email);

        const result = await this.mailer.send({
            to: email,
            subject: account ? "Ihr Anmeldelink - Bewerbungsmanager" : "Bitte bestätigen Sie Ihre E-Mail-Adresse - Bewerbungsmanager",
            ...MailLayout.compose({
                origin,
                lines: [
                    account
                        ? "mit diesem Link melden Sie sich beim Bewerbungsmanager an:"
                        : "mit diesem Link bestätigen Sie Ihre E-Mail-Adresse und richten Ihr Konto beim Bewerbungsmanager ein:",
                    "",
                    link,
                    "",
                    `Der Link ist ${minutes} Minuten gültig und kann nur einmal verwendet werden.`,
                    "Falls Sie diese E-Mail nicht angefordert haben, können Sie sie einfach ignorieren."
                ]
            })
        });

        // Gleiche Antwort für bekannte und neue Adressen (verrät nicht, wer ein Konto hat)
        return { ok: true, mailSent: result.sent, devLink: !result.sent && AccessControl.isAdmin(req) ? link : undefined };
    }

    // ---------- 2. Link öffnen ----------

    async openLink(req, body) {
        this.checkLoginLimit(req);
        const token = String(body.token ?? "");
        const now = this.now();

        const entry = await this.links.update(links => {
            const key = AccountStore.hash(token);
            const found = links[key];
            delete links[key];
            return found && found.expires > now ? found : null;
        });
        if (!entry) throw new AccountError(400, "Der Link ist abgelaufen oder wurde schon benutzt. Bitte neu anfordern.");

        let account = await this.accounts.findByEmail(entry.email) ?? await this.accounts.create(entry.email);
        await this.touch(account);

        // Wiederherstellung fällig: zweiten Faktor zurücksetzen, neu einrichten
        let recovered = false;
        if (account.accessRecovery && Date.parse(account.accessRecovery.readyAt) <= now) {
            await this.resetSecondFactor(req, account);
            account = await this.accounts.get(account.id);
            recovered = true;
        }

        const stage = this.hasSecondFactor(account) ? "second-factor" : "setup";
        const pendingId = await this.createPending(account.id, stage);

        return {
            pending: pendingId,
            stage,
            email: account.email,
            recovered,
            accessRecovery: account.accessRecovery ? { readyAt: account.accessRecovery.readyAt } : null,
            methods: { passkey: account.passkeys.length > 0, totp: Boolean(account.totp), recovery: account.recoveryCodes.length > 0 }
        };
    }

    /**
     * Zugang verloren: Zurücksetzen anfordern (nur nach dem Link aus der E-Mail). Wirksam nach der Wartezeit.
     */
    async requestAccessRecovery(req, body) {
        const pending = await this.getPending(body.pending, "second-factor");
        const account = await this.accounts.get(pending.accountId);
        if (account.accessRecovery) return { readyAt: account.accessRecovery.readyAt, already: true };

        const now = this.now();
        const readyAt = new Date(now + AccountConstants.ACCESS_RECOVERY_DELAY_HOURS * 60 * 60 * 1000).toISOString();
        const { origin } = AccessControl.appOrigin(req);
        await this.accounts.update(account.id, data => {
            data.accessRecovery = { requestedAt: new Date(now).toISOString(), readyAt, origin };
        });

        const hours = Math.round(AccountConstants.ACCESS_RECOVERY_LINK_TTL_MS / 3600000);
        await this.notify(req, account, "Ihr Zugang wird wiederhergestellt - Bewerbungsmanager", [
            "für Ihr Konto wurde angefordert, den Zugang zurückzusetzen (Passkey, Code-App und Wiederherstellungscodes werden entfernt, Ihre Daten bleiben erhalten).",
            "",
            `Zu Ihrem Schutz gilt eine Wartezeit von ${AccountConstants.ACCESS_RECOVERY_DELAY_HOURS} Stunden. Danach (ab ${AccountHandler.formatDate(readyAt)}) schicken wir Ihnen automatisch eine E-Mail mit einem Link, über den Sie einen neuen Passkey oder eine Code-App einrichten. Der Link gilt ${hours} Stunden.`,
            "",
            "Waren Sie das nicht? Melden Sie sich einfach wie gewohnt mit Passkey oder Code-App an - das bricht die Wiederherstellung sofort ab."
        ]);
        return { readyAt };
    }

    /**
     * Nach der Schutzfrist: Link zum Neu-Einrichten verschicken (eindeutiger Code, nur einmal, 24 Stunden gültig).
     * Wer ihn verpasst, meldet sich mit der E-Mail-Adresse an - auch der normale Anmeldelink setzt dann zurück.
     */
    async sendRecoveryLink(account, baseUrl) {
        const now = this.now();
        const token = crypto.randomBytes(32).toString("base64url");
        await this.links.update(links => {
            Object.keys(links).forEach(key => { if (links[key].expires <= now) delete links[key]; });
            links[AccountStore.hash(token)] = { email: account.email, expires: now + AccountConstants.ACCESS_RECOVERY_LINK_TTL_MS, recovery: true };
        });
        await this.accounts.update(account.id, data => {
            if (data.accessRecovery) data.accessRecovery.linkSentAt = new Date(now).toISOString();
        });
        const origin = baseUrl || process.env.APP_URL || account.accessRecovery?.origin || "";
        const link = `${origin}/#/konto/link/${token}`;
        const until = new Date(now + AccountConstants.ACCESS_RECOVERY_LINK_TTL_MS).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long", timeStyle: "short" });
        await this.mailTo(account.email, origin, "Zugang jetzt neu einrichten - Bewerbungsmanager", [
            "die Wartezeit zum Schutz Ihres Kontos ist vorbei. Mit diesem Link richten Sie Ihren Zugang neu ein (neuer Passkey oder Code-App) - Ihre Daten bleiben erhalten:",
            "",
            link,
            "",
            `Der Link gilt nur einmal und nur bis ${until} Uhr (${Math.round(AccountConstants.ACCESS_RECOVERY_LINK_TTL_MS / 3600000)} Stunden).`,
            "Verpasst? Dann auf der Seite Mein Konto Ihre E-Mail-Adresse eingeben - mit dem neuen Anmeldelink geht es genauso.",
            "",
            "Haben Sie die Wiederherstellung nicht angefordert? Dann antworten Sie bitte auf diese E-Mail."
        ]);
        return link;
    }

    async resetSecondFactor(req, account) {
        await this.accounts.update(account.id, data => {
            data.passkeys = [];
            data.totp = null;
            data.recoveryCodes = [];
            data.accessRecovery = null;
        });
        await this.sessions.removeAccount(account.id);
        await this.notify(req, account, "Ihr Zugang wurde zurückgesetzt - Bewerbungsmanager", [
            "der zweite Schutz Ihres Kontos wurde wie angefordert zurückgesetzt, und alle angemeldeten Geräte",
            "wurden abgemeldet. Bitte richten Sie jetzt einen neuen Passkey oder eine Code-App ein."
        ]);
    }

    /** Mail an den Kontoinhaber; Fehler beim Versand verhindern den Ablauf nicht. */
    async notify(req, account, subject, lines) {
        const { origin } = AccessControl.appOrigin(req);
        try {
            const { text, html } = MailLayout.compose({ lines, origin });
            await this.mailer.send({ to: account.email, subject, text, html });
        } catch (error) {
            Logger.logError("AccountHandler.notify", error);
        }
    }

    static formatDate(value) {
        return new Date(value).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long", timeStyle: "short" }) + " Uhr";
    }

    hasSecondFactor(account) {
        return account.passkeys.length > 0 || Boolean(account.totp);
    }

    async createPending(accountId, stage) {
        const id = crypto.randomBytes(24).toString("base64url");
        await this.state.set(`p:${id}`, { accountId, stage, expires: this.now() + AccountConstants.PENDING_TTL_MS, attempts: 0 });
        return id;
    }

    async getPending(id, stage = null) {
        const pending = await this.state.get(`p:${String(id ?? "")}`);
        if (!pending) {
            throw new AccountError(400, "Die Anmeldung ist abgelaufen. Bitte den Link neu anfordern.");
        }
        if (stage && pending.stage !== stage) throw new AccountError(400, "Dieser Schritt passt nicht zur Anmeldung.");
        return pending;
    }

    /**
     * Konto für Einrichtungsschritte: angefangene Einrichtung (pending, stage setup) oder angemeldet.
     */
    async setupAccount(req, body) {
        if (body.pending) {
            const pending = await this.getPending(body.pending, "setup");
            return { account: await this.accounts.get(pending.accountId), pending, pendingId: body.pending, holderKey: `p:${body.pending}` };
        }
        if (req.account) return { account: req.account, pending: null, pendingId: null, holderKey: this.sessionKey(req) };
        throw new AccountError(401, "Bitte zuerst anmelden.");
    }

    // ---------- Passkey einrichten ----------

    async registerOptions(req, body) {
        const { account, holderKey } = await this.setupAccount(req, body);
        const { hostname } = AccessControl.appOrigin(req);
        const challenge = WebAuthn.challenge();
        await this.state.patch(holderKey, holder => { holder.registerChallenge = challenge; }, () => this.newHolder());

        return WebAuthn.registrationOptions({
            rpId: hostname,
            challenge,
            userHandle: account.userHandle,
            email: account.email,
            excludeIds: account.passkeys.map(passkey => passkey.id)
        });
    }

    async register(req, res, body) {
        const { account, pending, pendingId, holderKey } = await this.setupAccount(req, body);
        const challenge = await this.state.patch(holderKey, holder => {
            const value = holder?.registerChallenge ?? null;
            if (holder) delete holder.registerChallenge;
            return value;
        });
        if (!challenge) throw new AccountError(400, "Bitte den Passkey erneut anlegen.");

        const { origin, hostname } = AccessControl.appOrigin(req);
        const verified = WebAuthn.verifyRegistration(body.credential, { challenge, origin, rpId: hostname });

        const existing = await this.accounts.findByCredential(verified.id);
        if (existing) throw new AccountError(400, "Dieser Passkey ist schon eingerichtet.");

        const name = String(body.name ?? "").trim().slice(0, 60) || AccountHandler.deviceName(req);
        await this.accounts.update(account.id, data => {
            data.passkeys.push({
                id: verified.id,
                publicKey: verified.publicKey,
                alg: verified.alg,
                counter: verified.counter,
                createdAt: new Date(this.now()).toISOString(),
                lastUsedAt: null,
                name
            });
        });

        if (pending) return this.finishSetup(req, res, account.id, pendingId);
        return { ok: true };
    }

    static deviceName(req) {
        const agent = String(req.headers["user-agent"] || "");
        const system = /Windows/.test(agent) ? "Windows" : /Android/.test(agent) ? "Android"
            : /iPhone|iPad/.test(agent) ? "iPhone/iPad" : /Mac OS/.test(agent) ? "Mac" : /Linux/.test(agent) ? "Linux" : "Gerät";
        const browser = /Edg\//.test(agent) ? "Edge" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox"
            : /Safari\//.test(agent) ? "Safari" : "Browser";
        return `${browser} auf ${system}`;
    }

    /** Ablage für Einrichtungsschritte angemeldeter Nutzer (je Sitzung). */
    sessionKey(req) {
        return `s:${SessionStore.hash(req.sessionToken ?? "")}`;
    }

    newHolder() {
        return { expires: this.now() + AccountConstants.CHALLENGE_TTL_MS };
    }

    /** Geheimnis der Code-App im Klartext (verschlüsselt gespeichert; ältere Konten noch im Klartext). */
    totpSecret(account) {
        try {
            return this.secretBox.open(account?.totp?.secret ?? "", `totp:${account.id}`);
        } catch {
            throw new AccountError(400, "Die Code-App dieses Kontos kann nicht mehr geprüft werden (Schlüssel des Servers geändert). Bitte mit einem Wiederherstellungscode anmelden und die Code-App neu einrichten.");
        }
    }

    // ---------- Code-App einrichten ----------

    async totpSetup(req, body) {
        const { account, holderKey } = await this.setupAccount(req, body);
        if (account.totp) throw new AccountError(400, "Die Code-App ist schon eingerichtet.");

        const secret = Totp.createSecret();
        await this.state.patch(holderKey, holder => { holder.totpSecret = secret; }, () => this.newHolder());
        const { hostname } = AccessControl.appOrigin(req);
        return {
            secret: secret.replace(/(.{4})/g, "$1 ").trim(),
            uri: Totp.uri(secret, account.email, `${AccountConstants.TOTP_ISSUER} (${hostname})`)
        };
    }

    async totpConfirm(req, res, body) {
        const { account, pending, pendingId, holderKey } = await this.setupAccount(req, body);
        const secret = await this.countAttempt(holderKey, holder => holder.totpSecret ?? null);
        if (!secret) throw new AccountError(400, "Bitte die Code-App erneut einrichten.");

        const step = Totp.verify(secret, body.code, -1, this.now());
        if (step === null) throw new AccountError(400, "Der Code stimmt nicht. Bitte den aktuellen Code aus der App eingeben.");

        await this.state.patch(holderKey, holder => { if (holder) delete holder.totpSecret; });
        await this.accounts.update(account.id, data => {
            data.totp = { secret: this.secretBox.seal(secret, `totp:${account.id}`), enabledAt: new Date(this.now()).toISOString(), lastStep: step };
        });

        if (pending) return this.finishSetup(req, res, account.id, pendingId);
        return { ok: true };
    }

    /**
     * Fehlversuch zählen (unter Sperre). Bei zu vielen Versuchen verfällt der Eintrag.
     * @param {string} key Eintrag in this.state.
     * @param {Function} [read] Liest beim Zählen einen Wert aus dem Eintrag (z.B. das Geheimnis).
     */
    async countAttempt(key, read = () => null) {
        const result = await this.state.patch(key, holder => {
            if (!holder) return { missing: true };
            holder.attempts = (holder.attempts ?? 0) + 1;
            if (holder.attempts > AccountConstants.MAX_CODE_ATTEMPTS) {
                holder.expires = 0;
                return { blocked: true };
            }
            return { value: read(holder) };
        });
        if (result.blocked) throw new AccountError(429, "Zu viele Fehlversuche. Bitte den Link neu anfordern.");
        if (result.missing) return null;
        return result.value;
    }

    async finishSetup(req, res, accountId, pendingId) {
        await this.state.delete(`p:${pendingId}`);
        const { codes, hashes } = AccountStore.createRecoveryCodes(AccountConstants.RECOVERY_CODE_COUNT);
        await this.accounts.update(accountId, data => {
            if (!data.recoveryCodes.length) data.recoveryCodes = hashes;
        });
        const account = await this.accounts.get(accountId);
        const result = await this.complete(req, res, account);
        // Nur bei der ersten Einrichtung neue Codes zeigen
        return account.recoveryCodes[0] === hashes[0] ? { ...result, recoveryCodes: codes } : result;
    }

    // ---------- Anmelden ----------

    checkLoginLimit(req) {
        if (!this.loginLimiter.allow(AccessControl.clientIp(req))) {
            throw new AccountError(429, "Zu viele Anmeldeversuche. Bitte später erneut versuchen.");
        }
    }

    async loginOptions(req, body) {
        this.checkLoginLimit(req);
        const { hostname } = AccessControl.appOrigin(req);
        const challenge = WebAuthn.challenge();
        const challengeId = crypto.randomBytes(16).toString("base64url");
        let allowIds = [];

        if (body.pending) {
            const pending = await this.getPending(body.pending, "second-factor");
            const account = await this.accounts.get(pending.accountId);
            allowIds = account.passkeys.map(passkey => passkey.id);
            if (!allowIds.length) throw new AccountError(400, "Für dieses Konto ist kein Passkey eingerichtet.");
        }

        await this.state.set(`c:${challengeId}`, { challenge, pending: body.pending ?? null, expires: this.now() + AccountConstants.CHALLENGE_TTL_MS });
        return { challengeId, options: WebAuthn.authenticationOptions({ rpId: hostname, challenge, allowIds }) };
    }

    async passkeyLogin(req, res, body) {
        this.checkLoginLimit(req);
        const entry = await this.state.take(`c:${String(body.challengeId ?? "")}`);
        if (!entry || entry.expires <= this.now()) throw new AccountError(400, "Die Anfrage ist abgelaufen. Bitte erneut versuchen.");

        const credentialId = String(body.credential?.id ?? "");
        const account = await this.accounts.findByCredential(credentialId);
        if (!account) throw new AccountError(400, "Dieser Passkey ist hier nicht bekannt.");

        if (entry.pending) {
            const pending = await this.getPending(entry.pending, "second-factor");
            if (pending.accountId !== account.id) throw new AccountError(400, "Der Passkey gehört zu einem anderen Konto.");
            await this.state.delete(`p:${entry.pending}`);
        }

        const passkey = account.passkeys.find(item => item.id === credentialId);
        const { origin, hostname } = AccessControl.appOrigin(req);
        const verified = WebAuthn.verifyAuthentication(body.credential, { challenge: entry.challenge, origin, rpId: hostname, passkey });

        await this.accounts.update(account.id, data => {
            const stored = data.passkeys.find(item => item.id === credentialId);
            stored.counter = verified.counter;
            stored.lastUsedAt = new Date(this.now()).toISOString();
        });
        return this.complete(req, res, await this.accounts.get(account.id));
    }

    async totpLogin(req, res, body) {
        this.checkLoginLimit(req);
        const pending = await this.getPending(body.pending, "second-factor");
        const account = await this.accounts.get(pending.accountId);
        if (!account.totp) throw new AccountError(400, "Für dieses Konto ist keine Code-App eingerichtet.");

        await this.countAttempt(`p:${body.pending}`);
        const step = Totp.verify(this.totpSecret(account), body.code, account.totp.lastStep ?? -1, this.now());
        if (step === null) throw new AccountError(400, "Der Code stimmt nicht.");

        await this.state.delete(`p:${body.pending}`);
        await this.accounts.update(account.id, data => {
            data.totp.lastStep = step;
            // Ältere Konten: Geheimnis beim nächsten Anmelden verschlüsseln
            data.totp.secret = this.secretBox.seal(this.totpSecret(data), `totp:${account.id}`);
        });
        return this.complete(req, res, await this.accounts.get(account.id));
    }

    async recoveryLogin(req, res, body) {
        this.checkLoginLimit(req);
        const pending = await this.getPending(body.pending, "second-factor");
        await this.countAttempt(`p:${body.pending}`);

        const hash = AccountStore.hash(AccountStore.normalizeCode(body.code));
        const used = await this.accounts.update(pending.accountId, data => {
            const index = data.recoveryCodes.indexOf(hash);
            if (index === -1) return false;
            data.recoveryCodes.splice(index, 1);
            return true;
        });
        if (!used) throw new AccountError(400, "Der Wiederherstellungscode stimmt nicht oder wurde schon benutzt.");

        await this.state.delete(`p:${body.pending}`);
        const account = await this.accounts.get(pending.accountId);
        return { ...(await this.complete(req, res, account)), recoveryCodesLeft: account.recoveryCodes.length };
    }

    /**
     * Angemeldet: Sitzung anlegen, Dateien dieses Browsers ins Konto übernehmen.
     */
    async complete(req, res, account) {
        if (req.sessionToken) await this.sessions.remove(req.sessionToken);
        const token = await this.sessions.create(account.id);
        Cookies.append(res, this.sessions.cookie(token, AccessControl.isHttps(req)));

        await this.userStore.markAccount(account.documentsId);
        let relink = null;
        if (req.anonUserId && req.anonUserId !== account.documentsId) {
            const moved = await this.userStore.moveFiles(req.anonUserId, account.documentsId);
            if (moved > 0) relink = { from: `/documents/${req.anonUserId}/`, to: `/documents/${account.documentsId}/` };
        }

        const cancelled = Boolean(account.accessRecovery);
        await this.accounts.update(account.id, data => {
            data.lastLoginAt = new Date(this.now()).toISOString();
            data.lastSeenAt = data.lastLoginAt;
            data.accessRecovery = null;
        });
        if (cancelled) {
            await this.notify(req, account, "Wiederherstellung abgebrochen - Bewerbungsmanager", [
                "Sie haben sich mit Ihrem zweiten Schutz angemeldet. Die angeforderte Wiederherstellung des Zugangs",
                "wurde deshalb abgebrochen. Passkey und Code-App bleiben wie bisher bestehen."
            ]);
        }
        req.account = account;
        return { ok: true, email: account.email, documentsId: account.documentsId, relink };
    }

    // ---------- Verwalten (angemeldet) ----------

    /** Nur der Admin (direkt über localhost, siehe AccessControl.isAdmin). */
    requireAdmin(req, action) {
        if (!AccessControl.isAdmin(req)) throw new AccountError(404, "Unbekannte Anfrage.");
        return action();
    }

    requireAccount(req) {
        if (!req.account) throw new AccountError(401, "Bitte zuerst anmelden.");
        return req.account;
    }

    async newRecoveryCodes(req) {
        const account = this.requireAccount(req);
        const { codes, hashes } = AccountStore.createRecoveryCodes(AccountConstants.RECOVERY_CODE_COUNT);
        await this.accounts.update(account.id, data => { data.recoveryCodes = hashes; });
        return { recoveryCodes: codes };
    }

    async removePasskey(req, body) {
        const account = this.requireAccount(req);
        const remaining = account.passkeys.filter(passkey => passkey.id !== body.id);
        if (remaining.length === account.passkeys.length) throw new AccountError(404, "Passkey nicht gefunden.");
        if (!remaining.length && !account.totp) throw new AccountError(400, "Mindestens ein zweiter Faktor muss bleiben (Passkey oder Code-App).");
        await this.accounts.update(account.id, data => { data.passkeys = data.passkeys.filter(passkey => passkey.id !== body.id); });
        return { ok: true };
    }

    async removeTotp(req) {
        const account = this.requireAccount(req);
        if (!account.passkeys.length) throw new AccountError(400, "Mindestens ein zweiter Faktor muss bleiben (Passkey oder Code-App).");
        await this.accounts.update(account.id, data => { data.totp = null; });
        return { ok: true };
    }

    async logout(req, res) {
        await this.sessions.remove(req.sessionToken);
        Cookies.append(res, this.sessions.clearCookie(AccessControl.isHttps(req)));
        req.account = null;
        return { ok: true };
    }

    async deleteAccount(req, res, body) {
        const account = this.requireAccount(req);
        if (AccountStore.normalizeEmail(body.email) !== account.email) {
            throw new AccountError(400, "Zur Bestätigung bitte die E-Mail-Adresse des Kontos eingeben.");
        }

        await this.removeAccountData(account);
        Cookies.append(res, this.sessions.clearCookie(AccessControl.isHttps(req)));
        req.account = null;
        return { ok: true };
    }

    // ---------- Abgleich ----------

    async syncData(req, body) {
        const account = this.requireAccount(req);
        const records = Array.isArray(body.records) ? body.records : [];
        if (records.some(record => !record || typeof record !== "object" || typeof record.id !== "string" || !record.id || record.id.length > 100)) {
            throw new AccountError(400, "Ungültige Datensätze.");
        }
        const deleted = body.deleted && typeof body.deleted === "object" ? body.deleted : {};
        return this.sync.merge(account.id, { records, deleted });
    }
}

export class AccountError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
