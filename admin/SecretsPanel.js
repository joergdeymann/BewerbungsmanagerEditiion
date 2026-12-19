// admin/SecretsPanel.js
import { AdminConfirm } from "./AdminConfirm.js";

/**
 * Adminbereich → Werkzeuge: Schlüssel für vertrauliche Werte (server/SecretBox.js). Stand (Quelle, Prüfwert,
 * nicht lesbare Werte), Sicherung herunterladen, Wiederherstellung mit dem gesicherten Schlüssel und - wenn er
 * verloren ist - Neubeginn (nicht lesbare Werte verwerfen und neu eintragen). Der Schlüssel wird nie angezeigt.
 */
export class SecretsPanel {
    constructor(container) {
        this.container = container;
        this.message = "";
        this.error = false;
    }

    static esc(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    async request(path, body = null) {
        const response = await fetch(`/api/admin${path}`, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        return data;
    }

    async render() {
        try {
            this.state = await this.request("/secrets");
        } catch (error) {
            this.container.innerHTML = `<p class="admin-warning">${SecretsPanel.esc(error.message)}</p>`;
            return;
        }
        this.draw();
    }

    draw() {
        const esc = SecretsPanel.esc;
        const state = this.state;
        const unreadable = state.unreadable ?? [];
        this.container.innerHTML = `
            <h3>Schlüssel für vertrauliche Werte</h3>
            <p class="muted">Schlüssel, Kennwörter und Tokens aus der Einrichtung sowie das Geheimnis der Code-App an den Konten liegen verschlüsselt auf dem Server. Den Schlüssel dazu bitte einmal sichern und getrennt aufbewahren (z.B. im Passwort-Manager).</p>
            ${this.message ? `<p class="${this.error ? "admin-warning" : "admin-ok"}">${esc(this.message)}</p>` : ""}
            ${state.error ? `<p class="admin-warning">${esc(state.error)}</p>` : ""}
            <div class="admin-ai-tiles">
                <div><span>Schlüssel</span><strong>${esc(state.source)}</strong></div>
                <div><span>Prüfwert</span><strong>${esc(state.fingerprint || "-")}</strong></div>
                <div><span>Verschlüsselte Werte</span><strong>${Number(state.stored) || 0}</strong></div>
            </div>
            ${unreadable.length ? `<div class="admin-warning">
                <p><strong>${unreadable.length} gespeicherte Werte sind nicht lesbar</strong> - sie wurden mit einem anderen Schlüssel verschlüsselt: ${esc(unreadable.map(item => item.label).join(", "))}.</p>
                <p>Hast du den alten Schlüssel gesichert, setze ihn unten ein (Wiederherstellung). Sonst: "Neu beginnen" und die Werte in der Einrichtung neu eintragen.</p>
            </div>` : ""}
            <div class="admin-row">
                <a class="button secondary" href="/api/admin/secrets/key" download>Schlüssel herunterladen (Sicherung)</a>
                <span class="muted">Der Prüfwert steht im Dateinamen - so erkennst du später, welche Sicherung passt.</span>
            </div>
            ${state.canRestore ? `<form class="admin-row" data-restore>
                <label style="flex:1">Gesicherten Schlüssel wieder einsetzen (Wiederherstellung)
                    <input name="key" type="password" autocomplete="off" placeholder="Inhalt der gesicherten Datei einfügen" style="width:100%">
                </label>
                <button type="submit" class="primary">Wiederherstellen</button>
            </form>
            <p class="muted">Geprüft wird vorher, ob sich die gespeicherten Werte damit lesen lassen. Der bisherige Schlüssel bleibt als <code>data/secrets-key.&lt;Zeit&gt;.bak</code> erhalten.</p>`
                : `<p class="muted">Der Schlüssel kommt aus der Umgebungsvariable <code>SECRETS_KEY</code> - Wiederherstellung dort (Plesk: Umgebungsvariablen), danach Neustart.</p>`}
            ${unreadable.length ? `<div class="admin-row"><button type="button" class="danger" data-drop>Neu beginnen: nicht lesbare Werte verwerfen</button></div>` : ""}
            <p class="muted">Bei verlorenem Schlüssel können Benutzer mit Code-App sich nicht mehr mit dem Code anmelden: sie melden sich mit einem ihrer Wiederherstellungscodes an und richten die Code-App neu ein. Passkeys sind nicht betroffen.</p>`;
        this.container.querySelector("[data-restore]")?.addEventListener("submit", async event => {
            event.preventDefault();
            try {
                this.state = await this.request("/secrets/restore", { key: event.target.key.value });
                this.message = `Schlüssel wiederhergestellt (Prüfwert ${this.state.fingerprint}). Gilt sofort.`;
                this.error = false;
            } catch (error) {
                this.message = error.message;
                this.error = true;
            }
            this.draw();
        });
        this.container.querySelector("[data-drop]")?.addEventListener("click", async () => {
            const ok = await AdminConfirm.ask({
                title: "Nicht lesbare Werte verwerfen?",
                message: [`Verworfen werden: ${unreadable.map(item => item.label).join(", ")}.`, "Du musst sie danach in der Einrichtung neu eintragen (z.B. neuen API-Schlüssel beim Anbieter anlegen). Das lässt sich nicht rückgängig machen."],
                confirm: "Verwerfen"
            });
            if (!ok) return;
            try {
                const result = await this.request("/secrets/drop-unreadable", {});
                this.state = result;
                this.message = `Verworfen: ${result.dropped.length} Werte. Bitte in der Einrichtung neu eintragen.`;
                this.error = false;
            } catch (error) {
                this.message = error.message;
                this.error = true;
            }
            this.draw();
        });
    }
}
