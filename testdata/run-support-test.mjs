// testdata/run-support-test.mjs - Support: nur eigene Anfragen, Admin sieht alle, Antworten, Einstufung, Glocke
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { SupportHandler } from "../server/support/SupportHandler.js";
import { SupportStore } from "../server/support/SupportStore.js";

let ok = 0;
let fails = 0;
const check = (name, condition) => {
    if (condition) ok++;
    else {
        fails++;
        console.log(`FEHLER: ${name}`);
    }
};

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "support-"));
const mails = [];
const mailer = { send: async mail => { mails.push(mail); return { sent: true }; } };
const accounts = { get: async id => (id === "acc1" ? { id, email: "konto@beispiel.de" } : null) };
let now = Date.parse("2026-12-18T10:00:00Z");
const handler = new SupportHandler({ dataDir: dir, getMailer: () => mailer, accounts, now: () => now });

async function call(pathname, { method = "GET", body = null, account = null, anon = null, admin = false, site = "same-origin" } = {}) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, {
        method, url: pathname,
        headers: { host: "localhost:3000", "sec-fetch-site": site },
        socket: { remoteAddress: admin ? "127.0.0.1" : "203.0.113.5" },
        account, anonUserId: anon, adminSession: admin ? { ok: true } : null
    });
    let status = 0;
    let text = "";
    const res = { writeHead(code) { status = code; }, end(data) { text = data ?? ""; }, setHeader() {} };
    const handled = await handler.handle(req, res, pathname, method);
    return { handled, status, data: text ? JSON.parse(text) : null };
}

process.env.LEGAL_EMAIL = "betreiber@beispiel.de";

// Anfrage ohne Anmeldung (Browser-Kennung) und mit Konto
const anonCreate = await call("/api/support", { method: "POST", anon: "u-anon-1", body: { subject: "Import\nklappt nicht", text: "Beim Import passiert nichts.", email: "gast@beispiel.de", appVersion: "1.00.0118" } });
const accountCreate = await call("/api/support", { method: "POST", account: { id: "acc1", email: "konto@beispiel.de" }, anon: "u-x", body: { subject: "Rechnung", text: "Wo finde ich die Rechnung?", email: "ignoriert@beispiel.de" } });
await new Promise(resolve => setTimeout(resolve, 50));
check("Anfrage anlegen (ohne Anmeldung mit E-Mail, mit Konto); Betreff einzeilig; Admin per Mail ohne Text benachrichtigt",
    anonCreate.status === 200 && anonCreate.data.ticket.subject === "Import klappt nicht" && anonCreate.data.ticket.email === "gast@beispiel.de"
    && accountCreate.status === 200 && accountCreate.data.ticket.email === ""
    && mails.length === 2 && mails[0].to === "betreiber@beispiel.de" && !mails[0].text.includes("Beim Import passiert nichts"));

const empty = await call("/api/support", { method: "POST", anon: "u-anon-1", body: { subject: "x", text: "   " } });
const badMail = await call("/api/support", { method: "POST", anon: "u-anon-1", body: { subject: "x", text: "y", email: "kein-mail" } });
const noOwner = await call("/api/support", { method: "POST", body: { subject: "x", text: "y" } });
const foreign = await call("/api/support", { method: "POST", anon: "u-anon-1", site: "cross-site", body: { subject: "x", text: "y" } });
check("Leerer Text, ungültige E-Mail, ohne Kennung, fremde Seite abgelehnt",
    empty.status === 400 && badMail.status === 400 && noOwner.status === 400 && foreign.status === 403);

// Jeder sieht nur seine eigenen
const anonList = await call("/api/support", { anon: "u-anon-1" });
const otherList = await call("/api/support", { anon: "u-anon-2" });
const accList = await call("/api/support", { account: { id: "acc1", email: "konto@beispiel.de" }, anon: "u-other" });
const anonId = anonCreate.data.ticket.id;
const accId = accountCreate.data.ticket.id;
const steal = await call("/api/support/reply", { method: "POST", anon: "u-anon-2", body: { id: anonId, text: "fremd" } });
check("Nur eigene Anfragen sichtbar und beantwortbar (Konto und Browser getrennt), keine Besitzerkennung in der Antwort",
    anonList.data.tickets.length === 1 && anonList.data.tickets[0].id === anonId && !("owner" in anonList.data.tickets[0])
    && otherList.data.tickets.length === 0 && accList.data.tickets.length === 1 && accList.data.tickets[0].id === accId
    && steal.status === 404);

