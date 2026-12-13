// payment/client/PaymentWidget.js
/**
 * Bezahlblock (Blackbox, ohne Abhängigkeiten): Laufzeit und Zahlungsart wählen (PayPal mit Originallogo von
 * PayPal, Kreditkarte, Überweisung), Zusammenfassung mit Gesamtpreis, AGB bestätigen, gesondert dem sofortigen
 * Beginn zustimmen (Widerrufsrecht), optional Rechnungsadresse, dann "Zahlungspflichtig bestellen" (§ 312j BGB).
 * Dazu die eigenen Zahlungen mit Rechnung (PDF) und E-Rechnung (XML). Spricht nur mit den Routen des Bausteins
 * (Standard /api/payment). Stile: payment/client/payment.css.
 *
 *   const widget = new PaymentWidget(document.querySelector("#paymentBlock"), {
 *       apiBase: "/api/payment",
 *       qrSvg: text => QrCode.encode(text).toSvg(),   // optional: GiroCode für Überweisungen
 *       onPaid: () => { ... }                          // optional: z.B. Kontostand neu laden
 *   });
 *   widget.render();
 */
export class PaymentWidget {
    static STATUS = {
        pending: "Überweisung offen - wird nach Eingang freigeschaltet",
        redirected: "beim Zahlungsanbieter begonnen",
        paid: "bezahlt",
        cancelled: "abgebrochen",
        rejected: "abgelehnt"
    };
    // Offizielles PayPal-Logo, von PayPal für Händler bereitgestellt (wird bei PayPal geladen)
    static PAYPAL_LOGO = "https://www.paypalobjects.com/webstatic/mktg/Logo/pp-logo-100px.png";

    // Eigene, schlichte Symbole (keine Marken): Karte und Überweisung
    static ICONS = {
        card: `<svg class="payment-icon" viewBox="0 0 48 32" aria-hidden="true"><rect x="1" y="1" width="46" height="30" rx="4" fill="#1e3a8a"/><rect x="1" y="7" width="46" height="6" fill="#0f172a"/><rect x="6" y="17" width="9" height="7" rx="1.5" fill="#fbbf24"/><rect x="19" y="21" width="22" height="3" rx="1.5" fill="#cbd5e1"/></svg>`,
        bank: `<svg class="payment-icon" viewBox="0 0 48 32" aria-hidden="true"><path d="M24 2 4 11h40z" fill="#0f766e"/><rect x="4" y="12" width="40" height="3" fill="#0f766e"/><g fill="#14b8a6"><rect x="8" y="16" width="4" height="10"/><rect x="17" y="16" width="4" height="10"/><rect x="27" y="16" width="4" height="10"/><rect x="36" y="16" width="4" height="10"/></g><rect x="3" y="27" width="42" height="3" fill="#0f766e"/><text x="24" y="11" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" font-weight="bold" fill="#fff">€</text></svg>`
    };

    static REFUND_STATUS = {
        done: "Erstattet",
        open: "Erstattung wird überwiesen",
        processing: "Erstattung in Bearbeitung",
        failed: "Erstattung wird von Hand erledigt"
    };

    static RESULT = {
        ok: ["ok", "Danke! Deine Zahlung ist eingegangen, die Laufzeit ist freigeschaltet. Die Rechnung kommt per E-Mail."],
        offen: ["info", "Die Zahlung wird noch vom Zahlungsanbieter geprüft. Die Freischaltung folgt automatisch."],
        abgebrochen: ["info", "Die Zahlung wurde abgebrochen. Es wurde nichts abgebucht."],
        fehler: ["error", "Die Zahlung konnte nicht abgeschlossen werden. Bitte erneut versuchen oder eine andere Zahlungsart wählen."]
    };

    /**
     * @param {HTMLElement} container Bereich für den Block.
     * @param {{apiBase?: string, qrSvg?: Function, onPaid?: Function, title?: string}} [options]
     */
    constructor(container, options = {}) {
        this.container = container;
        this.apiBase = options.apiBase ?? "/api/payment";
        this.qrSvg = options.qrSvg ?? null;
        this.onPaid = options.onPaid ?? (() => {});
        this.title = options.title ?? "Laufzeit kaufen";
        this.config = null;
        this.payments = [];
        this.months = null;
        this.method = null;
        this.acceptTerms = false;
        this.earlyStart = false;
        this.billing = {};
        this.billingOpen = false;
        this.bank = null;
        this.message = null;
        this.busy = false;
    }

