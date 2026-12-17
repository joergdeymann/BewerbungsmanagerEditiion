// server/account/MailPreferences.js
import crypto from "node:crypto";
import { AccountConstants } from "./AccountConstants.js";

/**
 * Abbestellbare E-Mails (AccountConstants.MAIL_TOPICS, z.B. "service" = Wartung und Neuerungen).
 *
 * - Am Konto: mailOptOut = ["service", ...] (abbestellte Arten; Standard: alles an) und mailKey (Zufallswert für den
 *   Abbestell-Link, wird beim ersten Versand angelegt). Schlüssel im Link: "<Konto-Id>.<mailKey>".
 * - Abbestellen ohne Anmeldung: Seite #/abbestellen/<art>/<schlüssel> (bestellt beim Öffnen ab) und RFC 8058 "One-Click"
 *   (POST /api/mail/unsubscribe?k=...&t=... vom Mailprogramm, Kopfzeile List-Unsubscribe).
 * - Ein GET auf /api/mail/unsubscribe ändert selbst nichts (Virenscanner rufen Links vorab auf), sondern leitet zur Seite.
 */
export class MailPreferences {
    static topic(id) {
        return AccountConstants.MAIL_TOPICS.find(topic => topic.id === id) ?? null;
    }

    static wants(account, topic) {
        return !(account?.mailOptOut ?? []).includes(topic);
    }

    /** Für "Mein Konto → E-Mails". */
    static topics(account) {
        return AccountConstants.MAIL_TOPICS.map(topic => ({ ...topic, enabled: MailPreferences.wants(account, topic.id) }));
    }

    /** Schlüssel für den Abbestell-Link (legt ihn beim ersten Mal am Konto an). */
    static async key(accounts, account) {
        let key = account.mailKey;
        if (!key) {
            key = crypto.randomBytes(24).toString("base64url");
            await accounts.update(account.id, data => { data.mailKey ??= key; });
            key = (await accounts.get(account.id)).mailKey;
        }
        return `${account.id}.${key}`;
    }

    /** Konto zum Schlüssel aus dem Link (oder null). */
    static async resolve(accounts, value) {
        const match = /^([a-f0-9]{32})\.([A-Za-z0-9_-]{20,64})$/.exec(String(value ?? ""));
        if (!match) return null;
        const account = await accounts.get(match[1]).catch(() => null);
        if (!account?.mailKey) return null;
        const a = Buffer.from(account.mailKey);
        const b = Buffer.from(match[2]);
        return a.length === b.length && crypto.timingSafeEqual(a, b) ? account : null;
    }

    /** Arten setzen: { service: false } bestellt ab, { service: true } wieder an. Unbekannte Arten werden ignoriert. */
    static async set(accounts, accountId, changes) {
        await accounts.update(accountId, data => {
            const off = new Set(data.mailOptOut ?? []);
            for (const [id, enabled] of Object.entries(changes ?? {})) {
                if (!MailPreferences.topic(id)) continue;
                if (enabled) off.delete(id);
                else off.add(id);
            }
            data.mailOptOut = [...off];
        });
        return MailPreferences.topics(await accounts.get(accountId));
    }

    /** "j•••@gmx.de" - damit man auf der Abbestell-Seite sieht, welche Adresse gemeint ist. */
    static mask(email) {
        const [name, domain] = String(email ?? "").split("@");
        return domain ? `${name.slice(0, 1)}•••@${domain}` : "";
    }

    /** Links für eine Mail: Seite zum Abbestellen und Adresse für die Kopfzeile List-Unsubscribe. */
    static links(origin, topic, key) {
        const base = String(origin ?? "").replace(/\/$/, "");
        return {
            page: `${base}/#/abbestellen/${topic}/${key}`,
            oneClick: `${base}/api/mail/unsubscribe?t=${encodeURIComponent(topic)}&k=${encodeURIComponent(key)}`
        };
    }
}