// Admin: nur Admin, Glocke, Antwort
const notAdmin = await call("/api/admin/support", { anon: "u-anon-1" });
const count1 = await call("/api/admin/support/count", { admin: true });
const adminList = await call("/api/admin/support", { admin: true });
check("Admin-Liste nur für den Admin; Glocke zählt 2 wartende; neue Anfragen unbeantwortet",
    notAdmin.status === 403 && count1.data.open === 2 && adminList.data.tickets.length === 2
    && adminList.data.tickets.every(ticket => ticket.label === "unanswered" && ticket.waiting));

mails.length = 0;
now += 60000;
const reply = await call("/api/admin/support/reply", { method: "POST", admin: true, body: { id: anonId, text: "Bitte neu laden.\nDanach geht es." } });
const replyAcc = await call("/api/admin/support/reply", { method: "POST", admin: true, body: { id: accId, text: "Unter Konto." } });
const anonAfter = await call("/api/support", { anon: "u-anon-1" });
const count2 = await call("/api/admin/support/count", { admin: true });
check("Antwort des Admins: beim Benutzer ungelesen (Glocke), Mail an angegebene bzw. Kontoadresse mit Text, Einstufung offen, Glocke 0",
    reply.data.mailed === true && replyAcc.data.mailed === true && mails.map(mail => mail.to).join() === "gast@beispiel.de,konto@beispiel.de"
    && mails[0].text.includes("Danach geht es.") && anonAfter.data.unread === 1 && anonAfter.data.tickets[0].status === "answered"
    && reply.data.ticket.label === "open" && count2.data.open === 0);

await call("/api/support/read", { method: "POST", anon: "u-anon-1", body: { id: anonId } });
const userReply = await call("/api/support/reply", { method: "POST", anon: "u-anon-1", body: { id: anonId, text: "Danke, klappt!" } });
const anonRead = await call("/api/support", { anon: "u-anon-1" });
const afterUser = (await call("/api/admin/support", { admin: true })).data.tickets.find(ticket => ticket.id === anonId);
check("Benutzer liest und antwortet: wieder unbeantwortet, Glocke beim Admin",
    userReply.status === 200 && anonRead.data.unread === 0 && afterUser.label === "unanswered" && afterUser.waiting
    && (await call("/api/admin/support/count", { admin: true })).data.open === 1);

// Einstufung
const urgent = await call("/api/admin/support/label", { method: "POST", admin: true, body: { id: accId, label: "urgent" } });
await call("/api/support/reply", { method: "POST", account: { id: "acc1", email: "konto@beispiel.de" }, body: { id: accId, text: "Noch eine Frage" } });
const stillUrgent = (await call("/api/admin/support", { admin: true })).data.tickets.find(ticket => ticket.id === accId);
const done = await call("/api/admin/support/label", { method: "POST", admin: true, body: { id: anonId, label: "done" } });
const userSeesDone = (await call("/api/support", { anon: "u-anon-1" })).data.tickets[0];
const sorted = (await call("/api/admin/support", { admin: true })).data.tickets.map(ticket => ticket.label);
const invalid = await call("/api/admin/support/label", { method: "POST", admin: true, body: { id: accId, label: "egal" } });
const reopenByUser = await call("/api/support/reply", { method: "POST", anon: "u-anon-1", body: { id: anonId, text: "Doch nicht" } });
const reopened = (await call("/api/admin/support", { admin: true })).data.tickets.find(ticket => ticket.id === anonId);
check("Einstufen: dringend bleibt bei neuer Nachricht, erledigt schließt (Benutzer sieht Erledigt), Sortierung dringend zuerst, ungültig abgelehnt, neue Nachricht öffnet wieder",
    urgent.data.ticket.label === "urgent" && stillUrgent.label === "urgent" && stillUrgent.waiting
    && done.data.ticket.label === "done" && userSeesDone.status === "closed" && sorted.join() === "urgent,done"
    && invalid.status === 400 && reopenByUser.status === 200 && reopened.label === "unanswered" && reopened.status === "open");

