// payment/client/WithdrawalForm.js
/**
 * Widerrufsfunktion nach § 356a BGB (Blackbox des Bezahlbausteins), zweistufig und ohne Anmeldung:
 *   1. Name, Vertrag (z.B. Kennung BM-... aus der E-Mail) und E-Mail für die Eingangsbestätigung angeben - kein Grund.
 *   2. Angaben prüfen und "Widerruf bestätigen" klicken. Der Server schickt sofort eine Eingangsbestätigung.
 *
 *   new WithdrawalForm(document.querySelector("#withdraw"), {
 *       apiBase: "/api/payment",
 *       prefill: { name, email, contract },     // optional, z.B. für angemeldete Kunden
 *       contracts: [{ value: "BM-ABC123", label: "..." }]   // optional: Auswahl eigener Verträge
 *   }).render();
 */
export class WithdrawalForm {
    constructor(container, options = {}) {
        this.container = container;
        this.apiBase = options.apiBase ?? "/api/payment";
        this.values = { name: "", contract: "", email: "", ...(options.prefill ?? {}) };
        this.contracts = options.contracts ?? [];
        this.stage = "input";
        this.message = null;
        this.result = null;
        this.busy = false;
    }

    static escape(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    render() {
        const esc = WithdrawalForm.escape;
        const message = this.message ? `<p class="payment-message payment-message--${this.message[0]}" role="status">${esc(this.message[1])}</p>` : "";

        if (this.stage === "done") {
            const received = new Date(this.result.receivedAt).toLocaleString("de-DE", { dateStyle: "full", timeStyle: "medium" });
            this.container.innerHTML = `
                <div class="withdrawal-form">
                    <p class="payment-message payment-message--ok" role="status">Deine Widerrufserklärung ist am ${esc(received)} Uhr eingegangen.
                       Eine Eingangsbestätigung haben wir an ${esc(this.result.withdrawal.email)} geschickt.</p>
                    ${this.summaryHtml(this.result.withdrawal)}
                    <p class="payment-hint">Die Bestätigung belegt nur den Eingang. Wir prüfen den Widerruf und melden uns per E-Mail.</p>
                </div>`;
            return;
        }

        if (this.stage === "confirm") {
            this.container.innerHTML = `
                <div class="withdrawal-form">
                    <p>Bitte prüfe deine Angaben. Mit dem Klick auf "Widerruf bestätigen" wird die Erklärung abgeschickt.</p>
                    ${this.summaryHtml(this.values)}
                    ${message}
                    <div class="withdrawal-actions">
                        <button type="button" class="payment-button" data-withdraw-back ${this.busy ? "disabled" : ""}>Angaben ändern</button>
                        <button type="button" class="payment-button payment-button--withdraw" data-withdraw-confirm ${this.busy ? "disabled" : ""}>Widerruf bestätigen</button>
                    </div>
                </div>`;
            this.container.querySelector("[data-withdraw-back]").onclick = () => { this.stage = "input"; this.message = null; this.render(); };
            this.container.querySelector("[data-withdraw-confirm]").onclick = () => this.send();
            return;
        }

        const contractInput = this.contracts.length
            ? `<select name="contract" required>
                   <option value="">Bitte wählen ...</option>
                   ${this.contracts.map(item => `<option value="${esc(item.value)}" ${item.value === this.values.contract ? "selected" : ""}>${esc(item.label)}</option>`).join("")}
               </select>`
            : `<input name="contract" value="${esc(this.values.contract)}" maxlength="200" required placeholder="z.B. BM-ABC123 oder Bestellung vom 01.12.2026">`;

        this.container.innerHTML = `
            <form class="withdrawal-form" novalidate>
                <label class="payment-field"><span>Dein Name</span>
                    <input name="name" value="${esc(this.values.name)}" maxlength="100" required autocomplete="name"></label>
                <label class="payment-field"><span>Welcher Vertrag? (Kennung aus der Bestell- oder Zahlungs-E-Mail, z.B. BM-ABC123)</span>
                    ${contractInput}</label>
                <label class="payment-field"><span>E-Mail-Adresse für die Eingangsbestätigung</span>
                    <input name="email" type="email" value="${esc(this.values.email)}" maxlength="200" required autocomplete="email"></label>
                ${message}
                <div class="withdrawal-actions">
                    <button type="submit" class="payment-button payment-button--withdraw">Weiter zur Bestätigung</button>
                </div>
            </form>`;
        const form = this.container.querySelector("form");
        form.onsubmit = event => {
            event.preventDefault();
            const data = new FormData(form);
            this.values = { name: String(data.get("name") ?? "").trim(), contract: String(data.get("contract") ?? "").trim(), email: String(data.get("email") ?? "").trim() };
            const problem = !this.values.name ? "Bitte deinen Namen angeben."
                : !this.values.contract ? "Bitte angeben, welchen Vertrag du widerrufen möchtest."
                : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.values.email) ? "Bitte eine gültige E-Mail-Adresse angeben."
                : null;
            this.message = problem ? ["error", problem] : null;
            if (!problem) this.stage = "confirm";
            this.render();
        };
    }

    summaryHtml(values) {
        const esc = WithdrawalForm.escape;
        return `
            <dl class="withdrawal-summary">
                <dt>Erklärung</dt><dd>Hiermit widerrufe ich den folgenden Vertrag.</dd>
                <dt>Name</dt><dd>${esc(values.name)}</dd>
                <dt>Vertrag</dt><dd>${esc(values.contract)}</dd>
                <dt>E-Mail für die Eingangsbestätigung</dt><dd>${esc(values.email)}</dd>
            </dl>`;
    }

    async send() {
        this.busy = true;
        this.render();
        try {
            const response = await fetch(`${this.apiBase}/withdraw`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(this.values)
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
            this.result = data;
            this.stage = "done";
            this.message = null;
        } catch (error) {
            this.message = ["error", `${error.message} Du kannst auch formlos per E-Mail widerrufen.`];
        }
        this.busy = false;
        this.render();
    }
}
