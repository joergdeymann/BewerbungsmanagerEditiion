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
 *       onPaid: () => { ... },                         // optional: z.B. Kontostand neu laden
 *       account: () => ({ paidUntil }),                // optional: bezahlt bis (für "Neu bezahlt bis")
 *       offers: { paid: [...], free: [...], freeHref },  // optional: Angebotskarten vor dem ersten Kauf
 *       onView: view => { ... }                        // optional: "overview" | "buy" | "extend"
 *   });
 *
 * Ansichten: "overview" (vor dem ersten Kauf zwei Angebotskarten "Konto mit Laufzeit" / "Kostenlos"),
 * "buy" (Formular mit Zusammenfassung) und "extend" (Laufzeit verlängern, Angaben der letzten Bestellung
 * vorbelegt und aufklappbar). Von außen: widget.show("extend"). "Deine Zahlungen" ist aufklappbar.
 *
 * Guthaben (product: "credit"): Betrag aus config.credit.packages wählen und aufladen; zeigt nur Guthaben-Zahlungen
 * (GET /mine?product=credit), Rückkehr vom Anbieter mit &produkt=guthaben.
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
        retrying: "Erstattung in Bearbeitung",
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
        this.account = options.account ?? (() => ({}));
        this.offers = options.offers ?? null;
        this.onView = options.onView ?? (() => {});
        this.onPayments = options.onPayments ?? (() => {});
        // "time" (Laufzeit in Monaten) oder "credit" (Guthaben aufladen)
        this.product = options.product === "credit" ? "credit" : "time";
        this.amountCents = null;
        this.view = "overview";
        this.detailsOpen = false;
        this.historyOpen = false;
        this.config = null;
        this.payments = [];
        this.months = null;
        this.method = null;
        this.acceptTerms = false;
        this.earlyStart = false;
        this.billing = {};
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
            const packages = this.config.credit?.packages ?? [];
            this.amountCents ??= packages[1] ?? packages[0] ?? null;
            await this.loadMine(true);
        } catch (error) {
            this.message = ["error", error.message];
        }
        this.draw();
    }

    async loadMine(prefill = false) {
        const mine = await this.request(this.isCredit() ? "/mine?product=credit" : "/mine");
        this.payments = mine.payments;
        this.onPayments(this.payments);
        if (prefill && mine.billing && !Object.keys(this.billing).length) this.billing = { ...mine.billing };
        // Verlängern: Angaben der letzten Bestellung übernehmen (änderbar); Zustimmungen gelten je Bestellung neu
        if (prefill && mine.last && !this.lastApplied) {
            this.lastApplied = true;
            this.last = mine.last;
            const config = this.config;
            if (config && !this.isCredit() && mine.last.months >= config.minMonths && mine.last.months <= config.maxMonths) this.months = mine.last.months;
            if (config?.methods?.[mine.last.method]) this.method = mine.last.method;
        }
    }

    isCredit() {
        return this.product === "credit";
    }

    total() {
        return this.isCredit() ? this.amountCents ?? 0 : this.months * this.config.priceCentsPerMonth;
    }

    /** Anzahl Einheiten je Betrag (z.B. "100 Anschreiben"), wenn der Server einen Einheitspreis nennt. */
    unitText(cents) {
        const unit = this.config?.credit?.unit;
        if (!unit?.cents) return "";
        return `<span class="payment-credit-unit">${Math.floor(cents / unit.cents).toLocaleString("de-DE")} ${PaymentWidget.escape(unit.label)}</span>`;
    }

    /** Bezeichnung einer Zahlung in Liste und Status. */
    itemLabel(payment) {
        // Betrag steht in Liste und Status ohnehin daneben
        if (payment.product === "credit") return this.config?.credit?.label || "Guthaben";
        return payment.months === 1 ? "1 Monat" : `${payment.months} Monate`;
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
        // Rückmeldung gehört zum anderen Bezahlblock (Laufzeit bzw. Guthaben)
        if ((params.get("produkt") === "guthaben") !== this.isCredit()) return;
        params.delete("produkt");
        this.result = result;
        this.resultMessage = PaymentWidget.RESULT[result] ?? null;
        if (this.isCredit() && result === "ok") this.resultMessage = ["ok", "Danke! Deine Zahlung ist eingegangen, das Guthaben ist gutgeschrieben. Die Rechnung kommt per E-Mail."];
        params.delete("zahlung");
        const query = params.toString();
        history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
        if (result === "ok") this.onPaid();
    }

    /** Ansicht wechseln ("overview", "buy", "extend"). */
    show(view) {
        this.view = view;
        this.message = null;
        if (view !== "overview") this.bank = null;
        this.draw();
        this.onView(view);
        this.container.scrollIntoView?.({ block: "start" });
    }

    /** Schon einmal gekauft (bezahlt bis gesetzt oder letzte Bestellung bekannt)? Dann gibt es nur "Verlängern". */
    hasBought() {
        return Boolean(this.account()?.paidUntil || this.last);
    }

    draw() {
        const config = this.config;
        if (!config) {
            this.container.innerHTML = `<div class="payment-block">${this.messageHtml()}</div>`;
            return;
        }
        const methods = config.methods;
        const none = !methods.paypal && !methods.card && !methods.bank;
        if (this.isCredit()) {
            this.container.innerHTML = `
                <div class="payment-block">
                    ${this.testHtml()}
                    ${this.resultHtml()}
                    ${this.statusHtml()}
                    ${none || !config.credit ? `<p class="payment-message payment-message--info">Aufladen ist noch nicht eingerichtet.</p>` : this.creditHtml()}
                    ${this.bank ? this.bankHtml(this.bank) : ""}
                    ${this.historyHtml()}
                </div>`;
            this.bind();
            return;
        }
        const view = none ? "overview" : this.view;
        const main = view === "buy" ? this.buyHtml()
            : view === "extend" ? this.extendHtml()
            : !this.hasBought() ? this.offersHtml(none) : "";

        // Kaufen/Verlängern stehen allein (nur "Zurück" und das Formular)
        const overview = view === "overview";
        this.container.innerHTML = `
            <div class="payment-block">
                ${overview ? this.testHtml() : ""}
                ${overview ? this.resultHtml() : ""}
                ${overview ? this.statusHtml() : ""}
                ${main}
                ${overview ? this.messageHtml() : ""}
                ${overview && this.bank ? this.bankHtml(this.bank) : ""}
                ${overview ? this.historyHtml() : ""}
            </div>
        `;
        this.bind();
    }

    /** Monatsangabe als Text. */
    monthsLabel(months) {
        return months === 1 ? "1 Monat" : `${months} Monate`;
    }

    /** Bezahlt bis nach dieser Bestellung (wie der Server: ab Ende der bezahlten Zeit, sonst ab heute). */
    untilAfter(months) {
        const current = Date.parse(this.account()?.paidUntil ?? "");
        const start = new Date(Number.isFinite(current) && current > Date.now() ? current : Date.now());
        const until = new Date(start);
        until.setMonth(until.getMonth() + months);
        if (until.getDate() !== start.getDate()) until.setDate(0);
        return until.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
    }

    /** Darin enthaltene Umsatzsteuer als Text ("darin 19 % USt. 0,96 €") oder der Hinweis ohne Steuer. */
    vatLine() {
        const rate = this.config.vatRate;
        if (rate === null || rate === undefined) return "";
        if (rate <= 0) return this.vatText();
        return `darin ${rate} % USt. ${this.money(Math.round(this.total() * rate / (100 + rate)))}`;
    }

    methodName(method) {
        return { paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[method] ?? method ?? "";
    }

    /** Angebotskarten vor dem ersten Kauf: "Konto mit Laufzeit" (Vorteile, Kaufen) und "Kostenlos". */
    offersHtml(none) {
        const esc = PaymentWidget.escape;
        const config = this.config;
        const offers = this.offers ?? {};
        const check = `<svg class="payment-offer-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
        const minus = `<svg class="payment-offer-check payment-offer-check--no" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>`;
        const list = items => (items ?? []).map(item => {
            const missing = typeof item === "object" && item.missing;
            const text = typeof item === "object" ? item.text : item;
            return `<li class="${missing ? "payment-offer-missing" : ""}">${missing ? minus : check}<span>${esc(text)}</span></li>`;
        }).join("");
        const rate = config.vatRate;
        const vat = rate > 0 ? `inkl. ${rate} % USt.` : rate === 0 ? "ohne USt. (§ 19 UStG)" : "";
        return `
            <div class="payment-offers">
                <h3 class="payment-offers-title">Was passt zu dir?</h3>
                <div class="payment-offers-grid">
                    <section class="payment-offer payment-offer--main">
                        <div class="payment-offer-head"><h4>${esc(config.productName || "Konto mit Laufzeit")}</h4><span class="payment-offer-tag">Empfohlen</span></div>
                        <p class="payment-offer-price"><strong>${this.money(config.priceCentsPerMonth)}</strong> <span>pro Monat${vat ? ` · ${vat}` : ""}</span></p>
                        <ul class="payment-offer-list">${list(offers.paid)}</ul>
                        ${none
                            ? `<p class="payment-message payment-message--info">Zahlungen sind noch nicht eingerichtet.</p>`
                            : `<button type="button" class="primary payment-offer-action" data-payment-view="buy">Laufzeit kaufen</button>`}
                    </section>
                    <section class="payment-offer">
                        <div class="payment-offer-head"><h4>Kostenlos</h4></div>
                        <p class="payment-offer-price"><strong>${this.money(0)}</strong> <span>ohne Laufzeit</span></p>
                        <ul class="payment-offer-list">${list(offers.free)}</ul>
                        ${offers.freeHref ? `<a class="payment-offer-action payment-offer-link" href="${esc(offers.freeHref)}">Kostenlos weiter nutzen</a>` : ""}
                    </section>
                </div>
            </div>`;
    }

    monthsSelect(id) {
        const config = this.config;
        const options = [];
        for (let months = config.minMonths; months <= config.maxMonths; months++) {
            options.push(`<option value="${months}" ${months === this.months ? "selected" : ""}>${this.monthsLabel(months)} - ${this.money(months * config.priceCentsPerMonth)}</option>`);
        }
        return `<select id="${id}" data-payment-months ${this.busy ? "disabled" : ""}>${options.join("")}</select>`;
    }

    methodsHtml() {
        const methods = this.config.methods;
        return `
            <fieldset class="payment-methods" ${this.busy ? "disabled" : ""}>
                <legend>Zahlungsart</legend>
                <div class="payment-method-grid">
                ${methods.paypal ? this.methodHtml("paypal", `<img class="payment-logo" src="${PaymentWidget.PAYPAL_LOGO}" alt="PayPal" width="100" height="26" referrerpolicy="no-referrer" onerror="this.remove()">`, "PayPal") : ""}
                ${methods.card ? this.methodHtml("card", PaymentWidget.ICONS.card, `Kreditkarte${methods.cardVia === "paypal" ? " <small>(über PayPal, ohne Konto)</small>" : ""}`) : ""}
                ${methods.bank ? this.methodHtml("bank", PaymentWidget.ICONS.bank, "Überweisung <small>(Freischaltung nach Eingang)</small>") : ""}
                </div>
            </fieldset>`;
    }

    checksHtml() {
        const esc = PaymentWidget.escape;
        const links = this.config.links ?? {};
        const disabled = this.busy ? "disabled" : "";
        return `
            <div class="payment-checks">
                <label class="payment-check">
                    <input type="checkbox" data-payment-terms ${this.acceptTerms ? "checked" : ""} ${disabled}>
                    <span>Ich akzeptiere die <a href="${esc(links.terms)}" target="_blank" rel="noopener">AGB</a>. Die <a href="${esc(links.withdrawal)}" target="_blank" rel="noopener">Widerrufsbelehrung</a> habe ich zur Kenntnis genommen.</span>
                </label>
                <label class="payment-check">
                    <input type="checkbox" data-payment-early ${this.earlyStart ? "checked" : ""} ${disabled}>
                    <span>${this.isCredit()
                        ? "Ich verlange ausdrücklich, dass das Guthaben sofort - vor Ende der Widerrufsfrist - nutzbar ist. Mir ist bekannt, dass bei einem Widerruf nur das noch nicht verbrauchte Guthaben erstattet wird."
                        : "Ich verlange ausdrücklich, dass die Leistung sofort - vor Ende der Widerrufsfrist - beginnt. Mir ist bekannt, dass ich bei einem Widerruf einen anteiligen Betrag für die bis dahin genutzte Zeit zahle (Wertersatz)."}</span>
                </label>
            </div>`;
    }

    /** Was nach dem Klick passiert (je Zahlungsart). */
    nextHint() {
        if (this.method === "bank") return `Die Bankdaten bekommst du gleich hier und per E-Mail. ${this.isCredit() ? "Gutgeschrieben" : "Freigeschaltet"} wird nach Eingang des Geldes.`;
        if (this.method === "paypal" || this.method === "card") return `Du wirst zu ${this.method === "paypal" ? "PayPal" : "der Kartenzahlung"} weitergeleitet und kommst danach hierher zurück. Die Rechnung kommt per E-Mail.`;
        return "Bitte eine Zahlungsart wählen.";
    }

    backHtml() {
        return `<button type="button" class="payment-back" data-payment-view="overview">← Zurück</button>`;
    }

    /** Guthaben aufladen: Betrag, Zahlungsart, Rechnungsadresse (aufklappbar), Zustimmungen, Bestellknopf. */
    creditHtml() {
        const esc = PaymentWidget.escape;
        const packages = this.config.credit.packages;
        const disabled = this.busy ? "disabled" : "";
        return `
            <section class="payment-card payment-credit">
                <fieldset class="payment-credit-amounts" ${disabled}>
                    <legend>Betrag</legend>
                    ${packages.map(cents => `
                        <label class="payment-method ${cents === this.amountCents ? "payment-method--active" : ""}">
                            <input type="radio" name="payment-credit" value="${cents}" data-payment-credit ${cents === this.amountCents ? "checked" : ""}>
                            <span class="payment-method-text"><span class="payment-credit-amount">${this.money(cents)}</span>${this.unitText(cents)}</span>
                        </label>`).join("")}
                </fieldset>
                ${this.methodsHtml()}
                <details class="payment-details" data-payment-details ${this.detailsOpen || this.addressRequired() ? "open" : ""}>
                    <summary>Rechnungsadresse <small>(freiwillig)</small></summary>
                    <div class="payment-details-body">${this.billingHtml(false)}</div>
                </details>
                ${this.checksHtml()}
                <div class="payment-extend-foot">
                    <p class="payment-sum-total"><span>Gesamt ${this.money(this.total())}</span> <small>${esc(this.vatLine())}</small></p>
                    <button type="button" class="primary payment-button--order" data-payment-order ${disabled}>Zahlungspflichtig aufladen</button>
                </div>
                <p class="payment-hint">${esc(this.nextHint())}</p>
                ${this.messageHtml()}
            </section>`;
    }

    /** Erster Kauf: Formular links, Zusammenfassung mit Bestellknopf rechts. */
    buyHtml() {
        const esc = PaymentWidget.escape;
        const label = this.monthsLabel(this.months);
        return `
            <div class="payment-form">
                ${this.backHtml()}
                <div class="payment-buy">
                    <section class="payment-card payment-buy-main">
                        <h3>${esc(this.title)}</h3>
                        <div class="payment-field payment-field--select"><label for="paymentMonths">Laufzeit</label>${this.monthsSelect("paymentMonths")}</div>
                        ${this.methodsHtml()}
                        ${this.billingHtml(true)}
                        ${this.checksHtml()}
                    </section>
                    <aside class="payment-card payment-summary">
                        <h4>Zusammenfassung</h4>
                        <p class="payment-sum-row"><span>${esc(label)} × ${this.money(this.config.priceCentsPerMonth)}</span><span>${this.money(this.total())}</span></p>
                        ${this.vatLine() ? `<p class="payment-sum-row payment-sum-row--muted"><span>${esc(this.vatLine())}</span></p>` : ""}
                        <p class="payment-sum-row payment-sum-total"><span>Gesamt</span><span>${this.money(this.total())}</span></p>
                        <p class="payment-sum-note">${esc(this.config.productName || "Konto")}, bezahlt bis ${esc(this.untilAfter(this.months))}${this.method ? ` · ${esc(this.methodName(this.method))}` : ""}. Endet automatisch, kein Abo.</p>
                        <button type="button" class="primary payment-button--order" data-payment-order ${this.busy ? "disabled" : ""}>Zahlungspflichtig bestellen</button>
                        <p class="payment-hint">${esc(this.nextHint())}</p>
                        ${this.messageHtml()}
                    </aside>
                </div>
            </div>`;
    }

    /** Verlängern: Dauer wählen, Angaben der letzten Bestellung vorbelegt und aufklappbar. */
    extendHtml() {
        const esc = PaymentWidget.escape;
        const b = this.billing ?? {};
        const address = [b.company, b.name, b.street, [b.zip, b.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
        const summary = this.method
            ? `${this.last ? "Angaben wie beim letzten Kauf" : "Zahlungsart und Rechnungsadresse"} <small>- ${esc(this.methodName(this.method))}${address ? ` · ${esc(address)}` : ""}</small>`
            : "Zahlungsart und Rechnungsadresse wählen";
        const open = this.detailsOpen || !this.method || this.addressRequired();
        return `
            <div class="payment-form">
                ${this.backHtml()}
                <section class="payment-card payment-extend">
                    <h3>Laufzeit verlängern</h3>
                    <div class="payment-extend-top">
                        <div class="payment-field payment-field--select"><label for="paymentMonths">Um wie lange?</label>${this.monthsSelect("paymentMonths")}</div>
                        <p class="payment-until">Neu bezahlt bis <strong>${esc(this.untilAfter(this.months))}</strong></p>
                    </div>
                    <details class="payment-details" data-payment-details ${open ? "open" : ""}>
                        <summary>${summary}</summary>
                        <div class="payment-details-body">
                            ${this.methodsHtml()}
                            ${this.billingHtml(false)}
                        </div>
                    </details>
                    ${this.checksHtml()}
                    <div class="payment-extend-foot">
                        <p class="payment-sum-total"><span>Gesamt ${this.money(this.total())}</span> <small>${esc(this.vatLine())}</small></p>
                        <button type="button" class="primary payment-button--order" data-payment-order ${this.busy ? "disabled" : ""}>Zahlungspflichtig verlängern</button>
                    </div>
                    <p class="payment-hint">${esc(this.nextHint())}</p>
                    ${this.messageHtml()}
                </section>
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

    /** Rechnungsadresse (Felder); mit Überschrift im Kaufformular, im Verlängern-Bereich ohne. */
    billingHtml(heading = true) {
        const esc = PaymentWidget.escape;
        const required = this.addressRequired();
        const value = key => esc(this.billing[key] ?? "");
        const field = (key, label, attrs = "") => `
            <label class="payment-field"><span>${label}</span><input data-billing="${key}" value="${value(key)}" ${attrs}></label>`;
        return `
            <fieldset class="payment-billing">
                <legend>Rechnungsadresse ${required ? "<strong>(Pflicht bei über 250 €)</strong>" : "<small>(freiwillig)</small>"}</legend>
                ${heading ? `<p class="payment-hint">Steht auf der Rechnung. Ohne Angabe enthält die Rechnung deinen Namen bzw. deine E-Mail-Adresse.</p>` : ""}
                <div class="payment-billing-grid">
                    ${field("name", "Name", 'maxlength="80" autocomplete="name"')}
                    ${field("company", "Firma (optional)", 'maxlength="80" autocomplete="organization"')}
                    ${field("street", "Straße und Hausnummer", 'maxlength="80" autocomplete="street-address"')}
                    ${field("zip", "PLZ", 'maxlength="10" autocomplete="postal-code" inputmode="numeric"')}
                    ${field("city", "Ort", 'maxlength="60" autocomplete="address-level2"')}
                    ${field("country", "Land (Kürzel)", 'maxlength="2" placeholder="DE" autocomplete="country"')}
                    ${field("vatId", "USt-IdNr. (nur Firmen, optional)", 'maxlength="20"')}
                </div>
            </fieldset>`;
    }

    /** Bestätigung nach der Rückkehr vom Zahlungsanbieter - mit Betrag und Kennung der Zahlung. */
    resultHtml() {
        if (!this.resultMessage) return "";
        const [type] = this.resultMessage;
        let text = this.resultMessage[1];
        const latest = (this.payments ?? [])[0];
        if (this.result === "ok" && latest?.status === "paid") {
            text = `Danke! Deine Zahlung über ${this.money(latest.amountCents)} (${latest.reference}) ist eingegangen, ${this.isCredit() ? "das Guthaben ist gutgeschrieben" : "die Laufzeit ist freigeschaltet"}.${latest.invoiceNumber ? ` Die Rechnung ${latest.invoiceNumber} steht unten und kommt per E-Mail.` : ""}`;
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
        // Erledigte Zahlungen stehen unter "Deine Zahlungen"; oben nur, was noch offen ist
        if (!latest || !["redirected", "pending"].includes(latest.status)) return "";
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
                <span><strong>Zahlungsstatus:</strong> ${latest.test ? "<strong>[TEST]</strong> " : ""}${esc(latest.reference)} · ${esc(this.itemLabel(latest))} · ${this.money(latest.amountCents)} per ${esc(method)} - ${esc(state)}</span>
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
                <p><strong>Bitte überweise:</strong> ${this.isCredit() ? "Das Guthaben wird gutgeschrieben" : "Die Laufzeit wird freigeschaltet"}, sobald das Geld eingegangen ist; du bekommst eine E-Mail.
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
                <span>${payment.test ? "<strong>[TEST]</strong> " : ""}${new Date(payment.createdAt).toLocaleDateString("de-DE")}: ${esc(this.itemLabel(payment))},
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
        const latest = this.payments.find(payment => payment.status !== "created") ?? this.payments[0];
        const count = this.payments.length;
        const last = latest ? `letzte: ${this.money(latest.amountCents)} ${PaymentWidget.STATUS[latest.status] ?? latest.status}${latest.status === "paid" && latest.paidAt ? ` am ${new Date(latest.paidAt).toLocaleDateString("de-DE")}` : ""}` : "";
        return `
            <details class="payment-fold payment-history" data-payment-history ${this.historyOpen ? "open" : ""}>
                <summary><span>Deine Zahlungen</span><small>${count} ${count === 1 ? "Zahlung" : "Zahlungen"}${last ? ` · ${esc(last)}` : ""}</small></summary>
                <ul>${rows}</ul>
            </details>`;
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
        this.container.querySelectorAll("[data-payment-credit]").forEach(input => {
            input.onchange = () => { this.amountCents = Number(input.value); this.bank = null; this.draw(); };
        });
        const select = this.container.querySelector("[data-payment-months]");
        if (select) select.onchange = () => { this.months = Number(select.value); this.bank = null; this.draw(); };

        this.container.querySelectorAll("[data-payment-method]").forEach(input => {
            input.onchange = () => { this.method = input.value; this.message = null; this.draw(); };
        });
        const terms = this.container.querySelector("[data-payment-terms]");
        if (terms) terms.onchange = () => { this.acceptTerms = terms.checked; };
        const early = this.container.querySelector("[data-payment-early]");
        if (early) early.onchange = () => { this.earlyStart = early.checked; };
        const details = this.container.querySelector("[data-payment-details]");
        if (details) details.ontoggle = () => { this.detailsOpen = details.open; };
        const history = this.container.querySelector("[data-payment-history]");
        if (history) history.ontoggle = () => { this.historyOpen = history.open; };
        this.container.querySelectorAll("[data-payment-view]").forEach(button => {
            button.onclick = () => this.show(button.dataset.paymentView);
        });
        this.container.querySelectorAll("[data-billing]").forEach(input => {
            input.oninput = () => { this.billing[input.dataset.billing] = input.value; };
        });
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
                ...(this.isCredit() ? { product: "credit", amountCents: this.amountCents } : { months: this.months }),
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
            this.view = "overview";
            this.onView("overview");
            this.acceptTerms = false;
            this.earlyStart = false;
            this.message = ["ok", "Danke für deine Bestellung! Bitte überweise den Betrag - die Bankdaten und die Bestellbestätigung haben wir dir auch per E-Mail geschickt."];
            await this.loadMine();
        });
    }
}
