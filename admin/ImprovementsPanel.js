// admin/ImprovementsPanel.js
/**
 * Adminbereich → Verbesserungen: offene Punkte mit Stand und Anleitung, dazu je Jobbörse der Weg der Übernahme
 * und die Zahl der Beispielseiten (GET /api/admin/improvements, server/admin/Improvements.js).
 */
export class ImprovementsPanel {
    static STATES = {
        open: ["warn", "offen"],
        done: ["ok", "erledigt"],
        decision: ["neutral", "Entscheidung offen"]
    };

    constructor(container) {
        this.container = container;
    }

    static esc(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    async render() {
        const esc = ImprovementsPanel.esc;
        let data;
        try {
            const response = await fetch("/api/admin/improvements", { cache: "no-store" });
            data = await response.json();
            if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        } catch (error) {
            this.container.innerHTML = `<p class="admin-warning">${esc(error.message)}</p>`;
            return;
        }
        const items = data.items.map(item => {
            const [tone, label] = ImprovementsPanel.STATES[item.state] ?? ["neutral", item.state];
            return `
                <div class="admin-card admin-improvement">
                    <div class="admin-improvement-head"><h3>${esc(item.title)}</h3><span class="admin-improvement-state admin-improvement-state--${tone}">${esc(label)}</span></div>
                    <p>${esc(item.text)}</p>
                    ${item.steps.length ? `<ol>${item.steps.map(step => `<li>${esc(step)}</li>`).join("")}</ol>` : ""}
                    ${item.fields?.length ? `<details><summary>Feldnamen der letzten Antwort (${item.fields.length})</summary><p class="admin-improvement-fields">${item.fields.map(esc).join(", ")}</p></details>` : ""}
                </div>`;
        }).join("");
        let samples = { samples: {}, enabled: true, upload: { configured: false } };
        try {
            const response = await fetch("/api/admin/jobboard-samples", { cache: "no-store" });
            if (response.ok) samples = await response.json();
        } catch {
            // ohne Beispielseiten weiter
        }
        const names = Object.fromEntries(data.boards.map(board => [board.id, board.name]));
        const sampleRows = Object.entries(samples.samples).flatMap(([board, entries]) => entries.map(entry => {
            const missing = ["title", "company", "city"].filter(key => !entry.recognized?.[key]);
            const label = { title: "Titel", company: "Firma", city: "Ort" };
            return `
                <tr>
                    <td>${esc(names[board] ?? board)}</td>
                    <td><a href="${esc(entry.url)}" target="_blank" rel="noopener">${esc(entry.recognized?.title || entry.url)}</a><br><small class="muted">${esc(new Date(entry.savedAt).toLocaleString("de-DE"))} · ${esc(entry.recognized?.company || "-")} · ${esc(entry.recognized?.city || "-")} · ${esc(entry.recognized?.lines ?? 0)} Zeilen</small></td>
                    <td>${missing.length ? `<span class="admin-improvement-state admin-improvement-state--warn">fehlt: ${missing.map(key => label[key]).join(", ")}</span>` : '<span class="admin-improvement-state admin-improvement-state--ok">erkannt</span>'}
                        ${samples.upload?.configured ? (entry.upload?.at ? '<br><small class="muted">↑ übertragen</small>' : entry.upload?.error ? `<br><small class="admin-warning-text" title="${esc(entry.upload.error)}">↑ Fehler</small>` : '<br><small class="muted">↑ wartet</small>') : ""}</td>
                    <td class="admin-improvement-actions">
                        <a class="admin-link" download href="/api/admin/jobboard-samples/file?board=${encodeURIComponent(board)}&name=${encodeURIComponent(entry.name)}">HTML ↓</a>
                        <button type="button" class="secondary" data-sample-delete="${esc(board)}|${esc(entry.name)}"${entry.upload?.at ? ' title="Löscht die Seite auch im Testdaten-Repository"' : ""}>Löschen</button>
                    </td>
                </tr>`;
        })).join("");
        const sampleCount = Object.values(samples.samples).reduce((sum, entries) => sum + entries.length, 0);
        const pending = Object.values(samples.samples).flat().filter(entry => !entry.upload?.at).length;
        const upload = samples.upload ?? { configured: false };
        const errors = Object.values(samples.samples).flat().map(entry => entry.upload?.error).filter(Boolean);
        const uploadHtml = upload.configured
            ? `<div class="admin-improvement-upload">
                    <label class="admin-restart-check"><input type="checkbox" data-sample-upload ${upload.enabled ? "checked" : ""}> Neue Seiten automatisch ins private Testdaten-Repository <code>${esc(upload.repo)}</code> (Branch ${esc(upload.branch)}) übertragen</label>
                    ${pending && upload.enabled ? `<button type="button" class="secondary" data-sample-upload-pending>Noch nicht übertragene jetzt übertragen (${pending})</button>` : ""}
                    ${errors.length ? `<p class="admin-warning">Letzter Fehler: ${esc(errors[errors.length - 1])}</p>` : ""}
               </div>`
            : `<p class="muted">Übertragung ins private Testdaten-Repository: <strong>nicht eingerichtet</strong>. In Plesk die Umgebungsvariable <code>TESTDATA_GITHUB_TOKEN</code> setzen (fine-grained Token nur für das Testdaten-Repository, "Contents: Read and write"), optional <code>TESTDATA_GITHUB_REPO</code> (Standard: joergdeymann/BewerbungsmanagerTestdata) - danach den Server neu starten. Anleitung Schritt für Schritt: Reiter <a href="#reiter=einrichtung&schritt=testdata">Einrichtung &rarr; Testdaten-Repository</a>.</p>`;
        const samplesHtml = `
            <div class="admin-card">
                <div class="admin-improvement-head"><h3>Gesammelte Beispielseiten (${sampleCount})</h3>
                    ${sampleCount ? '<a class="admin-button-link" href="/api/admin/jobboard-samples/zip" download>Alle als ZIP herunterladen</a>' : ""}</div>
                <label class="admin-restart-check"><input type="checkbox" data-sample-enabled ${samples.enabled ? "checked" : ""}> Beim eigenen Import Seiten von Jobbörsen automatisch sammeln (nur, solange dieser Browser im Adminbereich angemeldet ist)</label>
                ${uploadHtml}
                <p class="admin-warning" data-sample-error hidden></p>
                <p class="muted">Gespeichert in <code>data/jobboard-samples/</code> auf dem Server (bereinigt: nur die Anzeige, ohne Navigation, Bilder und Hinweise zu deinem Profil), je Portal höchstens 30 (die ältesten fallen weg).</p>
                ${sampleRows ? `<table class="admin-table admin-improvement-table"><thead><tr><th>Portal</th><th>Seite und Erkanntes</th><th>Stand</th><th></th></tr></thead><tbody>${sampleRows}</tbody></table>` : '<p class="muted">Noch keine gesammelt - importiere eine Anzeige von einer Jobbörse.</p>'}
            </div>`;
        const rows = data.boards.map(board => `
            <tr>
                <td>${esc(board.name)}</td>
                <td><code>${esc(board.id)}</code></td>
                <td>${board.kind === "ats" ? "Karriereseite" : "Jobbörse"}</td>
                <td>${esc(board.access)}</td>
                <td>${board.samples ? `<strong>${esc(board.samples)}</strong>${board.collected ? ` <small class="muted">(${esc(board.collected)} gesammelt)</small>` : ""}` : '<span class="muted">0</span>'}</td>
            </tr>`).join("");
        // KI-Ergänzungen der Benutzer (ohne Konto): Anzeige, was fehlte, was die KI fand
        let fill = { count: 0, entries: [] };
        try {
            const response = await fetch("/api/admin/ai-fill-samples", { cache: "no-store" });
            if (response.ok) fill = await response.json();
        } catch {
            // ohne KI-Beispiele weiter
        }
        const fillRows = fill.entries.map(entry => `
            <tr>
                <td>${esc(names[entry.board] ?? entry.board)}</td>
                <td>${entry.url ? `<a href="${esc(entry.url)}" target="_blank" rel="noopener">${esc(entry.url.replace(/^https?:\/\//, "").slice(0, 60))}</a>` : "-"}<br><small class="muted">${esc(new Date(entry.at).toLocaleString("de-DE"))}</small></td>
                <td><small>fehlte: ${esc((entry.missing ?? []).join(", ") || "-")}</small><br><small class="muted">KI fand: ${esc((entry.found ?? []).join(", ") || "nichts")}</small></td>
                <td><a class="admin-link" download="${esc(entry.name)}.json" href="/api/admin/ai-fill-samples/file?name=${encodeURIComponent(entry.name)}">JSON ↓</a></td>
            </tr>`).join("");
        const fillHtml = `
            <div class="admin-card">
                <h3>KI-Ergänzungen der Benutzer (${fill.count})</h3>
                <p class="muted">Wenn Benutzer "Fehlende Felder mit KI ergänzen" nutzen, wird die Anzeige ohne Bezug zum Konto gespeichert - mit den Feldern, die die Erkennung nicht gefunden hat, und dem, was die KI dafür geliefert hat (data/ai-fill-samples, höchstens 90 Tage; bei eingerichtetem Testdaten-Repository zusätzlich unter <code>ki/&lt;portal&gt;/</code>). Benutzer können das in den KI-Einstellungen abschalten.</p>
                ${fill.entries.length ? `<table class="admin-table"><thead><tr><th>Portal</th><th>Anzeige</th><th>Felder</th><th></th></tr></thead><tbody>${fillRows}</tbody></table>` : `<p class="muted">Noch keine.</p>`}
            </div>`;
        this.container.innerHTML = `
            ${items}
            ${samplesHtml}
            ${fillHtml}
            <div class="admin-card">
                <h3>Jobbörsen und Karriereseiten</h3>
                <p class="muted">Kennung = Ordnername für Beispielseiten (<code>testdata/jobboards/&lt;kennung&gt;/</code>). Gezählt werden die Dateien, die auf diesem Server liegen.</p>
                <table class="admin-table admin-improvement-table">
                    <thead><tr><th>Portal</th><th>Kennung</th><th>Art</th><th>Übernahme</th><th>Beispielseiten</th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>`;
        this.bind();
    }

    async post(path, body) {
        const response = await fetch(`/api/admin${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        return data;
    }

    showError(message) {
        const element = this.container.querySelector("[data-sample-error]");
        if (!element) return;
        element.textContent = message;
        element.hidden = false;
    }

    bind() {
        const toggle = this.container.querySelector("[data-sample-enabled]");
        if (toggle) toggle.onchange = () => this.post("/jobboard-samples/state", { enabled: toggle.checked }).catch(error => this.showError(error.message));
        const upload = this.container.querySelector("[data-sample-upload]");
        if (upload) upload.onchange = () => this.post("/jobboard-samples/state", { uploadEnabled: upload.checked }).then(() => this.render()).catch(error => this.showError(error.message));
        const pending = this.container.querySelector("[data-sample-upload-pending]");
        if (pending) pending.onclick = async () => {
            pending.disabled = true;
            pending.textContent = "Wird übertragen ...";
            try {
                await this.post("/jobboard-samples/upload-pending", {});
                this.render();
            } catch (error) {
                pending.disabled = false;
                this.showError(error.message);
            }
        };
        this.container.querySelectorAll("[data-sample-delete]").forEach(button => {
            button.onclick = async () => {
                const [board, name] = button.dataset.sampleDelete.split("|");
                button.disabled = true;
                try {
                    await this.post("/jobboard-samples/delete", { board, name });
                    this.render();
                } catch (error) {
                    button.disabled = false;
                    this.showError(error.message);
                }
            };
        });
    }
}
