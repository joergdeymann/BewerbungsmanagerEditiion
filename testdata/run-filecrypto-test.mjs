// testdata/run-filecrypto-test.mjs
// Prüft die Verschlüsselung hochgeladener Dateien (server/FileCrypto.js): Upload liegt verschlüsselt auf der
// Platte, wird beim Ausliefern entschlüsselt, Manipulation und Umbenennen fallen auf, alte Dateien werden
// nachträglich verschlüsselt, der Schlüssel wird einmal angelegt und nie überschrieben.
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
const crypto = new FileCrypto({ dataDir: path.join(tempDir, "data"), envKey: null, log: message => logs.push(message) });
const store = new UserStore(tempDir, Date.now, { crypto });
const documents = new DocumentHandler(tempDir, store);
const staticFiles = new StaticFileHandler(tempDir, 0, store);
const user = UserSession.idFor("c".repeat(43));
const content = Buffer.from("%PDF-1.4 Lebenslauf Erika Mustermann, geheime Telefonnummer 0171 1234567");

// Upload
const req = Readable.from([content]);
req.headers = { "x-original-filename": encodeURIComponent("Lebenslauf.pdf") };
req.socket = { remoteAddress: "203.0.113.9" };
req.userId = user;
const uploadRes = { status: 0, body: null, writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
await documents.handleUploadDocument(req, uploadRes);
const link = uploadRes.body?.link ?? "";
const filePath = path.join(tempDir, link);
const onDisk = await fs.readFile(filePath);

// Ausliefern
const serve = async (userId, url) => {
    const res = { status: 0, headers: null, body: null, writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
    const handled = await staticFiles.serveStaticFile({ url, headers: {}, socket: { remoteAddress: "203.0.113.9" }, userId }, res);
    return handled ? res : { status: 404 };
};
const served = await serve(user, link);
const foreign = await serve(UserSession.idFor("d".repeat(43)), link);

// Schlüsseldatei
const keyFile = path.join(tempDir, "data", FileCrypto.KEY_FILE);
const keyText = (await fs.readFile(keyFile, "utf-8")).trim();
const keyMode = (await fs.stat(keyFile)).mode & 0o777;
const second = new FileCrypto({ dataDir: path.join(tempDir, "data"), envKey: null, log: () => {} });
const secondDecrypt = await second.decrypt(onDisk, path.basename(filePath));
const keyAfter = (await fs.readFile(keyFile, "utf-8")).trim();

// Manipulation: ein Byte ändern, anderer Name, anderer Schlüssel
const tampered = Buffer.from(onDisk);
tampered[30] ^= 0x01;
const fails = async fn => { try { await fn(); return false; } catch { return true; } };
const tamperFails = await fails(() => crypto.decrypt(tampered, path.basename(filePath)));
const renameFails = await fails(() => crypto.decrypt(onDisk, "anderer-name.pdf"));
const otherKey = new FileCrypto({ dataDir: path.join(tempDir, "other"), envKey: Buffer.alloc(32, 7).toString("base64"), log: () => {} });
const otherKeyFails = await fails(() => otherKey.decrypt(onDisk, path.basename(filePath)));
const badEnvFails = await fails(() => new FileCrypto({ dataDir: tempDir, envKey: "zu-kurz", log: () => {} }).key());
const hexKey = await new FileCrypto({ dataDir: tempDir, envKey: "ab".repeat(32), log: () => {} }).key();

// Gleiche Datei zweimal verschlüsselt: verschiedene Ergebnisse (zufälliger IV)
const twiceA = await crypto.encrypt(content, "x.pdf");
const twiceB = await crypto.encrypt(content, "x.pdf");

// Alte, unverschlüsselte Dateien: werden ausgeliefert und nachträglich verschlüsselt
const oldName = "0f0e0d0c-0000-4000-8000-000000000001.docx";
const oldPath = path.join(store.userDir(user), oldName);
await fs.writeFile(oldPath, "alte Datei");
await fs.writeFile(path.join(store.userDir(user), ".lastseen"), "2026-01-01T00:00:00.000Z");
const servedOld = await serve(user, `/documents/${user}/${oldName}`);
const migration = await crypto.encryptExisting(store.documentsDir);
const oldAfter = await fs.readFile(oldPath);
const servedOldAfter = await serve(user, `/documents/${user}/${oldName}`);
const lastSeenAfter = await fs.readFile(path.join(store.userDir(user), ".lastseen"), "utf-8");
const migrationAgain = await crypto.encryptExisting(store.documentsDir);
const leftovers = (await fs.readdir(store.userDir(user))).filter(name => name.endsWith(".tmp"));

// Konto anlegen: Dateien wandern in einen anderen Ordner und bleiben lesbar
const accountUser = UserSession.idFor("e".repeat(43));
await store.moveFiles(user, accountUser);
const servedMoved = await serve(accountUser, `/documents/${accountUser}/${path.basename(filePath)}`);

const checks = [
    ["Upload: Link wie bisher, Datei liegt verschlüsselt auf der Platte", uploadRes.status === 200 && link.startsWith(`/documents/${user}/`) && FileCrypto.isEncrypted(onDisk) && !onDisk.includes(Buffer.from("Erika")) && !onDisk.includes(Buffer.from("PDF-1.4"))],
    ["Ausliefern: Besitzer bekommt den Originalinhalt, Fremde nicht", served.status === 200 && Buffer.compare(Buffer.from(served.body), content) === 0 && served.headers["Content-Type"] === "application/pdf" && foreign.status === 404],
    ["Schlüssel: einmal angelegt (32 Byte, nur für den Server lesbar), Meldung im Log", FileCrypto.parseKey(keyText).length === 32 && keyMode === 0o600 && logs.some(line => line.includes("zusammen mit den Daten sichern"))],
    ["Schlüssel: zweiter Prozess liest denselben, überschreibt nichts", Buffer.compare(secondDecrypt, content) === 0 && keyAfter === keyText],
    ["Manipulation fällt auf (Inhalt, Dateiname, falscher Schlüssel)", tamperFails && renameFails && otherKeyFails],
    ["DOCUMENTS_KEY: Hex und Base64, falsche Länge abgelehnt", hexKey.length === 32 && badEnvFails],
    ["Jede Verschlüsselung mit neuem IV", !twiceA.equals(twiceB)],
    ["Alte Datei: wird ausgeliefert, dann nachträglich verschlüsselt (versteckte Dateien bleiben)", servedOld.status === 200 && Buffer.from(servedOld.body).toString() === "alte Datei" && migration.encrypted === 1 && FileCrypto.isEncrypted(oldAfter) && Buffer.from(servedOldAfter.body).toString() === "alte Datei" && lastSeenAfter.startsWith("2026") && migrationAgain.encrypted === 0 && leftovers.length === 0],
    ["Konto anlegen: verschobene Dateien bleiben lesbar", servedMoved.status === 200 && Buffer.compare(Buffer.from(servedMoved.body), content) === 0]
];

await fs.rm(tempDir, { recursive: true, force: true });
let failed = 0;
for (const [name, ok] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "OK    " : "FEHLER"} | ${name}`);
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} TESTS FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
