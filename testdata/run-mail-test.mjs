// testdata/run-mail-test.mjs
// Prüft den Aufbau der Mails: Anrede "Guten Tag," / Gruß / Unterschrift / Fußzeile (MailLayout), HTML-Fassung als
// multipart/alternative, Anhänge, Reply-To, Absendername (Mailer.build).
import { MailLayout } from "../server/account/MailLayout.js";
import { Mailer, MailLog } from "../server/account/Mailer.js";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AdminHandler } from "../server/admin/AdminHandler.js";

Object.assign(process.env, {
    APP_URL: "https://bewerbungsmanager.dd-office.de",
    LEGAL_NAME: "Jörg Deymann", LEGAL_STREET: "Musterweg 1", LEGAL_CITY: "49716 Meppen", LEGAL_EMAIL: "kontakt@dd-office.de", LEGAL_PHONE: "",
    MAIL_SIGNATURE: "", MAIL_REPLY_TO: ""
});

const customer = MailLayout.compose({ lines: ["vielen Dank für Ihre Bestellung.", "", "  Empfänger:   Jörg Deymann", "  IBAN:        DE89 3704 0044 0532 0130 00", "", "Mehr unter https://bewerbungsmanager.dd-office.de/#/konto."] });
const owner = MailLayout.compose({ lines: ["Kopie der Rechnung RE-2026-00001."], audience: "owner" });
process.env.MAIL_SIGNATURE = "Ihr Team\nMax <Test>";
const custom = MailLayout.compose({ lines: ["Test"] });
process.env.MAIL_SIGNATURE = "";

const decode = (message, type) => {
    const match = new RegExp(`Content-Type: ${type}; charset=utf-8\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n([A-Za-z0-9+/=\\r\\n]+)`).exec(message);
    return match ? Buffer.from(match[1].replace(/\r\n/g, ""), "base64").toString("utf-8") : null;
};
const plainFrom = new Mailer({ host: "", from: "info@dd-office.de" });
const namedFrom = new Mailer({ host: "", from: "Bewerbungsmanager - Jörg Deymann <info@dd-office.de>" });
const simple = plainFrom.build({ to: "kunde@example.de", subject: "Ihre Kündigung ist bestätigt", ...customer });
const withFiles = namedFrom.build({ to: "kunde@example.de", subject: "Rechnung", ...customer, attachments: [{ filename: "RE-1.pdf", content: Buffer.from("%PDF"), contentType: "application/pdf" }] });
const textOnly = plainFrom.build({ to: "kunde@example.de", subject: "Nur Text", text: "Hallo" });
const sameReply = new Mailer({ host: "", from: "kontakt@dd-office.de" }).build({ to: "a@b.de", subject: "x", text: "y" });

// DNS-Prüfung (SPF, DKIM, DMARC) mit erfundenen Antworten
const handler = Object.create(AdminHandler.prototype);
Object.assign(process.env, { SMTP_FROM: "Bewerbungsmanager <info@dd-office.de>", SMTP_USER: "info@dd-office.de" });
const zone = {
    "dd-office.de": [["v=spf1 mx a include:_spf.webhosting.systems ~all"]],
    "key1._domainkey.dd-office.de": [["v=DKIM1; k=rsa; p=MIIBIjANBgkq"]],
    "_dmarc.dd-office.de": [["v=DMARC1; p=none"]]
};
const resolver = async name => { if (zone[name]) return zone[name]; throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }); };
const dnsOk = await handler.mailDns(resolver);
const dnsMissing = await handler.mailDns(async () => { throw new Error("ENOTFOUND"); });
process.env.SMTP_USER = "postfach@andere.de";
const dnsMismatch = await handler.mailDns(resolver);

