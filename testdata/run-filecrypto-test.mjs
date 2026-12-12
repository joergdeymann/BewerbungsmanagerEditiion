// testdata/run-filecrypto-test.mjs
// Prüft die Verschlüsselung hochgeladener Dateien je Benutzer (server/FileCrypto.js): eigener Schlüssel je
// Benutzer, Upload liegt verschlüsselt auf der Platte, nur der Besitzer bekommt den Inhalt, ein anderer
// Benutzer kann die Datei auch mit Zugriff auf die Platte nicht mit seinem Schlüssel entschlüsseln, Löschen
// macht Sicherungskopien unlesbar, alte Formate werden umgestellt.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { FileCrypto } from "../server/FileCrypto.js";
import { UserStore } from "../server/UserStore.js";
import { UserSession } from "../server/UserSession.js";
import { DocumentHandler } from "../server/DocumentHandler.js";
import { StaticFileHandler } from "../server/StaticFileHandler.js";

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bm-crypto-"));
const logs = [];
const documentsDir = path.join(tempDir, "documents");
const crypto = new FileCrypto({ dataDir: path.join(tempDir, "data"), documentsDir, envKey: null, log: message => logs.push(message) });
const store = new UserStore(tempDir, Date.now, { crypto });
const documents = new DocumentHandler(tempDir, store);
const staticFiles = new StaticFileHandler(tempDir, 0, store);
const user = UserSession.idFor("c".repeat(43));
const other = UserSession.idFor("d".repeat(43));
const content = Buffer.from("%PDF-1.4 Lebenslauf Erika Mustermann, geheime Telefonnummer 0171 1234567");