    static escape(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    money(cents) {
        const currency = this.config?.currency ?? "EUR";
        return new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(cents / 100);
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
        this.readResult();
        try {
            this.config = await this.request("/config");
            this.months ??= Math.max(this.config.minMonths, Math.min(3, this.config.maxMonths));
            await this.loadMine(true);
        } catch (error) {
            this.message = ["error", error.message];
        }
        this.draw();
    }

    async loadMine(prefill = false) {
        const mine = await this.request("/mine");
        this.payments = mine.payments;
        if (prefill && mine.billing && !Object.keys(this.billing).length) this.billing = { ...mine.billing };
        // Verlängern: Angaben der letzten Bestellung übernehmen (änderbar); Zustimmungen gelten je Bestellung neu
        if (prefill && mine.last && !this.lastApplied) {
            this.lastApplied = true;
            this.last = mine.last;
            const config = this.config;
            if (config && mine.last.months >= config.minMonths && mine.last.months <= config.maxMonths) this.months = mine.last.months;
            if (config?.methods?.[mine.last.method]) this.method = mine.last.method;
            this.compact = Boolean(this.method);
        }
    }

    total() {
        return this.months * this.config.priceCentsPerMonth;
    }

    addressRequired() {
        return this.total() > (this.config.addressRequiredAboveCents ?? Infinity);
    }

    vatText() {
        const rate = this.config.vatRate;
        if (rate === null || rate === undefined) return "";
        return rate > 0 ? `inkl. ${rate} % Umsatzsteuer` : "keine Umsatzsteuer (Kleinunternehmer, § 19 UStG)";
    }

    /**
     * Ergebnis nach der Rückkehr vom Zahlungsanbieter (?zahlung=...) oben im Block anzeigen (bleibt stehen, bis
     * die Seite verlassen wird) und aus der Adresse entfernen.
     */
    readResult() {
        const params = new URLSearchParams(location.search);
        const result = params.get("zahlung");
        if (!result) return;
        this.result = result;
        this.resultMessage = PaymentWidget.RESULT[result] ?? null;
        params.delete("zahlung");
        const query = params.toString();
        history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
        if (result === "ok") this.onPaid();
    }

    draw() {
        const esc = PaymentWidget.escape;
        const config = this.config;
        if (!config) {
            this.container.innerHTML = `<div class="payment-block">${this.messageHtml()}</div>`;
            return;
        }

        const methods = config.methods;
        const none = !methods.paypal && !methods.card && !methods.bank;
        const options = [];
        for (let months = config.minMonths; months <= config.maxMonths; months++) {
            options.push(`<option value="${months}" ${months === this.months ? "selected" : ""}>${months === 1 ? "1 Monat" : `${months} Monate`} - ${this.money(months * config.priceCentsPerMonth)}</option>`);
        }
        const disabled = this.busy ? "disabled" : "";
        const links = config.links ?? {};
        const label = this.months === 1 ? "1 Monat" : `${this.months} Monate`;

        this.container.innerHTML = `
            <div class="payment-block">
                ${this.testHtml()}
                ${this.resultHtml()}
                ${this.statusHtml()}
                <h3>${esc(this.last ? "Laufzeit verlängern" : this.title)}</h3>
                <p class="payment-price">${this.money(config.priceCentsPerMonth)} je Monat. Die Laufzeit verlängert sich ab heute bzw. ab dem Ende der bezahlten Zeit und endet automatisch - kein Abo, keine Kündigung nötig.</p>
                ${none ? `<p class="payment-message payment-message--info">Zahlungen sind noch nicht eingerichtet.</p>` : `
                    ${this.compact ? this.compactHtml(label) : `
                    <label class="payment-row">
                        <span>Laufzeit</span>
                        <select data-payment-months ${disabled}>${options.join("")}</select>
                    </label>
                    <fieldset class="payment-methods" ${disabled}>
                        <legend>Zahlungsart</legend>
                        ${methods.paypal ? this.methodHtml("paypal", `<img class="payment-logo" src="${PaymentWidget.PAYPAL_LOGO}" alt="PayPal" width="100" height="26" referrerpolicy="no-referrer" onerror="this.remove()">`, "PayPal") : ""}
                        ${methods.card ? this.methodHtml("card", PaymentWidget.ICONS.card, `Kreditkarte${methods.cardVia === "paypal" ? " <small>(über PayPal, ohne Konto)</small>" : ""}`) : ""}
                        ${methods.bank ? this.methodHtml("bank", PaymentWidget.ICONS.bank, "Überweisung <small>(Freischaltung nach Eingang)</small>") : ""}
                    </fieldset>
                    ${this.billingHtml()}`}
                    <div class="payment-summary">
                        <p><strong>Deine Bestellung:</strong> ${esc(config.productName)} - Nutzung mit Konto, Laufzeit ${label}, endet automatisch.</p>
                        <p class="payment-total">Gesamtpreis: <strong>${this.money(this.total())}</strong> ${esc(this.vatText())}</p>
                    </div>
                    <label class="payment-check">
                        <input type="checkbox" data-payment-terms ${this.acceptTerms ? "checked" : ""} ${disabled}>
                        <span>Ich akzeptiere die <a href="${esc(links.terms)}" target="_blank" rel="noopener">AGB</a>. Die <a href="${esc(links.withdrawal)}" target="_blank" rel="noopener">Widerrufsbelehrung</a> habe ich zur Kenntnis genommen.</span>
                    </label>
                    <label class="payment-check">
                        <input type="checkbox" data-payment-early ${this.earlyStart ? "checked" : ""} ${disabled}>
                        <span>Ich verlange ausdrücklich, dass die Leistung sofort - vor Ende der Widerrufsfrist - beginnt. Mir ist bekannt, dass ich bei einem Widerruf einen anteiligen Betrag für die bis dahin genutzte Zeit zahle (Wertersatz).</span>
                    </label>
                    <div class="payment-order">
                        <button type="button" class="payment-button payment-button--order" data-payment-order ${disabled}>Zahlungspflichtig bestellen</button>
                    </div>`}
                ${this.messageHtml()}
                ${this.bank ? this.bankHtml(this.bank) : ""}
                ${this.historyHtml()}
            </div>
        `;
        this.bind();
    }

    /** Verlängern wie beim letzten Mal: kurze Übersicht mit "Ändern". */
    compactHtml(label) {
        const esc = PaymentWidget.escape;
        const methodName = { paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[this.method] ?? this.method;
        const icon = this.method === "paypal"
            ? `<img class="payment-logo" src="${PaymentWidget.PAYPAL_LOGO}" alt="PayPal" width="100" height="26" referrerpolicy="no-referrer" onerror="this.remove()">`
            : PaymentWidget.ICONS[this.method] ?? "";
        const b = this.billing ?? {};
        const address = [b.company, b.name, b.street, [b.zip, b.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
        return `
            <div class="payment-compact">
                <p class="payment-hint">Wie bei deiner letzten Bestellung - du kannst alles ändern:</p>
                <div class="payment-compact-row">
                    <span class="payment-method-icon">${icon}</span>
                    <span><strong>${esc(label)}</strong> per <strong>${esc(methodName)}</strong>${address ? `<br><small>Rechnungsadresse: ${esc(address)}</small>` : ""}</span>
                    <button type="button" class="payment-button" data-payment-edit>Ändern</button>
                </div>
            </div>`;
    }

    methodHtml(method, icon, text) {
        return `
            <label class="payment-method ${this.method === method ? "payment-method--active" : ""}">
                <input type="radio" name="payment-method" value="${method}" data-payment-method ${this.method === method ? "checked" : ""}>
                <span class="payment-method-icon">${icon}</span>
                <span class="payment-method-text">${text}</span>
            </label>`;
    }

    billingHtml() {
        const esc = PaymentWidget.escape;
        const required = this.addressRequired();
        const value = key => esc(this.billing[key] ?? "");
        const field = (key, label, attrs = "") => `
            <label class="payment-field"><span>${label}</span><input data-billing="${key}" value="${value(key)}" ${attrs}></label>`;
        return `
            <details class="payment-billing" ${this.billingOpen || required ? "open" : ""}>
                <summary>Rechnungsadresse ${required ? "<strong>(Pflicht bei über 250 €)</strong>" : "(freiwillig)"}</summary>
                <p class="payment-hint">Steht auf der Rechnung und in der E-Rechnung. Ohne Angabe enthält die Rechnung deinen Namen bzw. deine E-Mail-Adresse.</p>
                <div class="payment-billing-grid">
                    ${field("name", "Name", 'maxlength="80" autocomplete="name"')}
                    ${field("company", "Firma (optional)", 'maxlength="80" autocomplete="organization"')}
                    ${field("street", "Straße und Hausnummer", 'maxlength="80" autocomplete="street-address"')}
                    ${field("zip", "PLZ", 'maxlength="10" autocomplete="postal-code" inputmode="numeric"')}
                    ${field("city", "Ort", 'maxlength="60" autocomplete="address-level2"')}
                    ${field("country", "Land (Kürzel)", 'maxlength="2" placeholder="DE" autocomplete="country"')}
                    ${field("vatId", "USt-IdNr. (nur Firmen, optional)", 'maxlength="20"')}
                </div>
            </details>`;
    }

    /** Bestätigung nach der Rückkehr vom Zahlungsanbieter - mit Betrag und Kennung der Zahlung. */
    resultHtml() {
        if (!this.resultMessage) return "";
        const [type] = this.resultMessage;
        let text = this.resultMessage[1];
        const latest = (this.payments ?? [])[0];
        if (this.result === "ok" && latest?.status === "paid") {
            text = `Danke! Deine Zahlung über ${this.money(latest.amountCents)} (${latest.reference}) ist eingegangen, die Laufzeit ist freigeschaltet.${latest.invoiceNumber ? ` Die Rechnung ${latest.invoiceNumber} steht unten und kommt per E-Mail.` : ""}`;
        }
        return `<p class="payment-message payment-message--${type} payment-result" role="status">${PaymentWidget.escape(text)}</p>`;
    }

    /** Hinweis im Testbetrieb (PayPal-Sandbox bzw. Stripe-Test): kein echtes Geld. */
    testHtml() {
        const test = this.config?.testMode;
        if (!test || (!test.paypal && !test.card)) return "";
        const which = test.paypal && test.card ? "PayPal und Kreditkarte" : test.paypal ? "PayPal" : "Kreditkarte";
        return `<p class="payment-message payment-message--info payment-test-mode"><strong>Testbetrieb:</strong> ${which} laufen gerade mit Spielgeld (Sandbox) - es wird nichts abgebucht, die Rechnung heißt TEST-... und ist keine gültige Rechnung.</p>`;
    }

    /** Stand der letzten Zahlung - dauerhaft oben im Zahlungsbereich. */
    statusHtml() {
        const esc = PaymentWidget.escape;
        const latest = (this.payments ?? []).find(payment => payment.status !== "created");
        if (!latest) return "";
        const method = { paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[latest.method] ?? latest.method;
        const date = value => value ? new Date(value).toLocaleDateString("de-DE") : "";
        const state = {
            paid: `bezahlt am ${date(latest.paidAt)}`,
            pending: "offen - wird nach Eingang freigeschaltet",
            redirected: `bei ${method} begonnen - die Bestätigung des Anbieters steht noch aus`,
            cancelled: "abgebrochen - es wurde nichts abgebucht",
            rejected: "abgelehnt"
        }[latest.status] ?? latest.status;
        const tone = latest.status === "paid" ? "ok" : latest.status === "cancelled" || latest.status === "rejected" ? "error" : "info";
        return `
            <div class="payment-status payment-status--${tone}">
                <span><strong>Zahlungsstatus:</strong> ${latest.test ? "<strong>[TEST]</strong> " : ""}${esc(latest.reference)} · ${latest.months === 1 ? "1 Monat" : `${latest.months} Monate`} · ${this.money(latest.amountCents)} per ${esc(method)} - ${esc(state)}</span>
                ${latest.status === "redirected" ? `<button type="button" class="payment-button" data-payment-refresh>Status aktualisieren</button>` : ""}
            </div>`;
    }

    messageHtml() {
        if (!this.message) return "";
        const [type, text] = this.message;
        return `<p class="payment-message payment-message--${type}" role="status">${PaymentWidget.escape(text)}</p>`;
    }

    bankHtml(bank) {
        const esc = PaymentWidget.escape;
        const row = (label, value, copy = true) => `
            <div class="payment-bank-row"><span>${label}</span><strong>${esc(value)}</strong>
            ${copy ? `<button type="button" class="payment-copy" data-payment-copy="${esc(value)}" title="Kopieren">Kopieren</button>` : ""}</div>`;
        let qr = "";
        if (this.qrSvg && bank.epcQr) {
            try {
                qr = `<div class="payment-qr">${this.qrSvg(bank.epcQr)}<small>Mit der Banking-App scannen (GiroCode)</small></div>`;
            } catch {
                qr = "";
            }
        }
        return `
            <div class="payment-bank">
                <p><strong>Bitte überweise:</strong> Die Laufzeit wird freigeschaltet, sobald das Geld eingegangen ist; du bekommst eine E-Mail.
                   Bitte den Verwendungszweck genau so übernehmen.</p>
                <div class="payment-bank-grid">
                    <div>
                        ${row("Empfänger", bank.holder)}
                        ${row("IBAN", bank.iban)}
                        ${bank.bic ? row("BIC", bank.bic) : ""}
                        ${bank.bankName ? row("Bank", bank.bankName, false) : ""}
                        ${row("Betrag", `${bank.amount.replace(".", ",")} ${bank.currency}`)}
                        ${row("Verwendungszweck", bank.purpose)}
                    </div>
                    ${qr}
                </div>
            </div>`;
    }

    historyHtml() {
        if (!this.payments.length) return "";
        const esc = PaymentWidget.escape;
        const rows = this.payments.map(payment => `
            <li class="payment-history-item payment-history-item--${esc(payment.status)}">
                <span>${payment.test ? "<strong>[TEST]</strong> " : ""}${new Date(payment.createdAt).toLocaleDateString("de-DE")}: ${payment.months === 1 ? "1 Monat" : `${payment.months} Monate`},
                    ${this.money(payment.amountCents)}, ${esc({ paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[payment.method] ?? payment.method)}
                    - ${esc(PaymentWidget.STATUS[payment.status] ?? payment.status)}${payment.status === "paid" && payment.paidAt ? ` am ${new Date(payment.paidAt).toLocaleDateString("de-DE")}` : ""}
                    <small>(${esc(payment.reference)})</small></span>
                ${payment.invoiceNumber ? `<span class="payment-history-actions">
                    <a class="payment-link" href="${this.apiBase}/invoice?id=${encodeURIComponent(payment.id)}" target="_blank" rel="noopener">Rechnung ${esc(payment.invoiceNumber)} (PDF)</a>
                    ${payment.eInvoice ? `<a class="payment-link" href="${this.apiBase}/invoice?id=${encodeURIComponent(payment.id)}&amp;format=xml" download="${esc(payment.invoiceNumber)}.xml" title="E-Rechnung nach EN 16931 zum Einlesen in Buchhaltungsprogramme">E-Rechnung (XML)</a>` : ""}
                </span>` : ""}
                ${payment.withdrawn ? `<span class="payment-withdrawn">Widerruf eingegangen</span>` : ""}
                ${payment.refund?.status === "waived" ? `<span class="payment-refund">Gekündigt - keine Erstattung von ${this.money(payment.refund.waivedCents)} möglich (keine Kontoangaben)</span>` : payment.refund && payment.refund.status !== "none" ? `<span class="payment-refund payment-refund--${esc(payment.refund.status)}">
                    ${esc(PaymentWidget.REFUND_STATUS[payment.refund.status] ?? payment.refund.status)}: ${this.money(payment.refund.amountCents)}
                    ${payment.refund.status === "done" ? "zurück auf" : "an"} ${esc(payment.refund.target)}
                    (${payment.refund.type === "withdrawal" ? "Widerruf" : `Kündigung, ${payment.refund.months} Restmonat${payment.refund.months === 1 ? "" : "e"}`})
                </span>` : payment.refund ? `<span class="payment-refund">Gekündigt - keine Erstattung (angefangener Monat)</span>` : ""}
                ${payment.refund?.correctionNumber ? `<span class="payment-history-actions">
                    <a class="payment-link" href="${this.apiBase}/invoice?id=${encodeURIComponent(payment.id)}&amp;doc=correction" target="_blank" rel="noopener">Rechnungskorrektur ${esc(payment.refund.correctionNumber)} (PDF)</a>
                    <a class="payment-link" href="${this.apiBase}/invoice?id=${encodeURIComponent(payment.id)}&amp;doc=correction&amp;format=xml" download="${esc(payment.refund.correctionNumber)}.xml">E-Rechnung (XML)</a>
                </span>` : ""}
                ${payment.status === "pending" ? `
                    <span class="payment-history-actions">
                        <button type="button" class="payment-link" data-payment-show="${esc(payment.id)}">Bankdaten</button>
                        <button type="button" class="payment-link" data-payment-cancel="${esc(payment.id)}">Zurückziehen</button>
                    </span>` : ""}
            </li>`).join("");
        return `<div class="payment-history"><h4>Deine Zahlungen</h4><ul>${rows}</ul></div>`;
    }

    bind() {
        const refresh = this.container.querySelector("[data-payment-refresh]");
        if (refresh) refresh.onclick = async () => {
            refresh.disabled = true;
            const wasOpen = (this.payments ?? []).some(payment => payment.status === "redirected");
            try {
                await this.loadMine();
                if (wasOpen && (this.payments ?? [])[0]?.status === "paid") {
                    this.result = "ok";
                    this.resultMessage = PaymentWidget.RESULT.ok;
                    this.onPaid();
                }
            } catch (error) {
                this.message = ["error", error.message];
            }
            this.draw();
        };
        const select = this.container.querySelector("[data-payment-months]");
        if (select) select.onchange = () => { this.months = Number(select.value); this.bank = null; this.draw(); };

        this.container.querySelectorAll("[data-payment-method]").forEach(input => {
            input.onchange = () => { this.method = input.value; this.message = null; this.draw(); };
        });
        const terms = this.container.querySelector("[data-payment-terms]");
        if (terms) terms.onchange = () => { this.acceptTerms = terms.checked; };
        const early = this.container.querySelector("[data-payment-early]");
        if (early) early.onchange = () => { this.earlyStart = early.checked; };
        const billing = this.container.querySelector(".payment-billing");
        if (billing) billing.ontoggle = () => { this.billingOpen = billing.open; };
        this.container.querySelectorAll("[data-billing]").forEach(input => {
            input.oninput = () => { this.billing[input.dataset.billing] = input.value; };
        });
        const edit = this.container.querySelector("[data-payment-edit]");
        if (edit) edit.onclick = () => { this.compact = false; this.draw(); };
        const order = this.container.querySelector("[data-payment-order]");
        if (order) order.onclick = () => this.order();

        this.container.querySelectorAll("[data-payment-copy]").forEach(button => {
            button.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(button.dataset.paymentCopy);
                    button.textContent = "Kopiert";
                } catch {
                    button.textContent = "Bitte markieren";
                }
            };
        });
        this.container.querySelectorAll("[data-payment-show]").forEach(button => {
            button.onclick = () => {
                const payment = this.payments.find(item => item.id === button.dataset.paymentShow);
                this.bank = payment?.bank ?? null;
                this.draw();
            };
        });
        this.container.querySelectorAll("[data-payment-cancel]").forEach(button => {
            button.onclick = () => this.run(async () => {
                await this.request("/cancel", { id: button.dataset.paymentCancel });
                this.bank = null;
                this.message = ["info", "Die Überweisung wurde zurückgezogen."];
                await this.loadMine();
            });
        });
    }

    async run(action) {
        this.busy = true;
        this.draw();
        try {
            await action();
        } catch (error) {
            this.message = ["error", error.message];
        }
        this.busy = false;
        this.draw();
    }

    /** Prüft die Angaben vor der Bestellung; gibt eine Meldung zurück oder null. */
    orderProblem() {
        if (!this.method) return "Bitte eine Zahlungsart wählen.";
        if (!this.acceptTerms) return "Bitte die AGB bestätigen.";
        if (!this.earlyStart) return "Bitte bestätigen, dass die Leistung sofort beginnen soll.";
        if (this.addressRequired()) {
            const b = this.billing;
            if (!(b.name || b.company) || !b.street || !b.zip || !b.city) return "Bei Beträgen über 250 € bitte die Rechnungsadresse vollständig ausfüllen.";
        }
        return null;
    }

    order() {
        const problem = this.orderProblem();
        if (problem) {
            this.message = ["error", problem];
            this.draw();
            return Promise.resolve();
        }
        return this.run(async () => {
            const billing = Object.fromEntries(Object.entries(this.billing).map(([key, value]) => [key, String(value ?? "").trim()]).filter(([, value]) => value));
            const result = await this.request("/start", {
                months: this.months,
                method: this.method,
                acceptTerms: this.acceptTerms,
                earlyStart: this.earlyStart,
                billing: Object.keys(billing).length ? billing : null
            });
            if (result.redirectUrl) {
                this.message = ["info", "Weiter zum Zahlungsanbieter ..."];
                location.assign(result.redirectUrl);
                return;
            }
            this.bank = result.bank;
            this.acceptTerms = false;
            this.earlyStart = false;
            this.message = ["ok", "Danke für deine Bestellung! Bitte überweise den Betrag - die Bankdaten und die Bestellbestätigung haben wir dir auch per E-Mail geschickt."];
            await this.loadMine();
        });
    }
}
