// payment/client/CancelWidget.js
/**
 * Vertrag kündigen (Blackbox des Bezahlbausteins): zeigt, bis wann das Konto noch nutzbar ist und wie viel
 * erstattet wird (innerhalb von 14 Tagen nach der Bestellung: voller Betrag als Widerruf; sonst je voller
 * Restmonat der halbe Monatspreis) und wohin das Geld zurückgeht. Bei Überweisungen braucht die Erstattung
 * Kontoinhaber und IBAN (wird beim Tippen geprüft); ohne gültige Kontodaten erscheint ein Hinweis, dass wir das
 * Geld dann nicht zurückzahlen und damit auch der gesetzlichen Pflicht zur Erstattung nicht nachkommen können;
 * "Ohne Kontoangaben kündigen" = keine Erstattung (waiveRefund). Die Daten bleiben nach dem Ende
 * 60 Tage erhalten (Konto kann in der Zeit wieder verlängert werden) und werden dann gelöscht. Spricht nur mit /api/payment/contract-preview und /contract-cancel.
 *
 *   new CancelWidget(element, { onDone: result => ... }).render();
 *
 * Modus "delete" (Konto löschen): "Vertrag kündigen und Konto löschen" - kündigt mit Erstattung und ruft dann
 * onDelete(email) auf (das Programm löscht das Konto). Läuft kein Vertrag, nur "Konto löschen".
 *   new CancelWidget(element, { mode: "delete", email, onDelete: async email => ... }).render();
 */
export class CancelWidget {
    constructor(container, options = {}) {
        this.container = container;
        this.apiBase = options.apiBase ?? "/api/payment";
        this.onDone = options.onDone ?? (() => {});
        this.mode = options.mode ?? "cancel";
        this.showTitle = options.showTitle ?? true;   // false: Überschrift steht schon außen (z.B. Klappbereich)
        this.email = String(options.email ?? "").toLowerCase();
        this.onDelete = options.onDelete ?? (async () => {});
        this.confirmEmail = "";
        this.links = { terms: "#/agb", withdrawal: "#/widerruf", ...(options.links ?? {}) };
        this.quote = null;
        this.open = false;
        this.confirmed = false;
        this.iban = "";
        this.holder = "";
        this.message = null;
        this.busy = false;
        this.askWaive = false;   // Hinweis "ohne Kontodaten keine Erstattung" wird gezeigt
    }

    /** Länge der IBAN je Land (SEPA-Raum). */
    static IBAN_LENGTH = {
        AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27,
        GB: 22, GI: 23, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27,
        MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27, VA: 22
    };

    /**
     * Prüft eine IBAN (Länderlänge und Prüfziffer nach ISO 13616).
     * @returns {{ empty: boolean, valid: boolean, text: string, iban: string }}
     */
    static checkIban(value) {
        const iban = String(value ?? "").replace(/\s+/g, "").toUpperCase();
        if (!iban) return { empty: true, valid: false, text: "", iban };
        const country = iban.slice(0, 2);
        const length = CancelWidget.IBAN_LENGTH[country];
        if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return { empty: false, valid: false, text: "Eine IBAN beginnt mit dem Länderkürzel und zwei Ziffern, z.B. DE12 ...", iban };
        if (!length) return { empty: false, valid: false, text: `Länderkürzel ${country} gehört nicht zum SEPA-Raum.`, iban };
        if (iban.length < length) return { empty: false, valid: false, text: `Noch unvollständig: ${iban.length} von ${length} Zeichen.`, iban };
        if (iban.length > length) return { empty: false, valid: false, text: `Zu lang: ${country}-IBANs haben ${length} Zeichen.`, iban };
        const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
        let rest = 0;
        for (const digit of rearranged) rest = (rest * 10 + Number(digit)) % 97;
        if (rest !== 1) return { empty: false, valid: false, text: "Die Prüfziffer passt nicht - bitte auf Tippfehler prüfen.", iban };
        return { empty: false, valid: true, text: country === "DE" ? `IBAN gültig (Bankleitzahl ${iban.slice(4, 12)}).` : "IBAN gültig.", iban };
    }

    /** Erstattung per Überweisung offen (braucht Kontodaten)? */
    bankRefundCents() {
        return (this.quote?.items ?? []).filter(item => item.target === "Bankkonto").reduce((sum, item) => sum + item.amountCents, 0);
    }

