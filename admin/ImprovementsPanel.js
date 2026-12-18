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
        const rows = data.boards.map(board => `
            <tr>
                <td>${esc(board.name)}</td>
                <td><code>${esc(board.id)}</code></td>
                <td>${board.kind === "ats" ? "Karriereseite" : "Jobbörse"}</td>
                <td>${esc(board.access)}</td>
                <td>${board.samples ? `<strong>${esc(board.samples)}</strong>` : '<span class="muted">0</span>'}</td>
            </tr>`).join("");
        this.container.innerHTML = `
            ${items}
            <div class="admin-card">
                <h3>Jobbörsen und Karriereseiten</h3>
                <p class="muted">Kennung = Ordnername für Beispielseiten (<code>testdata/jobboards/&lt;kennung&gt;/</code>). Gezählt werden die Dateien, die auf diesem Server liegen.</p>
                <table class="admin-table admin-improvement-table">
                    <thead><tr><th>Portal</th><th>Kennung</th><th>Art</th><th>Übernahme</th><th>Beispielseiten</th></tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>`;
    }
}
