// admin/SetupGuide.js
import { SETUP_STEPS } from "./SetupSteps.js";
import { AiProfit } from "./AiProfit.js";

const esc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Reiter "Einrichtung" im Adminbereich: Anleitung Schritt für Schritt (links die Schritte mit Stand, rechts
 * Anleitung, Einstellungen zum direkten Pflegen und Prüfknöpfe). Spricht mit /api/admin/... (nur Admin).
 */
export class SetupGuide {
    constructor(container) {
        this.container = container;
        this.current = SetupGuide.readStep();
        this.data = null;
        this.message = null;
        // Eingaben eines abgewiesenen Speicherns bleiben stehen (Schlüssel -> Wert)
        this.draft = {};
    }

    static readStep() {
        const id = new URLSearchParams(location.hash.slice(1)).get("schritt");
        return SETUP_STEPS.some(step => step.id === id) ? id : SETUP_STEPS[0].id;
    }

    async request(path, body = null) {
        const response = await fetch(`/api/admin${path}`, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status} (nur direkt über localhost als Admin)`);
        return data;
    }

    async render() {
        try {
            this.data = await this.request("/settings");
        } catch (error) {
            this.container.innerHTML = `<p class="admin-message admin-message--error">${esc(error.message)}</p>`;
            return;
        }
        this.draw();
    }

    status(step) {
        const done = Boolean(this.data.checklist[step.id]);
        const group = step.group ? this.data.groups[step.group] : null;
        if (done) return { icon: "✓", className: "done", text: "erledigt" };
        if (group?.complete) return { icon: "●", className: "complete", text: "Angaben vollständig" };
        if (group?.any) return { icon: "◐", className: "partial", text: "teilweise eingetragen" };
        return { icon: "○", className: "open", text: "offen" };
    }

    appUrl() {
        return this.data.settings.find(setting => setting.key === "APP_URL")?.value || "https://bewerbung.example.de";
    }

    draw() {
        const step = SETUP_STEPS.find(item => item.id === this.current);
        const index = SETUP_STEPS.indexOf(step);
        const doneCount = SETUP_STEPS.filter(item => this.data.checklist[item.id]).length;
        const fill = text => String(text).replace(/\{\{APP_URL\}\}/g, esc(this.appUrl()));

        this.container.innerHTML = `
            <div class="setup">
                <nav class="setup-nav" aria-label="Schritte der Einrichtung">
                    <p class="setup-progress">${doneCount} von ${SETUP_STEPS.length} erledigt</p>
                    <div class="setup-progress-bar"><span style="width:${Math.round(doneCount / SETUP_STEPS.length * 100)}%"></span></div>
                    ${SETUP_STEPS.map((item, number) => {
                        const state = this.status(item);
                        return `<button type="button" class="setup-tab ${item.id === step.id ? "setup-tab--active" : ""}" data-step="${item.id}" title="${esc(state.text)}">
                            <span class="setup-state setup-state--${state.className}">${state.icon}</span>
                            <span>${number}. ${esc(item.title)}</span>
                        </button>`;
                    }).join("")}
                </nav>
                <section class="setup-panel">
                    <h2>${index}. ${esc(step.title)}</h2>
                    <p class="setup-intro">${fill(step.intro)}</p>
                    ${step.warning ? `<p class="setup-warning" role="note">${fill(step.warning)}</p>` : ""}
                    <ol class="setup-steps">${step.steps.map(text => `<li>${fill(text)}</li>`).join("")}</ol>
                    ${step.runtime ? this.runtimeHtml() : ""}
                    ${step.group ? this.formHtml(step.group) : ""}
                    ${this.actionsHtml(step.actions ?? [])}
                    ${this.message ? `<p class="admin-message admin-message--${this.message[0]}" role="status">${esc(this.message[1]).replace(/\n/g, "<br>")}</p>` : ""}
                    <label class="setup-done"><input type="checkbox" data-done ${this.data.checklist[step.id] ? "checked" : ""}> Schritt erledigt</label>
                    <div class="setup-pager">
                        ${index > 0 ? `<button type="button" class="secondary" data-step="${SETUP_STEPS[index - 1].id}">&larr; ${esc(SETUP_STEPS[index - 1].title)}</button>` : "<span></span>"}
                        ${index < SETUP_STEPS.length - 1 ? `<button type="button" class="primary" data-step="${SETUP_STEPS[index + 1].id}">${esc(SETUP_STEPS[index + 1].title)} &rarr;</button>` : ""}
                    </div>
                </section>
            </div>`;
        this.bind();
        this.focusField();
    }

    /**
     * Verweis auf ein bestimmtes Feld (#reiter=einrichtung&schritt=ai&feld=ANTHROPIC_API_KEY): hinscrollen, Fokus,
     * kurz hervorheben. Nur einmal je Verweis.
     */
    focusField() {
        const key = new URLSearchParams(location.hash.slice(1)).get("feld");
        // Gleicher Verweis: nur in den ersten Sekunden erneut (die Seite wird beim Öffnen evtl. zweimal gezeichnet)
        if (!key || (this.focused === location.hash && Date.now() - this.focusedAt > 3000)) return;
        const input = this.container.querySelector(`[name="${CSS.escape(key)}"]`);
        if (!input) return;
        if (this.focused !== location.hash) this.focusedAt = Date.now();
        this.focused = location.hash;
        const row = input.closest(".setup-field, label, div") ?? input;
        requestAnimationFrame(() => {
            row.scrollIntoView({ block: "center" });
            input.focus({ preventScroll: true });
            row.classList.add("setup-field--highlight");
            setTimeout(() => row.classList.remove("setup-field--highlight"), 2500);
        });
    }

    runtimeHtml() {
        const runtime = this.data.runtime;
        return `<p class="setup-info">Läuft gerade: Node ${esc(runtime.node)}, lauscht auf ${esc(runtime.host)}:${esc(runtime.port)}
            (ändern nur in der Einstellungsdatei, dann Neustart).</p>`;
    }

    formHtml(group) {
        const fields = this.data.settings.filter(setting => setting.group === group);
        const field = original => {
            const setting = this.draft[original.key] !== undefined && original.type !== "secret" ? { ...original, value: this.draft[original.key] } : original;
            const id = `setting-${setting.key}`;
            const source = setting.source === "admin" ? `<span class="setup-source">hier gespeichert <button type="button" class="setup-link" data-remove="${setting.key}" title="Wert aus dem Adminbereich entfernen - dann gilt die Einstellungsdatei">Entfernen</button></span>`
                : setting.source === "env" ? `<span class="setup-source">aus der Einstellungsdatei</span>` : "";
            let input;
            if (setting.type === "select") {
                const value = setting.value || setting.placeholder || "";
                input = `<select id="${id}" name="${setting.key}">${setting.options.map(([option, label]) => `<option value="${esc(option)}" ${option === value ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
            } else if (setting.type === "textarea") {
                input = `<textarea id="${id}" name="${setting.key}" rows="3">${esc(setting.value)}</textarea>`;
            } else if (setting.type === "secret") {
                input = `<input id="${id}" name="${setting.key}" type="password" autocomplete="new-password" placeholder="${setting.isSet ? `gespeichert (${esc(setting.masked)}) - leer lassen = unverändert` : "noch nicht eingetragen"}">`;
            } else {
                const type = setting.type === "number" ? "text" : setting.type;
                input = `<input id="${id}" name="${setting.key}" type="${type}" ${setting.type === "number" ? 'inputmode="numeric"' : ""} value="${esc(setting.value)}" placeholder="${esc(setting.placeholder ?? "")}">`;
            }
            return `
                <div class="setup-field">
                    <label for="${id}">${esc(setting.label)}${setting.required ? ' <span class="setup-required" title="Pflichtangabe">*</span>' : ""} ${source}</label>
                    ${input}
                    ${setting.warning ? `<p class="admin-warning">${esc(setting.warning)}</p>` : ""}
                    ${setting.help ? `<small>${esc(setting.help)}</small>` : ""}
                    ${setting.key === "AI_PRICE_CENTS" ? `<div data-ai-profit>${AiProfit.html(setting.value || setting.placeholder, this.vatRate())}</div>` : ""}
                </div>`;
        };
        return `
            <form class="setup-form" data-form="${group}">
                <h3>Einstellungen</h3>
                ${fields.map(field).join("")}
                <div><button type="submit" class="primary">Speichern</button></div>
            </form>`;
    }

    /** Eingestellter Umsatzsteuersatz (für den Gewinnrechner). */
    vatRate() {
        const setting = this.data?.settings?.find(item => item.key === "INVOICE_VAT_RATE");
        const value = Number(setting?.value || setting?.placeholder || 19);
        return Number.isFinite(value) ? value : 19;
    }

    actionsHtml(actions) {
        if (!actions.length) return "";
        const html = actions.map(action => ({
            "test-mail": `<form class="setup-action" data-action="test-mail"><input type="email" name="to" placeholder="deine@adresse.de" required><button type="submit" class="secondary">Testmail senden</button></form>`,
            "mail-dns": `<button type="button" class="secondary" data-action="mail-dns">Spam-Schutz prüfen (SPF, DKIM, DMARC)</button>`,
            "check-paypal": `<button type="button" class="secondary" data-action="check" data-target="paypal">Verbindung zu PayPal prüfen</button>`,
            "check-testdata": `<button type="button" class="secondary" data-action="check" data-target="testdata">Verbindung zum Testdaten-Repository prüfen</button> <a class="button secondary" href="#reiter=verbesserungen">Zu den Beispielseiten</a>`,
            "check-stripe": `<button type="button" class="secondary" data-action="check" data-target="stripe">Verbindung zu Stripe prüfen</button>`,
            "invoice-preview": `<a class="button secondary" href="/api/admin/invoice-preview" target="_blank" rel="noopener">Musterrechnung ansehen</a> <a class="button secondary" href="/api/admin/invoice-preview?format=xml" download>Muster-E-Rechnung (XML)</a>`,
            "netcup-guide": `<a class="button secondary" href="/admin/netcup-einstellungen.html" target="_blank">netcup-Anleitung öffnen</a>`,
            "einvoice-check": `<button type="button" class="secondary" data-action="einvoice-check">E-Rechnung prüfen</button>`,
            "legal-pages": `<a class="button secondary" href="/#/impressum" target="_blank">Impressum ansehen</a> <a class="button secondary" href="/#/datenschutz" target="_blank">Datenschutz ansehen</a>`,
            "terms-pages": `<a class="button secondary" href="/#/agb" target="_blank">AGB ansehen</a> <a class="button secondary" href="/#/widerruf" target="_blank">Widerrufsbelehrung ansehen</a> <a class="button secondary" href="/#/widerrufen" target="_blank">Widerrufsfunktion ansehen</a>`
        }[action] ?? "")).join("");
        return `<div class="setup-actions"><h3>Prüfen</h3>${html}</div>`;
    }

    bind() {
        // Befehle kopieren
        this.container.querySelectorAll("pre[data-copy]").forEach(pre => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "secondary setup-copy";
            button.textContent = "Kopieren";
            button.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(pre.firstChild.textContent);
                    button.textContent = "Kopiert";
                } catch {
                    button.textContent = "Bitte markieren";
                }
            };
            pre.appendChild(button);
        });

        this.container.querySelectorAll("[data-step]").forEach(button => {
            button.onclick = () => {
                this.current = button.dataset.step;
                this.message = null;
                this.draft = {};
                history.replaceState(null, "", `#reiter=einrichtung&schritt=${this.current}`);
                this.draw();
                this.container.querySelector(".setup-panel")?.scrollIntoView({ block: "start" });
            };
        });