    ibanHtml() {
        const esc = CancelWidget.escape;
        if (!this.quote?.needsIban) return "";
        const check = CancelWidget.checkIban(this.iban);
        return `
            <div class="cancel-bank">
                <p class="payment-hint">Du hast per Überweisung bezahlt. Für die Erstattung von <strong>${this.money(this.bankRefundCents())}</strong> brauchen wir dein Konto:</p>
                <div class="payment-billing-grid">
                    <label class="payment-field"><span>Kontoinhaber</span><input data-cancel-holder value="${esc(this.holder)}" maxlength="70" autocomplete="name"></label>
                    <label class="payment-field"><span>IBAN</span><input data-cancel-iban value="${esc(this.iban)}" maxlength="42" autocomplete="off" spellcheck="false" placeholder="DE.."></label>
                </div>
                <p class="cancel-iban-status ${check.valid ? "cancel-iban-status--ok" : check.empty ? "" : "cancel-iban-status--error"}" data-iban-status aria-live="polite">${esc(check.text)}</p>
                ${this.askWaive ? `
                    <div class="cancel-waive" role="alert">
                        <p><strong>Ohne Kontoangaben können wir dir ${this.money(this.bankRefundCents())} nicht zurückzahlen.</strong>
                           Wir überweisen nur auf ein Konto, das du uns nennst. Ohne Kontoinhaber und IBAN können wir der
                           ${this.quote?.withdrawal ? "gesetzlichen Pflicht zur Rückzahlung nach deinem Widerruf" : "Pflicht zur Erstattung"} nicht nachkommen.</p>
                        <p>Bitte gib deine Kontodaten an. Kündigst du ohne Kontoangaben, erfolgt keine Erstattung.</p>
                        <div class="withdrawal-actions">
                            <button type="button" class="payment-button" data-waive-back>Kontodaten eingeben</button>
                            <button type="button" class="payment-button payment-button--withdraw" data-waive-continue>Ohne Kontoangaben kündigen - keine Erstattung</button>
                        </div>
                    </div>` : ""}
            </div>`;
    }

    /**
     * Kontodaten vor dem Absenden prüfen.
     * @returns {"ok"|"waive"|"stop"} "waive": Hinweis zeigen (bzw. nach "Ohne Kontoangaben kündigen" ohne Erstattung).
     */
    checkBank(waive) {
        if (!this.quote?.needsIban) return "ok";
        const check = CancelWidget.checkIban(this.iban);
        if (!check.empty && !check.valid) {
            this.message = ["error", `IBAN ungültig: ${check.text}`];
            return "stop";
        }
        if (check.valid && !this.holder.trim()) {
            this.message = ["error", "Bitte den Kontoinhaber angeben."];
            return "stop";
        }
        if (check.empty && !waive) {
            this.askWaive = true;
            this.message = null;
            return "stop";
        }
        return check.empty ? "waive" : "ok";
    }

    cancelBody(waive) {
        return { confirm: true, iban: this.iban, holder: this.holder, ...(waive ? { waiveRefund: true } : {}) };
    }

