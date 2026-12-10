import "fake-indexeddb/auto";
import { BackupFile } from "../js/io/BackupFile.js";
import { DataController } from "../js/controllers/data/DataController.js";
import { LocalDB } from "../js/store/LocalDB.js";
import { AppDB } from "../js/store/AppDB.js";
import { SkillListModel } from "../js/models/SkillListModel.js";

// Prüft Sichern und Wiederherstellen (BackupFile, DataController) mit nachgebildeter IndexedDB
// (npm install --no-save fake-indexeddb). Dateien: Download und Upload werden nachgebildet.
const application = (id, files) => ({
    id,
    company: { name: `Firma ${id}` },
    application: {
        coverLetter: files.coverLetter ?? null,
        emailCoverLetter: null,
        resume: files.resume ?? [],
        history: []
    }
});
const upload = (link, originalName) => ({ id: link, link, originalName, name: "" });

// ---------- BackupFile ----------
const recordsA = [
    application("a1", { coverLetter: upload("/documents/alt-1.pdf", "C:\\Daten\\Anschreiben.pdf"), resume: [upload("/documents/u1/cv.pdf", "Lebenslauf.pdf")] }),
    application("a2", { resume: [upload("/documents/u1/cv.pdf", "Lebenslauf.pdf"), upload("/documents/fehlt.pdf", "Weg.pdf")] }),
    { id: SkillListModel.GLOBAL_ID, skills: [{ id: "s1", name: "JavaScript" }] }
];
const collected = BackupFile.collectFiles(recordsA);
const base64 = await BackupFile.toBase64(new Blob([new Uint8Array([0, 1, 2, 250, 255])]));
const roundTrip = new Uint8Array(await BackupFile.fromBase64(base64).arrayBuffer());
const big = new Uint8Array(200000).map((_, index) => index % 256);
const bigBack = new Uint8Array(await BackupFile.fromBase64(await BackupFile.toBase64(new Blob([big]))).arrayBuffer());

const parseError = text => { try { BackupFile.parse(text); return null; } catch (error) { return error.message; } };
const oldAdmin = BackupFile.parse(JSON.stringify({ app: [recordsA[0]] }));

// ---------- Controller mit IndexedDB ----------
const stored = new Map([
    ["/documents/alt-1.pdf", new Blob(["ANSCHREIBEN"])],
    ["/documents/u1/cv.pdf", new Blob(["LEBENSLAUF"])]
]);
const uploads = [];
const documents = {
    download: async link => stored.get(link) ?? null,
    upload: async (blob, name) => {
        if (name === "Kaputt.pdf") throw new Error("Datei zu groß");
        const link = `/documents/neu/${uploads.length + 1}-${name}`;
        uploads.push({ name, text: await blob.text(), link });
        return { link, originalName: name };
    }
};
const loads = { app: 0, skill: 0 };
const controller = new DataController({ load: async () => { loads.app++; } }, { load: async () => { loads.skill++; } }, { documents });

const db = new AppDB();
await db.ensureStore();
for (const record of recordsA) await LocalDB.update(structuredClone(record));

const progress = [];
const withFiles = await controller.createBackup(true, text => progress.push(text));
const withoutFiles = await controller.createBackup(false);
const backupText = JSON.stringify(withFiles.backup);

// Ziel: andere Daten vorhanden (b1 bleibt, a1 wird ersetzt)
for (const record of await LocalDB.get()) await LocalDB.delete(record.id);
await LocalDB.update(application("b1", {}));
await LocalDB.update({ ...application("a1", {}), company: { name: "Alte Fassung" } });

const parsed = BackupFile.parse(backupText);
const result = await controller.restore(parsed);
const after = await LocalDB.get();
const byId = Object.fromEntries(after.map(record => [record.id, record]));
const loadsAfterRestore = { ...loads };
const cvLinks = [byId.a1?.application.resume[0]?.link, byId.a2?.application.resume[0]?.link];