        // Gewinnrechner: rechnet beim Tippen neu (ohne zu speichern)
        const price = this.container.querySelector('[name="AI_PRICE_CENTS"]');
        const profit = this.container.querySelector("[data-ai-profit]");
        if (price && profit) price.oninput = () => { profit.innerHTML = AiProfit.html(price.value.trim() || 5, this.vatRate()); };

        const form = this.container.querySelector("[data-form]");
        if (form) form.onsubmit = event => {
            event.preventDefault();
            const values = {};
            new FormData(form).forEach((value, key) => { values[key] = value; });
            this.draft = values;
            this.run(async () => {
                this.data = await this.request("/settings", { values });
                this.draft = {};
                return ["ok", "Gespeichert - gilt sofort."];
            });
        };

        this.container.querySelectorAll("[data-remove]").forEach(button => {
            button.onclick = () => this.run(async () => {
                this.data = await this.request("/settings", { values: { [button.dataset.remove]: null } });
                return ["ok", "Entfernt - es gilt wieder der Wert aus der Einstellungsdatei."];
            });
        });

        const done = this.container.querySelector("[data-done]");
        if (done) done.onchange = () => this.run(async () => {
            const result = await this.request("/checklist", { step: this.current, done: done.checked });
            this.data.checklist = result.checklist;
            return null;
        });