// Löschen, Grenzen, Aufräumen
const del = await call("/api/admin/support/delete", { method: "POST", admin: true, body: { id: accId } });
const accGone = await call("/api/support", { account: { id: "acc1", email: "konto@beispiel.de" } });
const store = new SupportStore({ dataDir: dir, now: () => now + 400 * 24 * 60 * 60 * 1000 });
const removed = await store.cleanup();
const limited = new SupportHandler({ dataDir: dir, now: () => now });
const results = [];
for (let i = 0; i < 6; i++) results.push((await (async () => {
    const req = Readable.from([Buffer.from(JSON.stringify({ subject: `S${i}`, text: "t" }))]);
    Object.assign(req, { method: "POST", url: "/api/support", headers: { host: "localhost", "sec-fetch-site": "same-origin" }, socket: { remoteAddress: "203.0.113.9" }, anonUserId: "u-spam" });
    let status = 0;
    await limited.handle(req, { writeHead(code) { status = code; }, end() {}, setHeader() {} }, "/api/support", "POST");
    return status;
})()));
check("Löschen durch Admin; nach 12 Monaten ohne Aktivität gelöscht; höchstens 5 neue Anfragen je Stunde",
    del.data.ok === true && accGone.data.tickets.length === 0 && removed === 1 && results.slice(0, 5).every(status => status === 200) && results[5] === 429);

// Online-Anzeige und Live-Sitzung (beide online: keine Grenze, keine Mails bei jedem Hin und Her)
{
    const liveDir = await fs.mkdtemp(path.join(os.tmpdir(), "support-live-"));
    let clock = Date.parse("2026-12-18T12:00:00Z");
    const liveMails = [];
    const live = new SupportHandler({ dataDir: liveDir, getMailer: () => ({ send: async mail => { liveMails.push(mail); return {}; } }), now: () => clock });
    const run = async (pathname, options = {}) => {
        const { method = "GET", body = null, anon = null, admin = false } = options;
        const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
        Object.assign(req, { method, url: pathname, headers: { host: "localhost", "sec-fetch-site": "same-origin" }, socket: { remoteAddress: admin ? "127.0.0.1" : "203.0.113.7" }, anonUserId: anon, adminSession: admin ? { ok: true } : null });
        let status = 0;
        let text = "";
        await live.handle(req, { writeHead(code) { status = code; }, end(data) { text = data ?? ""; }, setHeader() {} }, pathname.split("?")[0], method);
        return { status, data: text ? JSON.parse(text) : null };
    };
    const created = await run("/api/support", { method: "POST", anon: "u-live", body: { subject: "Live", text: "Hallo", email: "live@beispiel.de" } });
    const id = created.data.ticket.id;
    const offline = (await run("/api/admin/support", { admin: true })).data.tickets[0].presence;
    await run("/api/support?window=1", { anon: "u-live" });
    const userSeesAdmin0 = (await run("/api/support?window=1", { anon: "u-live" })).data.supportOnline;
    const online = (await run("/api/admin/support?panel=1", { admin: true })).data.tickets[0].presence;
    const userSeesAdmin = (await run("/api/support?window=1", { anon: "u-live" })).data.supportOnline;
    liveMails.length = 0;
    const statuses = [];
    for (let i = 0; i < 70; i++) {
        statuses.push((await run("/api/support/reply", { method: "POST", anon: "u-live", body: { id, text: `Nachricht ${i}` } })).status);
        statuses.push((await run("/api/admin/support/reply", { method: "POST", admin: true, body: { id, text: `Antwort ${i}` } })).status);
    }
    const adminReply = await run("/api/admin/support/reply", { method: "POST", admin: true, body: { id, text: "noch eine" } });
    const liveMailCount = liveMails.length;
    clock += 60 * 1000;
    const later = (await run("/api/admin/support", { admin: true })).data.tickets[0];
    const offlineReply = await run("/api/admin/support/reply", { method: "POST", admin: true, body: { id, text: "Später per Mail" } });
    const userOffline = (await run("/api/support/reply", { method: "POST", anon: "u-live", body: { id, text: "x" } })).status;
    check("Online: Benutzer mit offenem Fenster, Admin mit offener Liste; Live-Sitzung ohne Grenze (140 Nachrichten), ohne Mails; danach offline mit Mail und wieder Grenze",
        offline.online === false && userSeesAdmin0 === false && online.online === true && online.window === true && userSeesAdmin === true
        && statuses.every(status => status === 200) && liveMailCount === 0 && adminReply.data.live === true && adminReply.data.mailed === false
        && later.presence.online === false && later.presence.lastSeen && later.messages.length === 142
        && offlineReply.data.mailed === true && liveMails.length === 1 && userOffline === 400);
    await fs.rm(liveDir, { recursive: true, force: true });
}