// Upload schlägt fehl: alter Link bleibt, Meldung
const failing = BackupFile.parse(JSON.stringify(BackupFile.create(
    [application("c1", { coverLetter: upload("/documents/k.pdf", "Kaputt.pdf") })],
    { "/documents/k.pdf": { name: "Kaputt.pdf", data: base64 } }
)));
const failResult = await controller.restore(failing);
const c1 = await LocalDB.get("c1");

const checks = [
    ["Dateien sammeln: Anschreiben und Lebensläufe, doppelte Links einmal, Name ohne Pfad", collected.length === 3 && collected[0].name === "Anschreiben.pdf" && collected.filter(file => file.link === "/documents/u1/cv.pdf").length === 1],
    ["Base64 hin und zurück (auch Bytes über 127 und große Dateien)", [...roundTrip].join() === "0,1,2,250,255" && bigBack.length === big.length && bigBack.every((value, index) => value === big[index])],
    ["Lesen: kein JSON abgelehnt", parseError("kaputt")?.includes("kein JSON")],
    ["Lesen: fremde JSON-Datei abgelehnt", parseError(JSON.stringify({ hallo: 1 }))?.includes("keine Sicherung")],
    ["Lesen: Datensatz ohne Id abgelehnt", parseError(JSON.stringify(BackupFile.create([{ name: "x" }])))?.includes("beschädigt")],
    ["Lesen: neuere Version abgelehnt", parseError(JSON.stringify({ ...BackupFile.create([]), version: 99 }))?.includes("neueren Version")],
    ["Lesen: alte Sicherung der Admin-Seite ({ app: [...] }) wird gelesen", oldAdmin.applications === 1 && Object.keys(oldAdmin.files).length === 0],

    ["Sichern: alle Datensätze, Bewerbungen ohne Kenntnisse-Liste gezählt", withFiles.backup.records.length === 3 && withFiles.applications === 2 && withFiles.backup.format === "bewerbungsmanager-backup"],
    ["Sichern: vorhandene Dateien als Base64, fehlende gemeldet", withFiles.files === 2 && withFiles.missing.join() === "Weg.pdf" && atob(withFiles.backup.files["/documents/u1/cv.pdf"].data) === "LEBENSLAUF"],
    ["Sichern: Fortschritt je Datei", progress.length === 3 && progress[0].startsWith("Datei 1 von 3")],
    ["Sichern ohne Dateien: keine Dateien, nichts geladen", withoutFiles.files === 0 && Object.keys(withoutFiles.backup.files).length === 0],

    ["Wiederherstellen: Dateien neu hochgeladen (Inhalt und Name)", result.files === 2 && uploads.length === 2 && uploads.some(item => item.name === "Lebenslauf.pdf" && item.text === "LEBENSLAUF") && uploads.some(item => item.name === "Anschreiben.pdf" && item.text === "ANSCHREIBEN")],
    ["Wiederherstellen: Links in allen Bewerbungen angepasst (gleiche Datei = gleicher neuer Link)", byId.a1?.application.coverLetter.link.startsWith("/documents/neu/") && cvLinks[0] === cvLinks[1] && cvLinks[0]?.startsWith("/documents/neu/")],
    ["Wiederherstellen: Datei, die schon beim Sichern fehlte, behält ihren Link", byId.a2?.application.resume[1]?.link === "/documents/fehlt.pdf"],
    ["Wiederherstellen: gleiche Bewerbung ersetzt, andere bleiben, Kenntnisse übernommen", byId.a1?.company.name === "Firma a1" && Boolean(byId.b1) && byId[SkillListModel.GLOBAL_ID]?.skills[0].name === "JavaScript" && after.length === 4],
    ["Wiederherstellen: Ansicht und Kenntnisse neu geladen", loadsAfterRestore.app === 1 && loadsAfterRestore.skill === 1],
    ["Wiederherstellen: fehlgeschlagener Upload gemeldet, Bewerbung trotzdem da (alter Link)", failResult.failed.length === 1 && failResult.failed[0].includes("Kaputt.pdf") && c1?.application.coverLetter.link === "/documents/k.pdf"]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
