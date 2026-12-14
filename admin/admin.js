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

/** Was der Benutzer freigeben kann (wie AccountConstants.ADMIN_ACCESS_FIELDS). */
const ACCESS_LABEL = { paidUntil: "Bezahlt bis", email: "E-Mail", login: "Anmeldung zurücksetzen", cancellation: "Kündigung aufheben", credit: "KI-Guthaben" };
const euro = cents => `${((Number(cents) || 0) / 100).toFixed(2).replace(".", ",")} €`;
const CREDIT_TYPE = { topup: "Aufladung", use: "Anschreiben", return: "Rückbuchung (KI-Fehler)", admin: "Korrektur Support" };
let accountList = [];

/** Konten als Tabelle (nur Admin). Zeile anklicken = Konto bearbeiten. */
export async function listAccounts() {
    const { accounts } = await adminRequest("/api/account/admin/list");
    accountList = accounts;
    if (!accounts.length) return "<p>Keine Konten.</p>";
    const rows = accounts.map(account => `
        <tr class="admin-row-click" data-account-id="${escapeHtml(account.id)}" tabindex="0" title="Konto ansehen und bearbeiten">
            <td>${escapeHtml(account.email)}</td>
            <td>${account.finished ? "ja" : "nein (wird nach 30 Tagen ohne Nutzung gelöscht)"}</td>
            <td>${day(account.lastSeenAt)}</td>
            <td>${day(account.paidUntil)}</td>
            <td>${account.deleteAt ? (account.deleteRunning ? `<strong>${day(account.deleteAt)}</strong>` : day(account.deleteAt)) : "-"}</td>
            <td>${account.creditCents ? euro(account.creditCents) : "-"}</td>
            <td>${account.adminAccess ? `<span class="admin-badge admin-badge--ok">bis ${day(account.adminAccess.until)}</span>` : `<span class="admin-badge">keine</span>`}</td>
        </tr>`).join("");
    return `<table class="admin-table"><thead><tr><th>E-Mail</th><th>Eingerichtet</th><th>Zuletzt genutzt</th><th>Bezahlt bis</th><th>Löschung am</th><th>KI-Guthaben</th><th>Freigabe</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function accountById(id) {
    return accountList.find(account => account.id === id) ?? null;
}

/** Inhalt des Bearbeiten-Fensters: alle Daten; änderbar nur, was der Benutzer freigegeben hat. */
export function accountDialogHtml(account) {
    const access = account.adminAccess;
    const may = field => Boolean(access?.fields.includes(field));
    const lock = field => may(field) ? "" : "disabled";
    const dateValue = value => value ? new Date(value).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }) : "";
    const row = (label, value) => `<div class="admin-kv"><span>${label}</span><strong>${value}</strong></div>`;
    return `
        <h2>Konto bearbeiten</h2>
        <div class="admin-kv-grid">
            ${row("E-Mail", escapeHtml(account.email))}
            ${row("Angelegt", day(account.createdAt))}
            ${row("Zuletzt genutzt", day(account.lastSeenAt))}
            ${row("Anmeldung", `${account.passkeys} Passkey${account.passkeys === 1 ? "" : "s"}${account.totp ? ", Code-App" : ""}, ${account.recoveryCodesLeft} Codes`)}
            ${row("Bezahlt bis", day(account.paidUntil))}
            ${row("Gekündigt", account.cancelled ? `am ${day(account.cancelled.at)}${account.cancelled.deleteData ? " (Daten löschen)" : ""}` : "nein")}
            ${row("Löschung am", account.deleteAt ? `${day(account.deleteAt)}${account.deleteRunning ? " (Laufzeit abgelaufen)" : " (falls nicht verlängert)"}` : "-")}
            ${row("KI-Guthaben", euro(account.creditCents))}
        </div>
        ${account.creditHistory?.length ? `<details class="admin-history"><summary>KI-Guthaben: letzte Buchungen (${account.creditHistory.length})</summary><ul>${account.creditHistory.map(entry => `<li>${day(entry.at)}: ${escapeHtml(CREDIT_TYPE[entry.type] ?? entry.type)} ${entry.cents > 0 ? "+" : ""}${euro(entry.cents)} → ${euro(entry.balanceCents)}${entry.ref ? ` (${escapeHtml(entry.ref)})` : ""}</li>`).join("")}</ul></details>` : ""}
        <div class="admin-access ${access ? "admin-access--ok" : "admin-access--none"}">
            ${access
                ? `<strong>Freigabe des Benutzers bis ${day(access.until)}:</strong> ${access.fields.map(field => escapeHtml(ACCESS_LABEL[field] ?? field)).join(", ")}`
                : `<strong>Keine Freigabe.</strong> Ändern geht erst, wenn der Benutzer es erlaubt: Mein Konto → Persönliche Daten → „Freigabe für den Support“.`}
        </div>
        <form id="accountEditForm" class="admin-edit" data-id="${escapeHtml(account.id)}">
            <label class="${lock("paidUntil") ? "admin-locked" : ""}">Bezahlt bis
                <span class="admin-inline">
                    <input type="date" name="paidUntil" value="${dateValue(account.paidUntil)}" ${lock("paidUntil")}>
                    <button type="button" class="secondary" data-clear="paidUntil" ${lock("paidUntil")}>Leeren</button>
                </span>
                <small>Leer = keine Laufzeit (keine Zahlungspflicht, kein Abgleich).</small>
            </label>
            <label class="${lock("email") ? "admin-locked" : ""}">E-Mail-Adresse (Anmeldung)
                <input type="email" name="email" value="${escapeHtml(account.email)}" ${lock("email")}>
            </label>
            <label class="${lock("credit") ? "admin-locked" : ""}">KI-Guthaben (neuer Stand in Euro)
                <span class="admin-inline">
                    <input type="number" name="creditEuro" min="0" max="1000" step="0.01" value="${((account.creditCents ?? 0) / 100).toFixed(2)}" ${lock("credit")}>
                    <input type="text" name="creditReason" placeholder="Grund, z.B. Widerruf - Restguthaben erstattet" maxlength="80" ${lock("credit")}>
                </span>
                <small>Z.B. nach Widerruf oder Erstattung des Restguthabens (Geld selbst per PayPal/Überweisung zurückzahlen).</small>
            </label>
            <label class="admin-check ${lock("login") ? "admin-locked" : ""}"><input type="checkbox" name="resetLogin" ${lock("login")}> Anmeldung zurücksetzen (Passkeys, Code-App, Codes entfernen; Benutzer richtet mit dem Anmeldelink neu ein)</label>
            <label class="admin-check ${lock("cancellation") || !account.cancelled ? "admin-locked" : ""}"><input type="checkbox" name="clearCancellation" ${lock("cancellation") || (account.cancelled ? "" : "disabled")}> Kündigung aufheben</label>
            ${account.adminChanges?.length ? `<details class="admin-history"><summary>Bisherige Änderungen (${account.adminChanges.length})</summary><ul>${account.adminChanges.map(entry => `<li>${day(entry.at)}: ${escapeHtml(entry.changes.join("; "))}</li>`).join("")}</ul></details>` : ""}
            <p class="admin-hint">Der Benutzer bekommt zu jeder Änderung eine Mail.</p>
            <div class="admin-dialog-actions">
                <button type="button" class="secondary" data-close>Schließen</button>
                <button type="submit" class="primary" ${access ? "" : "disabled"}>Änderungen speichern</button>
            </div>
            <div class="admin-dialog-message"></div>
        </form>`;
}

/** Änderungen aus dem Formular (nur geänderte Felder) speichern. */
export async function saveAccount(form, account) {
    const changes = {};
    const value = name => form.elements[name];
    const dateValue = account.paidUntil ? new Date(account.paidUntil).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }) : "";
    if (!value("paidUntil").disabled && value("paidUntil").value !== dateValue) changes.paidUntil = value("paidUntil").value;
    if (!value("email").disabled && value("email").value.trim().toLowerCase() !== account.email) changes.email = value("email").value.trim();
    if (!value("resetLogin").disabled && value("resetLogin").checked) changes.resetLogin = true;
    if (!value("clearCancellation").disabled && value("clearCancellation").checked) changes.clearCancellation = true;
    if (!value("creditEuro").disabled) {
        const cents = Math.round(Number(String(value("creditEuro").value).replace(",", ".")) * 100);
        if (Number.isFinite(cents) && cents !== (account.creditCents ?? 0)) {
            changes.creditCents = cents;
            if (value("creditReason").value.trim()) changes.creditReason = value("creditReason").value.trim();
        }
    }
    if (!Object.keys(changes).length) return "Nichts geändert.";
    const result = await adminRequest("/api/account/admin/update", { id: account.id, changes });
    return result.changed.length ? `Gespeichert: ${result.changed.join("; ")}.` : "Nichts geändert.";
}