// Abbestellen der Benachrichtigung und Moderatoren
{
    const modDir = await fs.mkdtemp(path.join(os.tmpdir(), "support-mod-"));
    const store = {
        acc1: { id: "a".repeat(32), email: "kunde@beispiel.de", passkeys: [], mailOptOut: [] },
        mod: { id: "b".repeat(32), email: "mod@beispiel.de", passkeys: [], totp: null },
        mod2: { id: "c".repeat(32), email: "mod2@beispiel.de", passkeys: [{ id: "p" }] }
    };
    const byId = id => Object.values(store).find(account => account.id === id) ?? null;
    const accountStore = {
        get: async id => byId(id),
        findByEmail: async email => Object.values(store).find(account => account.email === email) ?? null,
        update: async (id, change) => { change(byId(id)); return byId(id); }
    };
    const modMails = [];
    const support = new SupportHandler({ dataDir: modDir, getMailer: () => ({ send: async mail => { modMails.push(mail); return {}; } }), accounts: accountStore, now: () => now });
    const run = async (pathname, { method = "GET", body = null, account = null, anon = null, admin = false } = {}) => {
        const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
        Object.assign(req, { method, url: pathname, headers: { host: "localhost", "sec-fetch-site": "same-origin" }, socket: { remoteAddress: admin ? "127.0.0.1" : "203.0.113.8" }, account, anonUserId: anon, adminSession: admin ? { ok: true } : null });
        let status = 0;
        let text = "";
        await support.handle(req, { writeHead(code) { status = code; }, end(data) { text = data ?? ""; }, setHeader() {} }, pathname.split("?")[0], method);
        return { status, data: text ? JSON.parse(text) : null };
    };
    const anonTicket = (await run("/api/support", { method: "POST", anon: "u-m1", body: { subject: "Ohne Konto", text: "Hallo", email: "gast2@beispiel.de" } })).data.ticket;
    const accTicket = (await run("/api/support", { method: "POST", account: store.acc1, body: { subject: "Mit Konto", text: "Hallo" } })).data.ticket;
    await new Promise(resolve => setTimeout(resolve, 30));
    modMails.length = 0;
    await run("/api/admin/support/reply", { method: "POST", admin: true, body: { id: anonTicket.id, text: "Antwort 1" } });
    const anonMail = modMails.at(-1);
    const keyMatch = /abbestellen\/support\/([^\s)"<]+)/.exec(anonMail.text);
    const info = await support.unsubscribe("support", keyMatch?.[1], "off");
    modMails.length = 0;
    const noMail = await run("/api/admin/support/reply", { method: "POST", admin: true, body: { id: anonTicket.id, text: "Antwort 2" } });
    const wrongKey = await support.unsubscribe("support", `${anonTicket.id}.xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`, "off");
    await run("/api/admin/support/reply", { method: "POST", admin: true, body: { id: accTicket.id, text: "Konto-Antwort" } });
    const accMail = modMails.at(-1);
    store.acc1.mailOptOut = ["support"];
    const accNoMail = await run("/api/admin/support/reply", { method: "POST", admin: true, body: { id: accTicket.id, text: "Noch eine" } });
    check("Benachrichtigung abbestellbar: Link und List-Unsubscribe in der Mail, ohne Konto per Schlüssel der Anfrage, mit Konto über die Art \"support\"",
        anonMail.unsubscribe?.includes("t=support") && keyMatch && info?.enabled === false && info.email === "g•••@beispiel.de"
        && noMail.data.mailed === false && wrongKey === null
        && accMail?.to === "kunde@beispiel.de" && accMail.unsubscribe?.includes(store.acc1.id) && accNoMail.data.mailed === false);

    // Moderatoren
    const notAdminAdd = await run("/api/moderator/support", { account: store.mod });
    const add = await run("/api/admin/support/moderators/add", { method: "POST", admin: true, body: { email: "mod@beispiel.de", name: "Anna" } });
    const add2 = await run("/api/admin/support/moderators/add", { method: "POST", admin: true, body: { email: "mod2@beispiel.de", name: "Ben" } });
    const unknown = await run("/api/admin/support/moderators/add", { method: "POST", admin: true, body: { email: "keiner@beispiel.de", name: "X" } });
    const invited = await run("/api/moderator/support", { account: store.mod });
    const me = (await run("/api/support", { account: store.mod })).data.moderator;
    await run("/api/moderator/accept", { method: "POST", account: store.mod, body: {} });
    const noFactor = await run("/api/moderator/support", { account: store.mod });
    store.mod.totp = { secret: "x" };
    const list = await run("/api/moderator/support?panel=1&open=" + accTicket.id, { account: store.mod });
    await run("/api/moderator/accept", { method: "POST", account: store.mod2, body: {} });
    const list2 = (await run("/api/moderator/support?panel=1", { account: store.mod2 })).data;
    const modDelete = await run("/api/moderator/support/delete", { method: "POST", account: store.mod, body: { id: accTicket.id } });
    const modManage = await run("/api/moderator/support/moderators/add", { method: "POST", account: store.mod, body: { email: "x@beispiel.de", name: "x" } });
    const modReply = await run("/api/moderator/support/reply", { method: "POST", account: store.mod, body: { id: anonTicket.id, text: "Von Anna" } });
    const userView = (await run("/api/support", { anon: "u-m1" })).data.tickets[0].messages.at(-1);
    const adminView = (await run("/api/admin/support", { admin: true })).data.tickets.find(ticket => ticket.id === anonTicket.id).messages.at(-1);
    const mods = (await run("/api/admin/support/moderators", { admin: true })).data.moderators;
    const outsider = await run("/api/moderator/support", { account: store.acc1 });
    check("Moderatoren: nur eingeladene Konten, erst nach Zustimmung und mit zweitem Faktor; ohne E-Mail der Kunden; kein Löschen, keine Verwaltung; Name nur für den Support sichtbar; \"auch offen bei\"",
        notAdminAdd.status === 403 && add.status === 200 && add2.status === 200 && unknown.status === 404
        && invited.status === 403 && me.invited && !me.accepted && noFactor.status === 403
        && list.status === 200 && list.data.tickets.every(ticket => ticket.email === "") && list.data.tickets.find(ticket => ticket.id === anonTicket.id).hasEmail === true
        && list2.tickets.find(ticket => ticket.id === accTicket.id).viewers.join() === "Anna" && list2.staff.length === 2
        && modDelete.status === 403 && modManage.status === 403 && modReply.status === 200
        && !("by" in userView) && adminView.by?.name === "Anna"
        && mods.find(entry => entry.name === "Anna").answers === 1 && mods.every(entry => entry.secured) && outsider.status === 403
        && modMails.some(mail => mail.to === "mod@beispiel.de" && /Einladung/.test(mail.subject)));
    const leave = await run("/api/moderator/leave", { method: "POST", account: store.mod2, body: {} });
    const afterLeave = await run("/api/moderator/support", { account: store.mod2 });
    const removed = await run("/api/admin/support/moderators/remove", { method: "POST", admin: true, body: { accountId: store.mod.id } });
    const afterRemove = await run("/api/moderator/support", { account: store.mod });
    check("Moderator kann die Rolle abgeben, Admin kann entfernen",
        leave.status === 200 && afterLeave.status === 403 && removed.data.moderators.length === 0 && afterRemove.status === 403);
    await fs.rm(modDir, { recursive: true, force: true });
}

const other = await call("/api/irgendwas", { anon: "u-anon-1" });
check("Andere Pfade nicht behandelt", other.handled === false);

await fs.rm(dir, { recursive: true, force: true });
console.log(`${ok} OK, ${fails} Fehler`);
process.exit(fails ? 1 : 0);
