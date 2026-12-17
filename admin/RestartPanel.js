import { AdminConfirm } from "./AdminConfirm.js";

// admin/RestartPanel.js
/**
 * Adminbereich → Version: Server neu starten - sofort oder geplant, optional mit Hinweis in der App für alle, die
 * sie gerade offen haben, und mit E-Mail an alle Kunden (Zeitpunkt + Neuerungen). Server: POST /api/admin/restart,
 * GET /api/admin/restart-plan, POST /api/admin/restart-cancel (server/RestartPlanner.js).
 */
export class RestartPanel {
    /**
     * @param {HTMLElement} container
     * @param {{startedAt: string, restartNeeded: boolean}} version Stand des laufenden Servers.
     * @param {Function} onRestarted Nach dem Neustart (Server antwortet mit neuer Startzeit).
     */
    constructor(container, version, onRestarted) {
        this.container = container;
        this.version = version;
        this.onRestarted = onRestarted;
        this.status = null;
        this.mode = "now";
        this.message = "";
        // Eingaben bleiben beim Umschalten zwischen "Sofort" und "Zu einem Zeitpunkt" erhalten
        this.form = { warn: true, lead: 15, unit: 1, mail: false };
    }

    static esc(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    static when(value) {
        const time = Date.parse(value ?? "");
        return Number.isNaN(time) ? "" : new Date(time).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " Uhr";
    }

    /** Wert für <input type="datetime-local"> (Ortszeit), Standard: nächste volle Stunde + 1. */
    static localInput(date) {
        const pad = value => String(value).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    async request(path, body) {
        const response = await fetch(`/api/admin${path}`, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        return data;
    }

    async render() {
        try {
            this.status = await this.request("/restart-plan");
        } catch (error) {
            this.status = { plan: null, news: [], accounts: 0, error: error.message };
        }
        this.draw();
    }

    draw() {
        const esc = RestartPanel.esc;
        const status = this.status;
        const plan = status.plan;
        const start = new Date(Date.now() + 2 * 60 * 60 * 1000);
        start.setMinutes(0, 0, 0);
        if (plan) {
            const warnFrom = new Date(Date.parse(plan.at) - plan.leadMinutes * 60 * 1000).toISOString();
            this.container.innerHTML = `
                <div class="admin-restart">
                    <h3>Geplanter Neustart</h3>
                    <table class="admin-table">
                        <tr><th>Zeitpunkt</th><td><strong>${esc(RestartPanel.when(plan.at))}</strong>${plan.source === "deploy" ? " (nach einem Push)" : ""}</td></tr>
                        <tr><th>Hinweis in der App</th><td>${plan.warn ? `ab ${esc(RestartPanel.when(warnFrom))} (${esc(RestartPanel.leadText(plan.leadMinutes))} vorher): einmal als Meldung, danach bis zum Neustart als Zeile im Kopf der App` : "nein"}</td></tr>
                        <tr><th>E-Mail an Kunden</th><td>${plan.mail?.requested ? (plan.mail.done ? `gesendet an ${esc(plan.mail.sent)}${plan.mail.failed ? `, ${esc(plan.mail.failed)} fehlgeschlagen` : ""}${status.optedOut ? ` (${esc(status.optedOut)} haben abbestellt)` : ""}` : "wird gesendet ...") : "nein"}</td></tr>
                    </table>
                    ${plan.warn ? `<p class="muted">Text: ${esc(plan.message)}</p>` : ""}
                    <div class="admin-row">
                        <button type="button" class="secondary" data-restart-cancel>Planung aufheben</button>
                        <button type="button" class="secondary" data-restart-now>Trotzdem jetzt neu starten</button>
                    </div>
                    ${plan.mail?.requested && plan.mail.done ? `<p class="muted">Hinweis: Die E-Mail ist schon verschickt - beim Aufheben bekommen die Kunden keine Nachricht darüber.</p>` : ""}
                    <p class="muted" data-restart-info>${esc(this.message)}</p>
                </div>
                ${this.deployHtml()}`;
        } else {
            this.container.innerHTML = `
                <div class="admin-restart">
                    <h3>Server neu starten</h3>
                    ${status.error ? `<p class="admin-warning">${esc(status.error)}</p>` : ""}
                    <div class="admin-restart-modes">
                        <label><input type="radio" name="restartMode" value="now" ${this.mode === "now" ? "checked" : ""}> Sofort</label>
                        <label><input type="radio" name="restartMode" value="plan" ${this.mode === "plan" ? "checked" : ""}> Zu einem Zeitpunkt</label>
                    </div>
                    <div class="admin-restart-plan">
                    <label class="admin-restart-field" ${this.mode === "plan" ? "" : "hidden"}>Zeitpunkt (deine Uhrzeit)
                        <input type="datetime-local" name="restartAt" value="${esc(this.form.at ?? RestartPanel.localInput(start))}">
                    </label>
                    <label class="admin-restart-check"><input type="checkbox" name="restartWarn" ${this.form.warn ? "checked" : ""}> Allen, die die App gerade offen haben, vorher einen Hinweis zeigen${this.mode === "now" ? " - der Neustart kommt dann erst nach dieser Zeit" : ""}</label>
                    <div class="admin-restart-sub" data-restart-warn-box ${this.form.warn ? "" : "hidden"}>
                        <div class="admin-restart-field">Hinweis so lange vorher
                            <span class="admin-restart-lead">
                                <input type="number" name="restartLead" min="1" max="${this.form.unit === 1440 ? 30 : this.form.unit === 60 ? 720 : 43200}" value="${esc(this.form.lead)}">
                                <select name="restartLeadUnit">
                                    ${[[1, "Minuten"], [60, "Stunden"], [1440, "Tage"]].map(([value, label]) => `<option value="${value}" ${this.form.unit === value ? "selected" : ""}>${label}</option>`).join("")}
                                </select>
                            </span>
                        </div>
                        <label class="admin-restart-field">Text der Meldung <span class="muted">(einmal zum Wegklicken; danach steht bis zum Neustart "Neustart in ..." im Kopf der App. {datum} und {zeit} werden in der Ortszeit des Benutzers eingesetzt)</span>
                            <textarea name="restartMessage" rows="3">${esc(this.form.message ?? status.defaultMessage ?? "")}</textarea>
                        </label>
                    </div>
                    <div class="admin-restart-mail" ${this.mode === "plan" ? "" : "hidden"}>
                        <label class="admin-restart-check"><input type="checkbox" name="restartMail" ${this.form.mail ? "checked" : ""}> E-Mail an alle Kunden mit Zeitpunkt und Neuerungen - wird sofort verschickt (${esc(status.accounts)} Empfänger${status.optedOut ? `, ${esc(status.optedOut)} haben abbestellt` : ""})</label>
                        <div class="admin-restart-sub" data-restart-mail-box ${this.form.mail ? "" : "hidden"}>
                            <label class="admin-restart-field">Neuerungen für die Kunden (eine je Zeile, aus dem Verlauf seit der letzten Mail${status.lastAnnouncedVersion ? ` (${esc(status.lastAnnouncedVersion)})` : ""} vorgeschlagen - bitte prüfen)
                                <textarea name="restartNews" rows="6">${esc(this.form.news ?? (status.news ?? []).join("\n"))}</textarea>
                            </label>
                            <p class="muted">Am Ende jeder Mail steht ein Link zum Abbestellen; wer abbestellt hat, bekommt sie nicht.</p>
                        </div>
                    </div>
                    </div>
                    <div class="admin-row">
                        <button type="button" class="${this.version.restartNeeded ? "primary" : "secondary"}" data-restart-go>${this.goLabel()}</button>
                    </div>
                    <p class="muted" data-restart-info>${esc(this.message)}</p>
                </div>
                ${this.deployHtml()}`;
        }
        this.bind();
    }

    /** Einstellung: was nach einem Push (Git-Bereitstellung in Plesk) passiert. */
    deployHtml() {
        const esc = RestartPanel.esc;
        const deploy = this.status.deploy ?? { mode: "now", leadMinutes: 10 };
        const option = (value, text) => `<label class="admin-restart-check"><input type="radio" name="deployMode" value="${value}" ${deploy.mode === value ? "checked" : ""}> ${text}</label>`;
        return `
            <div class="admin-restart">
                <h3>Nach einem Push (Git-Bereitstellung)</h3>
                <div class="admin-restart-plan">
                    ${option("now", "Sofort neu starten (wie bisher, ohne Hinweis)")}
                    ${option("warn", "Mit Hinweis neu starten nach")}
                    <div class="admin-restart-sub">
                        <span class="admin-restart-lead"><input type="number" name="deployLead" min="1" max="1440" value="${esc(deploy.leadMinutes)}"> Minuten</span>
                    </div>
                    ${option("off", "Nicht neu starten - ich starte selbst (oben; bis dahin \"Neustart nötig\")")}
                </div>
                <div class="admin-row"><button type="button" class="secondary" data-deploy-save>Speichern</button></div>
                <p class="muted">In Plesk unter <strong>Git → Zusätzliche Bereitstellungsaktionen</strong> muss dafür <code>touch tmp/deployed.txt</code> stehen
                    (statt <code>touch tmp/restart.txt</code>). Der Server bemerkt den Push nach höchstens 15 Sekunden.
                    ${this.status.lastDeployAt ? `Letzter Push: ${esc(RestartPanel.when(this.status.lastDeployAt))}.` : "Noch kein Push bemerkt."}</p>
                <p class="muted">Zwischen Push und Neustart ist die Oberfläche schon neu, der Server-Teil noch alt - den Vorlauf daher kurz halten.</p>
                <p class="muted" data-deploy-info></p>
            </div>`;
    }

    /** "15 Minuten", "2 Stunden", "3 Tage" */
    static leadText(minutes) {
        if (minutes % 1440 === 0) return minutes === 1440 ? "1 Tag" : `${minutes / 1440} Tage`;
        if (minutes % 60 === 0) return minutes === 60 ? "1 Stunde" : `${minutes / 60} Stunden`;
        return minutes === 1 ? "1 Minute" : `${minutes} Minuten`;
    }

    leadMinutes() {
        return Math.max(1, Math.round(Number(this.form.lead) || 15)) * this.form.unit;
    }

    goLabel() {
        if (this.mode === "plan") return "Neustart planen";
        return this.form.warn ? `Neustart in ${RestartPanel.leadText(this.leadMinutes())} (mit Hinweis)` : "Server jetzt neu starten";
    }

    /** Eingaben merken (für das Neuzeichnen). */
    remember() {
        const get = name => this.value(name);
        if (!get("restartWarn")) return;
        this.form = {
            at: get("restartAt").value,
            warn: get("restartWarn").checked,
            lead: get("restartLead").value,
            unit: Number(get("restartLeadUnit").value),
            message: get("restartMessage").value,
            mail: get("restartMail").checked,
            news: get("restartNews").value
        };
    }

    value(name) {
        return this.container.querySelector(`[name="${name}"]`);
    }

    bind() {
        this.container.querySelectorAll("[name=restartMode]").forEach(radio => {
            radio.onchange = () => {
                this.remember();
                this.mode = radio.value;
                this.draw();
            };
        });
        const go = this.container.querySelector("[data-restart-go]");
        const refresh = () => {
            this.remember();
            this.container.querySelector("[data-restart-warn-box]").hidden = !this.form.warn;
            this.container.querySelector("[data-restart-mail-box]").hidden = !this.form.mail;
            if (go) go.textContent = this.goLabel();
        };
        ["restartWarn", "restartMail", "restartLead", "restartLeadUnit"].forEach(name => {
            const input = this.value(name);
            if (input) input.oninput = input.onchange = refresh;
        });
        if (go) go.onclick = () => {
            this.remember();
            if (this.mode === "plan") return this.plan();
            return this.form.warn ? this.restartSoon() : this.restartNow();
        };
        const now = this.container.querySelector("[data-restart-now]");
        if (now) now.onclick = () => this.restartNow();
        const deploySave = this.container.querySelector("[data-deploy-save]");
        if (deploySave) deploySave.onclick = async () => {
            const mode = this.container.querySelector("[name=deployMode]:checked")?.value ?? "now";
            const info = this.container.querySelector("[data-deploy-info]");
            try {
                this.remember();
                this.status = await this.request("/restart-deploy", { mode, leadMinutes: Number(this.value("deployLead").value) });
                this.draw();
                const text = { now: "Gespeichert: nach einem Push sofort neu starten.", warn: `Gespeichert: nach einem Push mit Hinweis in ${this.status.deploy.leadMinutes} Minuten neu starten.`, off: "Gespeichert: nach einem Push nicht neu starten." }[mode];
                this.container.querySelector("[data-deploy-info]").textContent = text;
            } catch (error) {
                if (info) info.textContent = `Fehler: ${error.message}`;
            }
        };
        const cancel = this.container.querySelector("[data-restart-cancel]");
        if (cancel) cancel.onclick = async () => {
            this.status = await this.request("/restart-cancel", {});
            this.message = "Planung aufgehoben.";
            this.draw();
        };
    }

    info(text) {
        this.message = text;
        const element = this.container.querySelector("[data-restart-info]");
        if (element) element.textContent = text;
    }

    async plan() {
        const at = new Date(this.value("restartAt").value);
        if (Number.isNaN(at.getTime())) {
            this.info("Bitte Datum und Uhrzeit angeben.");
            return;
        }
        const mail = this.value("restartMail").checked;
        if (mail && !(await AdminConfirm.ask({
            title: "E-Mail an alle Kunden senden?",
            message: [`Die Ankündigung mit Zeitpunkt und Neuerungen geht sofort an ${this.status.accounts} Konten${this.status.optedOut ? ` (${this.status.optedOut} haben abbestellt und bekommen sie nicht)` : ""}.`, "Das lässt sich nicht zurücknehmen."],
            confirm: "Planen und E-Mail senden"
        }))) return;
        try {
            this.status = await this.request("/restart", {
                mode: "plan",
                at: at.toISOString(),
                warn: this.value("restartWarn").checked,
                leadMinutes: this.leadMinutes(),
                message: this.value("restartMessage").value,
                mail,
                news: this.value("restartNews").value
            });
            this.message = "Neustart geplant.";
            this.draw();
            if (mail) setTimeout(() => this.render(), 4000);
        } catch (error) {
            this.info(`Fehler: ${error.message}`);
        }
    }

    /** "Sofort" mit Hinweis: Neustart erst nach dem Vorlauf (Server plant ihn, Hinweis erscheint gleich). */
    async restartSoon() {
        const lead = RestartPanel.leadText(this.leadMinutes());
        if (!(await AdminConfirm.ask({
            title: `Server in ${lead} neu starten?`,
            message: ["Alle, die die App offen haben, bekommen sofort den Hinweis und sehen bis zum Neustart die Restzeit im Kopf der App.", "Bis dahin kannst du den Neustart hier noch aufheben."],
            confirm: `In ${lead} neu starten`
        }))) return;
        try {
            this.status = await this.request("/restart", { mode: "now", warn: true, leadMinutes: this.leadMinutes(), message: this.value("restartMessage").value });
            this.message = `Neustart in ${lead} geplant.`;
            this.draw();
        } catch (error) {
            this.info(`Fehler: ${error.message}`);
        }
    }

    async restartNow() {
        if (!(await AdminConfirm.ask({
            title: "Server jetzt neu starten?",
            message: ["Laufende Anfragen werden noch beendet. Danach ist die App für einige Sekunden nicht erreichbar.", "Benutzer, die gerade etwas eingeben, bekommen vorher keinen Hinweis - dafür den Haken \"vorher einen Hinweis zeigen\" setzen."],
            confirm: "Jetzt neu starten"
        }))) return;
        this.container.querySelectorAll("button").forEach(button => { button.disabled = true; });
        this.info("Neustart wird angefordert ...");
        let result;
        try {
            result = await this.request("/restart", { mode: "now" });
        } catch (error) {
            this.info(`Fehler: ${error.message}`);
            this.container.querySelectorAll("button").forEach(button => { button.disabled = false; });
            return;
        }
        this.info(result.message);
        if (!result.ok) {
            this.container.querySelectorAll("button").forEach(button => { button.disabled = false; });
            return;
        }
        const until = Date.now() + 90 * 1000;
        while (Date.now() < until) {
            await new Promise(resolve => setTimeout(resolve, 2500));
            try {
                const response = await fetch("/api/admin/system", { cache: "no-store" });
                const system = response.ok ? await response.json() : null;
                if (system?.version?.startedAt && system.version.startedAt !== this.version.startedAt) {
                    this.onRestarted();
                    return;
                }
            } catch {
                // Server startet noch
            }
            this.info("Server startet neu ...");
        }
        this.info("Der Server antwortet noch nicht mit neuer Startzeit - bitte die Seite in einer Minute neu laden oder in Plesk prüfen.");
    }
}