const upload = async (userId, body, name) => {
    const req = Readable.from([body]);
    req.headers = { "x-original-filename": encodeURIComponent(name) };
    req.socket = { remoteAddress: "203.0.113.9" };
    req.userId = userId;
    const res = { status: 0, body: null, writeHead(status) { this.status = status; }, end(text) { this.body = JSON.parse(text); } };
    await documents.handleUploadDocument(req, res);
    return res;
};
const serve = async (userId, url) => {
    const res = { status: 0, headers: null, body: null, writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
    const handled = await staticFiles.serveStaticFile({ url, headers: {}, socket: { remoteAddress: "203.0.113.9" }, userId }, res);
    return handled ? res : { status: 404 };
};
const fails = async fn => { try { await fn(); return false; } catch { return true; } };

// Upload zweier Benutzer
const uploadRes = await upload(user, content, "Lebenslauf.pdf");
const otherUpload = await upload(other, Buffer.from("Datei des anderen Benutzers"), "Anschreiben.pdf");
const link = uploadRes.body?.link ?? "";
const filePath = path.join(tempDir, link);
const name = path.basename(filePath);
const onDisk = await fs.readFile(filePath);
const userKeyFile = await fs.readFile(path.join(documentsDir, user, ".key"));
const otherKeyFile = await fs.readFile(path.join(documentsDir, other, ".key"));
const keyMode = (await fs.stat(path.join(documentsDir, user, ".key"))).mode & 0o777;

// Ausliefern
const served = await serve(user, link);
const foreign = await serve(other, link);
const keyServed = await serve(user, `/documents/${user}/.key`);

// Anderer Benutzer: auch mit der Datei in der Hand kein Entschlüsseln mit seinem Schlüssel
const userKey = await crypto.userKey(user);
const otherKey = await crypto.userKey(other);
const otherKeyFails = await fails(async () => FileCrypto.open(otherKey, `${user}/${name}`, onDisk));
const otherAadFails = await fails(async () => FileCrypto.open(otherKey, `${other}/${name}`, onDisk));
// Datei in den Ordner des anderen Benutzers kopiert: wird nicht ausgeliefert (anderer Schlüssel, andere AAD)
await fs.copyFile(filePath, path.join(documentsDir, other, name));
const planted = await serve(other, `/documents/${other}/${name}`);
// Schlüsseldatei des Benutzers in den Ordner des anderen kopiert: an die Benutzer-Id gebunden
const swappedKeyFails = await fails(async () => FileCrypto.open(await crypto.key(), `bm-user-key:${other}`, userKeyFile));

// Hauptschlüssel
const keyFile = path.join(tempDir, "data", FileCrypto.KEY_FILE);
const keyText = (await fs.readFile(keyFile, "utf-8")).trim();
const second = new FileCrypto({ dataDir: path.join(tempDir, "data"), documentsDir, envKey: null, log: () => {} });
const secondDecrypt = await second.readFile(filePath);
const wrongMaster = new FileCrypto({ dataDir: path.join(tempDir, "other"), documentsDir, envKey: Buffer.alloc(32, 7).toString("base64"), log: () => {} });
const wrongMasterFails = await fails(() => wrongMaster.readFile(filePath));
const badEnvFails = await fails(() => new FileCrypto({ dataDir: tempDir, envKey: "zu-kurz", log: () => {} }).key());
const hexKey = await new FileCrypto({ dataDir: tempDir, envKey: "ab".repeat(32), log: () => {} }).key();

// Manipulation
const tampered = Buffer.from(onDisk);
tampered[30] ^= 0x01;
const tamperFails = await fails(() => crypto.decrypt(tampered, name, user));
const renameFails = await fails(() => crypto.decrypt(onDisk, "anderer-name.pdf", user));
const twiceA = await crypto.encrypt(content, "x.pdf", user);
const twiceB = await crypto.encrypt(content, "x.pdf", user);

// Alte Formate: unverschlüsselt und BMENC1 (Hauptschlüssel) -> je Benutzer
const plainName = "0f0e0d0c-0000-4000-8000-000000000001.docx";
const masterName = "0f0e0d0c-0000-4000-8000-000000000002.txt";
await fs.writeFile(path.join(documentsDir, user, plainName), "alte Datei");
await fs.writeFile(path.join(documentsDir, user, masterName), await crypto.encrypt(Buffer.from("Datei aus v23"), masterName, null));
await fs.writeFile(path.join(documentsDir, user, ".lastseen"), "2026-01-01T00:00:00.000Z");
const servedPlain = await serve(user, `/documents/${user}/${plainName}`);
const servedMaster = await serve(user, `/documents/${user}/${masterName}`);
await fs.unlink(path.join(documentsDir, other, name));
const migration = await crypto.encryptExisting();
const formats = await Promise.all([plainName, masterName].map(async file => FileCrypto.format(await fs.readFile(path.join(documentsDir, user, file)))));
const servedPlainAfter = await serve(user, `/documents/${user}/${plainName}`);
const servedMasterAfter = await serve(user, `/documents/${user}/${masterName}`);
const migrationAgain = await crypto.encryptExisting();
const lastSeenAfter = await fs.readFile(path.join(documentsDir, user, ".lastseen"), "utf-8");
const usage = await store.usage(user);

// Konto anlegen: Dateien wandern zum Konto, werden mit dessen Schlüssel neu verschlüsselt
const accountId = UserSession.idFor("e".repeat(43));
const backupCopy = await fs.readFile(filePath);   // "Sicherung" der Datei vor dem Verschieben
await store.moveFiles(user, accountId);
const movedPath = path.join(documentsDir, accountId, name);
const movedOnDisk = await fs.readFile(movedPath);
const servedMoved = await serve(accountId, `/documents/${accountId}/${name}`);
const oldDirGone = await fs.access(path.join(documentsDir, user)).then(() => false, () => true);
const backupUnreadable = await fails(() => crypto.decrypt(backupCopy, name, user));

// Konto löschen: Schlüssel weg -> auch Kopien der Dateien nicht mehr lesbar
const accountBackup = await fs.readFile(movedPath);
await store.removeUser(accountId);
const deletedUnreadable = await fails(() => crypto.decrypt(accountBackup, name, accountId));
const leftovers = (await fs.readdir(path.join(documentsDir, other))).filter(file => file.endsWith(".tmp"));

const checks = [
    ["Upload: Link wie bisher, Datei liegt verschlüsselt (je Benutzer) auf der Platte", uploadRes.status === 200 && otherUpload.status === 200 && link.startsWith(`/documents/${user}/`) && FileCrypto.format(onDisk) === "user" && !onDisk.includes(Buffer.from("Erika")) && !onDisk.includes(Buffer.from("PDF-1.4"))],
    ["Eigener Schlüssel je Benutzer, selbst verschlüsselt im Ordner (nur für den Server lesbar)", !userKey.equals(otherKey) && userKeyFile.subarray(0, 6).toString() === "BMKEY1" && !userKeyFile.includes(userKey) && !otherKeyFile.includes(otherKey) && keyMode === 0o600],
    ["Ausliefern: Besitzer bekommt den Originalinhalt, Fremde nicht, Schlüsseldatei nie", served.status === 200 && Buffer.compare(Buffer.from(served.body), content) === 0 && served.headers["Content-Type"] === "application/pdf" && foreign.status === 404 && keyServed.status === 404],
    ["Anderer Benutzer kann die Datei nicht entschlüsseln (eigener Schlüssel, eigene Kennung)", otherKeyFails && otherAadFails && planted.status !== 200 && swappedKeyFails],
    ["Hauptschlüssel: einmal angelegt, zweiter Prozess liest dieselben Schlüssel, falscher Schlüssel scheitert", FileCrypto.parseKey(keyText).length === 32 && logs.some(line => line.includes("zusammen mit den Daten sichern")) && Buffer.compare(secondDecrypt, content) === 0 && wrongMasterFails],
    ["DOCUMENTS_KEY: Hex und Base64, falsche Länge abgelehnt", hexKey.length === 32 && badEnvFails],
    ["Manipulation fällt auf (Inhalt, Dateiname), jede Verschlüsselung mit neuem IV", tamperFails && renameFails && !twiceA.equals(twiceB)],
    ["Alte Dateien (unverschlüsselt, Hauptschlüssel) werden ausgeliefert und auf 'je Benutzer' umgestellt", Buffer.from(servedPlain.body).toString() === "alte Datei" && Buffer.from(servedMaster.body).toString() === "Datei aus v23" && migration.encrypted === 2 && formats.every(format => format === "user") && Buffer.from(servedPlainAfter.body).toString() === "alte Datei" && Buffer.from(servedMasterAfter.body).toString() === "Datei aus v23" && migrationAgain.encrypted === 0 && lastSeenAfter.startsWith("2026")],
    ["Speichergrenze zählt die echte Dateigröße (ohne Verschlüsselung und .key)", usage.files === 3 && usage.bytes === content.length + "alte Datei".length + "Datei aus v23".length],
    ["Konto anlegen: Dateien mit dem Schlüssel des Kontos neu verschlüsselt, alter Ordner samt Schlüssel weg", FileCrypto.format(movedOnDisk) === "user" && !movedOnDisk.equals(backupCopy) && servedMoved.status === 200 && Buffer.compare(Buffer.from(servedMoved.body), content) === 0 && oldDirGone && backupUnreadable],
    ["Konto löschen: Schlüssel gelöscht, Kopien der Dateien (Sicherung) nicht mehr lesbar", deletedUnreadable && leftovers.length === 0]
];

await fs.rm(tempDir, { recursive: true, force: true });
let failed = 0;
for (const [label, ok] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "OK    " : "FEHLER"} | ${label}`);
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} TESTS FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