// Mail-Protokoll: jeder Versuch mit Empfänger, Betreff, Anhängen und Ergebnis (hier ohne Mailserver: "outbox")
const logDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-maillog-"));
MailLog.file = path.join(logDir, "mail-log.json");
const outbox = new Mailer({ host: "", outboxDir: path.join(logDir, "mail"), log: () => {} });
await Promise.all([
    outbox.send({ to: "kunde@web.de", subject: "Erste", text: "a", attachments: [{ filename: "RK-1.pdf", content: Buffer.alloc(2048) }] }),
    outbox.send({ to: "kunde@web.de", subject: "Zweite", text: "b" })
]);
const failing = new Mailer({ host: "127.0.0.1", port: 1, tls: "none", log: () => {} });
failing.timeoutMs = 2000;
await failing.send({ to: "kunde@web.de", subject: "Dritte", text: "c" }).catch(() => {});
const mailLog = await MailLog.read();
await fs.rm(logDir, { recursive: true, force: true });

// Abbestellbare Mails: Kopfzeilen List-Unsubscribe (nur https) und One-Click (RFC 8058)
const withUnsubscribe = plainFrom.build({ to: "kunde@web.de", subject: "Wartung", text: "x", unsubscribe: "https://bewerbungsmanager.dd-office.de/api/mail/unsubscribe?t=service&k=ab.cd" });
const unsubscribeNoHttps = plainFrom.build({ to: "kunde@web.de", subject: "Wartung", text: "x", unsubscribe: "http://localhost/x" });

// Beschriftete Links, schmale Bildschirme, Fußzeile ohne Umbruch innerhalb der Abschnitte
const labeled = MailLayout.compose({ lines: ["Abbestellen geht mit einem Klick:", "[Abbestellen](https://bewerbungsmanager.dd-office.de/#/abbestellen/service/ab.cd?x=1&y=2)"] });

