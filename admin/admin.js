import { AppDB } from "../js/store/AppDB.js";
import { AppModel } from "../js/models/AppModel.js";
import { LocalDB } from "../js/store/LocalDB.js";

async function clearAll() {
    const db = new AppDB();
    await db.ensureStore();

    const existing = await LocalDB.get();
    for (const raw of existing) {
        await LocalDB.delete(raw.id);
    }

    return existing.length;
}

export async function seed() {
    const removed = await clearAll();

    const response = await fetch("/testdata/Jobsinput.json");
    const data = await response.json();

    const db = new AppDB();
    for (const record of data.app) {
        const app = new AppModel();
        app.data = record;
        await db.save(app);
    }

    return `${removed} alte Datensätze gelöscht, ${data.app.length} Testdatensätze gespeichert.`;
}

export async function clear() {
    const removed = await clearAll();
    return `${removed} Datensätze gelöscht.`;
}

export async function backup() {
    const db = new AppDB();
    await db.ensureStore();

    const records = await LocalDB.get();

    const blob = new Blob(
        [JSON.stringify({ app: records }, null, 4)],
        { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");

    link.href = url;
    link.download = `bewerbungsmanager-backup-${timestamp}.json`;
    link.click();

    URL.revokeObjectURL(url);

    return `${records.length} Datensätze als Backup heruntergeladen.`;
}
const escapeHtml = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const day = value => value ? new Date(value).toLocaleDateString("de-DE") : "-";

async function adminRequest(path, body = null) {
    const response = await fetch(path, body
        ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Fehler ${response.status} (nur direkt über localhost als Admin)`);
    return data;
}

/** Konten als Tabelle (nur Admin). */
export async function listAccounts() {
    const { accounts } = await adminRequest("/api/account/admin/list");
    if (!accounts.length) return "<p>Keine Konten.</p>";
    const rows = accounts.map(account => `
        <tr>
            <td>${escapeHtml(account.email)}</td>
            <td>${account.finished ? "ja" : "nein (wird nach 30 Tagen ohne Nutzung gelöscht)"}</td>
            <td>${day(account.lastSeenAt)}</td>
            <td>${day(account.paidUntil)}</td>
            <td>${account.deleteAt ? `<strong>${day(account.deleteAt)}</strong>` : "-"}</td>
        </tr>`).join("");
    return `<table class="admin-table"><thead><tr><th>E-Mail</th><th>Eingerichtet</th><th>Zuletzt genutzt</th><th>Bezahlt bis</th><th>Löschung am</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Zahlung erfassen: bezahlt bis (YYYY-MM-DD) oder leer. */
export async function setPaidUntil(email, paidUntil) {
    const result = await adminRequest("/api/account/admin/paid", { email, paidUntil: paidUntil || null });
    return result.paidUntil ? `${result.email}: bezahlt bis ${day(result.paidUntil)}.` : `${result.email}: keine Zahlungspflicht.`;
}