    static escape(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    money(cents) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: this.quote?.currency ?? "EUR" }).format(cents / 100);
    }

    async request(path, body = null) {
        const response = await fetch(`${this.apiBase}${path}`, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        return data;
    }

    async render() {
        try {
            this.quote = await this.request("/contract-preview");
        } catch (error) {
            this.quote = null;
            this.message = ["error", error.message];
        }
        this.draw();
    }

    draw() {
        const esc = CancelWidget.escape;
        const quote = this.quote;
        if (this.mode === "delete") return this.drawDelete();
        if (!quote?.possible) {
            this.container.innerHTML = this.message ? `<p class="payment-message payment-message--${this.message[0]}" role="status">${esc(this.message[1])}</p>` : "";
            return;
        }
        const until = new Date(quote.accessUntil);
        const endsNow = until.getTime() <= Date.now() + 60 * 1000;
        const rows = quote.items.map(item => `
            <tr>
                <td>${esc(item.reference)}</td>
                <td>${item.type === "withdrawal"
                    ? `Widerruf (innerhalb ${quote.withdrawalDays} Tagen): voller Betrag`
                    : item.months ? `${item.months} voller Restmonat${item.months === 1 ? "" : "e"} × halber Monatspreis` : "nur der angefangene Monat - keine Erstattung"}</td>
                <td class="cancel-amount">${this.money(item.amountCents)}</td>
                <td>${item.amountCents ? `zurück auf dein ${esc(item.target)}` : ""}</td>
            </tr>`).join("");

        this.container.innerHTML = `
            <div class="payment-block payment-block--cancel">
                ${this.showTitle ? "<h3>Vertrag kündigen</h3>" : ""}
                ${!this.open ? `
                    <p>Du kannst jederzeit kündigen. Innerhalb von ${quote.withdrawalDays} Tagen nach der Bestellung bekommst du den vollen Betrag zurück,
                       danach für jeden vollen Restmonat den halben Monatspreis. Der angefangene Monat bleibt nutzbar.
                       Details: <a href="${esc(this.links.terms)}" target="_blank" rel="noopener">AGB</a>,
                       <a href="${esc(this.links.withdrawal)}" target="_blank" rel="noopener">Widerrufsbelehrung</a>.</p>
                    <div><button type="button" class="payment-button" data-cancel-open>Kündigung ansehen</button></div>` : `
                    <p class="cancel-summary">${endsNow
                        ? "<strong>Die bezahlte Nutzung endet sofort.</strong>"
                        : `Du kannst dein Konto noch bis <strong>${esc(until.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }))}</strong> nutzen.`}
                       Erstattung insgesamt: <strong>${this.money(quote.totalCents)}</strong>.</p>
                    <table class="cancel-table">
                        <thead><tr><th>Zahlung</th><th>Berechnung</th><th>Erstattung</th><th>Wohin</th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                    ${this.ibanHtml()}
                    <p class="payment-hint">Deine Daten bleiben nach dem Ende noch 60 Tage erhalten - in der Zeit kannst du dein Konto durch eine neue Laufzeit wieder aktivieren. Danach wird das Konto mit allen Bewerbungen und Dateien gelöscht. Eine Sicherung kannst du unter "Daten" herunterladen.</p>
                    <label class="payment-check"><input type="checkbox" data-cancel-confirm ${this.confirmed ? "checked" : ""}>
                        <span>Ich möchte meinen Vertrag kündigen.</span></label>
                    <div class="withdrawal-actions">
                        <button type="button" class="payment-button" data-cancel-close ${this.busy ? "disabled" : ""}>Abbrechen</button>
                        <button type="button" class="payment-button payment-button--withdraw" data-cancel-submit ${this.busy || !this.confirmed ? "disabled" : ""}>Vertrag kündigen</button>
                    </div>`}
                ${this.message ? `<p class="payment-message payment-message--${this.message[0]}" role="status">${esc(this.message[1])}</p>` : ""}
            </div>`;
        this.bind();
    }

    /** Konto löschen - mit laufendem Vertrag zusammen mit der Kündigung. */
    drawDelete() {
        const esc = CancelWidget.escape;
        const quote = this.quote;
        const withContract = Boolean(quote?.possible);
        const rows = withContract ? quote.items.filter(item => item.amountCents > 0).map(item => `
            <tr><td>${esc(item.reference)}</td><td>${item.type === "withdrawal" ? "Widerruf: voller Betrag" : `${item.months} Restmonat${item.months === 1 ? "" : "e"} × halber Monatspreis`}</td>
                <td class="cancel-amount">${this.money(item.amountCents)}</td><td>zurück auf dein ${esc(item.target)}</td></tr>`).join("") : "";
        this.container.innerHTML = `
            <div class="payment-block payment-block--cancel">
                <h3>${withContract ? "Vertrag kündigen und Konto löschen" : "Konto löschen"}</h3>
                <p>${withContract
                    ? "Dein Vertrag wird gekündigt und das Konto mit allen Bewerbungen und Dateien auf dem Server und in diesem Browser <strong>sofort</strong> gelöscht."
                    : "Löscht das Konto mit allen Bewerbungen und Dateien auf dem Server und in diesem Browser - sofort."}
                   Lade vorher bei Bedarf unter "Daten" eine Sicherung herunter.</p>
                ${withContract ? `
                    <p>Erstattung insgesamt: <strong>${this.money(quote.totalCents)}</strong>${quote.totalCents ? "" : " (nur der angefangene Monat ist offen)"}.</p>
                    ${rows ? `<table class="cancel-table"><thead><tr><th>Zahlung</th><th>Berechnung</th><th>Erstattung</th><th>Wohin</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
                    ${this.ibanHtml()}` : ""}
                <label class="payment-field"><span>Zur Bestätigung deine E-Mail-Adresse</span>
                    <input type="email" data-delete-email value="${esc(this.confirmEmail)}" autocomplete="off"></label>
                <div class="withdrawal-actions">
                    <button type="button" class="payment-button payment-button--withdraw" data-delete-submit ${this.busy ? "disabled" : ""}>${withContract ? "Vertrag kündigen und Konto löschen" : "Konto endgültig löschen"}</button>
                </div>
                ${this.message ? `<p class="payment-message payment-message--${this.message[0]}" role="status">${esc(this.message[1])}</p>` : ""}
            </div>`;
        this.bind();
        const email = this.container.querySelector("[data-delete-email]");
        if (email) email.oninput = () => { this.confirmEmail = email.value; };
        const submit = this.container.querySelector("[data-delete-submit]");
        if (submit) submit.onclick = () => this.submitDelete();
    }

    async submitDelete(waive = false) {
        if (this.confirmEmail.trim().toLowerCase() !== this.email) {
            this.message = ["error", "Zur Bestätigung bitte die E-Mail-Adresse des Kontos eingeben."];
            this.draw();
            return;
        }
        const bank = this.quote?.possible ? this.checkBank(waive) : "ok";
        if (bank === "stop") {
            this.draw();
            return;
        }
        this.askWaive = false;
        this.busy = true;
        this.draw();
        try {
            let result = null;
            if (this.quote?.possible) result = await this.request("/contract-cancel", { ...this.cancelBody(bank === "waive"), deleteData: true, deleteNow: true });
            await this.onDelete(this.confirmEmail.trim(), result);
        } catch (error) {
            this.busy = false;
            this.message = ["error", error.message];
            this.draw();
        }
    }

    bind() {
        const on = (selector, event, handler) => { const element = this.container.querySelector(selector); if (element) element[event] = handler; };
        on("[data-cancel-open]", "onclick", () => { this.open = true; this.message = null; this.draw(); this.reveal(); });
        on("[data-cancel-close]", "onclick", () => { this.open = false; this.message = null; this.draw(); });
        on("[data-cancel-confirm]", "onchange", event => {
            this.confirmed = event.target.checked;
            const submit = this.container.querySelector("[data-cancel-submit]");
            if (submit) submit.disabled = this.busy || !this.confirmed;
        });
        on("[data-cancel-iban]", "oninput", event => {
            this.iban = event.target.value;
            const check = CancelWidget.checkIban(this.iban);
            const status = this.container.querySelector("[data-iban-status]");
            if (status) {
                status.textContent = check.text;
                status.className = `cancel-iban-status ${check.valid ? "cancel-iban-status--ok" : check.empty ? "" : "cancel-iban-status--error"}`;
            }
        });
        on("[data-cancel-holder]", "oninput", event => { this.holder = event.target.value; });
        on("[data-waive-back]", "onclick", () => {
            this.askWaive = false;
            this.draw();
            this.container.querySelector("[data-cancel-holder]")?.focus();
        });
        on("[data-waive-continue]", "onclick", () => (this.mode === "delete" ? this.submitDelete(true) : this.submit(true)));
        on("[data-cancel-submit]", "onclick", () => this.submit());
    }

    /** Nach "Kündigung ansehen": den ganzen Bereich (mit Überschrift des Klappbereichs) ins Bild holen. */
    reveal() {
        const target = this.container.closest?.("details") ?? this.container;
        const rect = target.getBoundingClientRect?.();
        if (!rect || typeof window === "undefined") return;
        if (rect.top >= 0 && rect.bottom <= window.innerHeight) return;
        target.scrollIntoView({ behavior: "smooth", block: rect.height > window.innerHeight ? "start" : "end" });
    }

    async submit(waive = false) {
        if (!this.confirmed) {
            this.message = ["error", "Bitte bestätigen, dass du kündigen möchtest."];
            this.draw();
            return;
        }
        const bank = this.checkBank(waive);
        if (bank === "stop") {
            this.draw();
            return;
        }
        this.askWaive = false;
        this.busy = true;
        this.draw();
        try {
            const result = await this.request("/contract-cancel", this.cancelBody(bank === "waive"));
            const failed = result.refunds.filter(item => item.status === "failed").length;
            // Je Zahlung zeigen, was erstattet wurde (so ist sofort sichtbar, ob alle Zahlungen berücksichtigt sind)
            const state = { done: "erstattet", open: "wird überwiesen", processing: "in Bearbeitung", retrying: "wird erstattet (PayPal/Stripe kurz gestört, wird automatisch wiederholt)", failed: "nicht geklappt - wir erledigen es" };
            const lines = (result.refunds ?? []).filter(item => item.amountCents).map(item => `${item.reference}: ${this.money(item.amountCents)} ${state[item.status] ?? item.status}`);
            this.message = ["ok", `Gekündigt. ${result.totalCents ? `Erstattung insgesamt ${this.money(result.totalCents)}` : result.waivedCents ? "Ohne Kontoangaben keine Erstattung" : "Keine Erstattung"}${lines.length > 1 ? ` (${lines.join("; ")})` : failed ? " - die automatische Erstattung hat nicht geklappt, wir erledigen sie von Hand" : ""}. Eine Bestätigung kommt per E-Mail.`];
            this.open = false;
            this.busy = false;
            this.quote = { possible: false };
            this.draw();
            this.onDone(result);
        } catch (error) {
            this.busy = false;
            this.message = ["error", error.message];
            this.draw();
        }
    }
}