const checks = [
    ["Mail-Protokoll: jede Mail mit Empfänger, Betreff, Anhängen (KB) und Ergebnis, neueste zuerst, auch Fehler", mailLog.length === 3 && mailLog[0].subject === "Dritte" && mailLog[0].result === "error" && Boolean(mailLog[0].reply) && mailLog.some(entry => entry.subject === "Erste" && entry.result === "outbox" && entry.attachments[0] === "RK-1.pdf (2 KB)") && mailLog.every(entry => entry.to === "kunde@web.de" && !("text" in entry))],
    ["Spam-Schutz-Prüfung: SPF, DKIM (key1) und DMARC erkannt", dnsOk.ok && dnsOk.dkim.join() === "key1" && /✓ SPF/.test(dnsOk.message) && /✓ DKIM/.test(dnsOk.message) && /✓ DMARC/.test(dnsOk.message)],
    ["Spam-Schutz-Prüfung: fehlende Einträge mit konkreter Anleitung, abweichende Postfach-Domain gemeldet", !dnsMissing.ok && /✗ DKIM fehlt - WEB.DE verlangt DKIM/.test(dnsMissing.message) && /key1._domainkey.webhosting.systems/.test(dnsMissing.message) && !dnsMismatch.ok && /verschiedene Domains/.test(dnsMismatch.message)],
    ["Kunde: 'Guten Tag,' - Inhalt - 'Mit freundlichen Grüßen' - Unterschrift wie gewünscht", customer.text.startsWith("Guten Tag,\n\nvielen Dank") && customer.text.includes("Mit freundlichen Grüßen\n\nIhr Bewerbungsmanager-Team\nJörg Deymann\nbewerbungsmanager.dd-office.de")],
    ["Kunde: Fußzeile mit Anschrift, Kontakt und Impressum", customer.text.includes("Jörg Deymann · Musterweg 1 · 49716 Meppen") && customer.text.includes("kontakt@dd-office.de") && customer.text.includes("Impressum: https://bewerbungsmanager.dd-office.de/#/impressum")],
    ["Betreiber: 'Hallo,' und Hinweis automatische Nachricht, keine Kunden-Unterschrift", owner.text.startsWith("Hallo,") && owner.text.includes("Automatische Nachricht") && !owner.text.includes("Mit freundlichen Grüßen")],
    ["Eigene Unterschrift (MAIL_SIGNATURE), im HTML maskiert", custom.text.includes("Ihr Team\nMax <Test>") && custom.html.includes("Max &lt;Test&gt;") && !custom.html.includes("<Test>")],
    ["HTML: Absätze, klickbare Links, Bankdaten als Tabelle, keine Bilder/externen Inhalte", customer.html.includes('<a href="https://bewerbungsmanager.dd-office.de/#/konto"') && /<td[^>]*>Empfänger:<\/td><td[^>]*>Jörg Deymann<\/td>/.test(customer.html) && !/<img|<script|src=/.test(customer.html)],
    ["Mail: multipart/alternative mit Text und HTML, Content-Language, Reply-To an die Kontaktadresse", /Content-Type: multipart\/alternative/.test(simple) && decode(simple, "text/plain") === customer.text && decode(simple, "text/html") === customer.html && /\r\nContent-Language: de\r\n/.test(simple) && /\r\nReply-To: kontakt@dd-office.de\r\n/.test(simple)],
    ["Absender ohne Namen bekommt 'Bewerbungsmanager', mit Namen bleibt er (UTF-8 kodiert)", /^From: Bewerbungsmanager <info@dd-office.de>\r$/m.test(simple) && /From: =\?UTF-8\?B\?/.test(withFiles) && Buffer.from(/From: =\?UTF-8\?B\?([^?]+)\?=/.exec(withFiles)[1], "base64").toString() === "Bewerbungsmanager - Jörg Deymann"],
    ["Mit Anhang: multipart/mixed um die Alternative, Anhang dabei", /Content-Type: multipart\/mixed/.test(withFiles) && /Content-Type: multipart\/alternative/.test(withFiles) && /filename="RE-1.pdf"/.test(withFiles) && decode(withFiles, "text/html") === customer.html],
    ["Abbestellbar: List-Unsubscribe mit https-Link und One-Click, ohne https keine Kopfzeile", /\r\nList-Unsubscribe: <https:\/\/bewerbungsmanager\.dd-office\.de\/api\/mail\/unsubscribe\?t=service&k=ab\.cd>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n/.test(withUnsubscribe) && !/List-Unsubscribe/.test(unsubscribeNoHttps)],
    ["Beschrifteter Link: im HTML nur \"Abbestellen\" sichtbar, im Text mit Adresse", labeled.html.includes('<a href="https://bewerbungsmanager.dd-office.de/#/abbestellen/service/ab.cd?x=1&amp;y=2" style="color:#1d4ed8;font-weight:bold">Abbestellen</a>') && !labeled.html.includes(">https://bewerbungsmanager.dd-office.de/#/abbestellen") && labeled.text.includes("Abbestellen: https://bewerbungsmanager.dd-office.de/#/abbestellen/service/ab.cd?x=1&y=2")],
    ["Schmale Bildschirme: volle Breite (Tabelle 100 %), lange Adressen brechen um; Fußzeile nur an den Punkten umbrechen, Impressum als Link", /<table role="presentation" width="100%"/.test(customer.html) && /x-apple-disable-message-reformatting/.test(customer.html) && /word-break:break-all/.test(customer.html) && customer.html.includes('<span style="white-space:nowrap">Musterweg 1</span> · <span style="white-space:nowrap">49716 Meppen</span>') && customer.html.includes('>Impressum</a>') && !customer.html.includes(">https://bewerbungsmanager.dd-office.de/#/impressum<")],
    ["Nur Text weiterhin möglich; Reply-To fehlt, wenn gleich dem Absender", !/multipart/.test(textOnly) && decode(textOnly, "text/plain") === "Hallo" && !/Reply-To/.test(sameReply)]
];
let failed = 0;
for (const [name, ok] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "OK    " : "FEHLER"} | ${name}`);
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} TESTS FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