        const mail = this.container.querySelector('[data-action="test-mail"]');
        if (mail) mail.onsubmit = event => {
            event.preventDefault();
            this.run(async () => ["ok", (await this.request("/test-mail", { to: new FormData(mail).get("to") })).message]);
        };

        const mailDns = this.container.querySelector('[data-action="mail-dns"]');
        if (mailDns) mailDns.onclick = () => this.run(async () => {
            const result = await this.request("/mail-dns");
            return [result.ok ? "ok" : "error", result.message];
        });

        const einvoice = this.container.querySelector('[data-action="einvoice-check"]');
        if (einvoice) einvoice.onclick = () => this.run(async () => {
            const result = await this.request("/einvoice-check");
            if (result.errors.length) return ["error", `Für eine gültige E-Rechnung fehlt: ${result.errors.join(", ")}.`];
            if (result.xrechnung.length) return ["info", `E-Rechnung nach EN 16931 möglich. Für XRechnung fehlt noch: ${result.xrechnung.join(", ")}. (PLZ und Ort des Kunden kommen aus seiner Rechnungsadresse.)`];
            return ["ok", "Alle Angaben für XRechnung sind da. Gibt der Kunde PLZ und Ort an, wird die E-Rechnung eine XRechnung 3.0."];
        });

        this.container.querySelectorAll('[data-action="check"]').forEach(button => {
            button.onclick = () => this.run(async () => {
                const result = await this.request("/check", { target: button.dataset.target });
                return [result.ok ? "ok" : "error", result.message];
            });
        });
    }

    async run(action) {
        this.container.querySelectorAll("button").forEach(button => { button.disabled = true; });
        try {
            this.message = await action();
        } catch (error) {
            this.message = ["error", error.message];
        }
        this.draw();
    }
}
