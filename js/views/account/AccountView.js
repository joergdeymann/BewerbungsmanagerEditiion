import { AccountTemplate } from "../../templates/account/AccountTemplate.js";
import { AccountEvent } from "../../events/account/AccountEvent.js";
import { PasskeyClient } from "../../api/PasskeyClient.js";
import { CancelWidget } from "../../../payment/client/CancelWidget.js";
import { PaymentWidget } from "../../../payment/client/PaymentWidget.js";
import { AiApi } from "../../api/AiApi.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { QrCode } from "../../utils/QrCode.js";

const esc = HtmlUtils.escape;

/**
 * Seite "Konto" (#/konto, Link aus der E-Mail: #/konto/link/<token>).
 * Zustände: loading, loggedOut, setup, secondFactor, codes, loggedIn.
 */
export class AccountView {

    /**
     * @param {import("../../controllers/account/AccountController.js").AccountController} controller
     * @param {string|null} [token] Token aus dem Link der E-Mail.
     */
    constructor(controller, token = null) {
        this.controller = controller;
        this.token = token;
        this.template = new AccountTemplate();
        this.event = new AccountEvent(controller);
        this.state = { name: "loading" };
        this.me = null;
        this.root = null;
        // Gewählter Bereich der Kontoseite; nach der Rückkehr vom Zahlungsanbieter "Zahlung"
        const params = new URLSearchParams(location.search);
        this.area = params.has("zahlung") ? (params.get("produkt") === "guthaben" ? "guthaben" : "zahlung") : (AccountView.loadArea() ?? "zahlung");
    }

    static loadArea() {
        try {
            return sessionStorage.getItem("bm-account-area");
        } catch {
            return null;
        }
    }

    /** Bereich wechseln, ohne neu zu zeichnen (Zahlungs- und Kündigungsblock bleiben erhalten). */
    showArea(id) {
        this.area = id;
        this.state.area = id;
        try {
            sessionStorage.setItem("bm-account-area", id);
        } catch {
            // ohne Speicher gilt der Bereich nur bis zum Neuladen
        }
        this.root.querySelectorAll("[data-account-area]").forEach(panel => { panel.hidden = panel.dataset.accountArea !== id; });
        this.root.querySelectorAll("[data-account-tab]").forEach(tab => {
            const active = tab.dataset.accountTab === id;
            tab.classList.toggle("account-tab--active", active);
            tab.setAttribute("aria-selected", String(active));
        });
    }

    async render(root) {
        this.root = root;
        this.draw();

        if (this.token) {
            // Token nicht in der Adresszeile lassen (Neuladen würde ihn erneut schicken)
            history.replaceState(null, "", `${location.pathname}#/konto`);
            try {
                const link = await this.controller.openLink(this.token);
                this.setState({
                    name: link.stage === "setup" ? "setup" : "secondFactor",
                    pending: link.pending,
                    email: link.email,
                    methods: link.methods,
                    recovered: link.recovered,
                    accessRecovery: link.accessRecovery
                });
            } catch (error) {
                this.setState({ name: "loggedOut", message: error.message, messageType: "error" });
            }
            return;
        }

        try {
            this.me = await this.controller.me();
            if (this.me.loggedIn) await this.showLoggedIn();
            else this.setState({ name: "loggedOut" });
        } catch (error) {
            this.setState({ name: "loggedOut", message: error.message, messageType: "error" });
        }
    }

    setState(state) {
        this.state = { passkeySupported: PasskeyClient.isSupported(), area: this.area, ...state };
        this.draw();
    }

    update(patch) {
        this.state = { ...this.state, ...patch };
        this.draw();
    }

    async showLoggedIn(extra = {}) {
        this.me = await this.controller.me();
        if (!this.me.loggedIn) {
            this.setState({ name: "loggedOut", ...extra });
            return;
        }
        const sync = this.controller.sync;
        this.setState({
            name: "loggedIn",
            me: this.me,
            totp: extra.totp ?? (this.state.name === "loggedIn" ? this.state.totp : null),
            sync: { lastSync: sync.lastSync?.toLocaleString("de-DE") ?? null, error: sync.lastError },
            ...extra
        });
    }

    draw() {
        // Nur zeichnen, solange die Seite "Konto" offen ist (Antworten des Servers können später kommen)
        if (!this.root || !location.hash.startsWith("#/konto")) return;
        this.root.innerHTML = this.template.render({ ...this.state, area: this.area });
        this.event.bind(this.root, this);
        this.root.querySelectorAll("[data-account-tab]").forEach(tab => {
            tab.onclick = () => this.showArea(tab.dataset.accountTab);
        });
        this.mountPayment();
    }

    /** Reiter "KI-Guthaben" nur zeigen, wenn die KI eingerichtet ist (Stand einmal je Seite vom Server). */
    applyCreditVisibility() {
        if (this.aiStatus === undefined) {
            this.aiStatus = null;
            AiApi.status().then(status => {
                this.aiStatus = status;
                if (status?.serviceAvailable && this.root && location.hash.startsWith("#/konto")) this.draw();
                else this.applyCreditVisibility();
            }).catch(() => { this.aiStatus = { serviceAvailable: false }; this.applyCreditVisibility(); });
        }
        const available = Boolean(this.aiStatus?.serviceAvailable);
        this.root?.querySelectorAll('[data-account-tab="guthaben"], [data-account-area="guthaben"]').forEach(element => {
            if (!available) element.hidden = true;
            else if (element.matches("[data-account-tab]")) element.hidden = false;
        });
        if (!available && this.aiStatus && this.area === "guthaben") this.showArea("zahlung");
    }

    /** Stand und letzte Buchungen des KI-Guthabens anzeigen. */
    async loadCredit() {
        const target = () => this.root?.querySelector("#creditInfo");
        let data;
        try {
            data = await AiApi.credit();
        } catch (error) {
            if (target()) target().innerHTML = `<p class="muted">${esc(error.message)}</p>`;
            return;
        }
        const element = target();
        if (!element) return;
        const money = cents => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format((cents ?? 0) / 100);
        const type = { topup: "Aufladung", use: "Anschreiben", return: "Zurückgebucht (KI-Fehler)", admin: "Korrektur durch den Support" };
        const rows = (data.history ?? []).map(entry => `
            <li><span>${new Date(entry.at).toLocaleDateString("de-DE")} · ${esc(type[entry.type] ?? entry.type)}${entry.ref && entry.type !== "use" ? ` (${esc(entry.ref)})` : ""}</span>
                <strong class="${entry.cents < 0 ? "account-credit__minus" : "account-credit__plus"}">${entry.cents > 0 ? "+" : ""}${money(entry.cents)}</strong></li>`).join("");
        element.innerHTML = `
            <dl class="account-stats account-stats--two">
                <div class="account-stat"><dt>Guthaben</dt><dd>${money(data.balanceCents)}</dd></div>
                <div class="account-stat"><dt>Reicht für</dt><dd>${data.letters} Anschreiben (je ${money(data.priceCents)})</dd></div>
            </dl>
            ${data.serviceAvailable ? "" : `<p class="account-card-text account-card-text--error">Die KI des Bewerbungsmanagers ist derzeit nicht eingerichtet - bitte vorerst nicht aufladen.</p>`}
            ${rows ? `<details class="account-credit__history"><summary>Letzte Buchungen</summary><ul>${rows}</ul></details>` : ""}`;
    }

    /** Was die Angebotskarten vor dem ersten Kauf zeigen. */
    static OFFERS = {
        paid: [
            "Bewerbungen und Kontakte auf allen Geräten - automatisch abgeglichen",
            "Lebenslauf, Anschreiben und Dateien verschlüsselt auf dem Server, nur für dich lesbar",
            "Nichts geht verloren, wenn der Browser geleert wird",
            "Kein Abo - die Laufzeit endet automatisch"
        ],
        free: [
            "Alle Funktionen: Bewerbungen, Import, Kontakte, Notizen",
            "Daten nur in diesem Browser auf diesem Gerät",
            "Sicherung selbst als Datei unter \"Daten\"",
            { text: "Kein Abgleich zwischen Geräten", missing: true }
        ],
        freeHref: "#/"
    };

    /** Vertragskarte: letzte bezahlte Zahlung (Betrag und Zahlungsart). */
    showLastPayment() {
        const cell = this.root?.querySelector("[data-account-last]");
        const paid = (this.payments ?? []).find(payment => payment.status === "paid");
        if (!cell || !paid) return;
        const amount = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(paid.amountCents / 100);
        const method = { paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[paid.method] ?? paid.method;
        cell.textContent = `${amount} · ${method}`;
    }

    /** Kaufen/Verlängern stehen allein: Vertragskarte, "Vertrag kündigen" und Rechtliches ausblenden, solange das Formular offen ist. */
    showExtendButton(view) {
        const form = view !== "overview";
        this.root?.querySelectorAll(".account-contract-card, .account-cancel-fold, .account-legal").forEach(element => { element.hidden = form; });
    }

    /**
     * Bezahlblock (Bezahlbaustein payment/) für angemeldete Nutzer; bleibt beim Neuzeichnen erhalten.
     */
    mountPayment() {
        const element = this.root.querySelector("#paymentBlock");
        if (!element) return;
        this.paymentWidget ??= new PaymentWidget(element, {
            qrSvg: text => QrCode.encode(text, "M").toSvg(),
            onPaid: () => setTimeout(() => this.showLoggedIn({ message: "Zahlung erhalten, Laufzeit freigeschaltet.", messageType: "ok" }), 0),
            account: () => ({ paidUntil: this.me?.paidUntil ?? null }),
            offers: AccountView.OFFERS,
            onView: view => this.showExtendButton(view),
            onPayments: payments => { this.payments = payments; this.showLastPayment(); }
        });
        this.paymentWidget.container = element;
        if (this.paymentWidget.config) this.paymentWidget.draw();
        else this.paymentWidget.render();

        // Vertragskarte: einziger Knopf nach dem ersten Kauf
        const extend = this.root.querySelector("[data-account-extend]");
        if (extend) extend.onclick = () => this.paymentWidget.show("extend");
        this.showExtendButton(this.paymentWidget.view);
        this.showLastPayment();

        // KI-Guthaben: Stand und Verlauf, Aufladen über den Bezahlbaustein (product "credit") - nur, wenn die KI
        // des Bewerbungsmanagers eingerichtet ist; sonst Reiter und Bereich ausblenden
        this.applyCreditVisibility();
        const creditElement = this.aiStatus?.serviceAvailable ? this.root.querySelector("#creditBlock") : null;
        if (creditElement) {
            this.creditWidget ??= new PaymentWidget(creditElement, {
                product: "credit",
                qrSvg: text => QrCode.encode(text, "M").toSvg(),
                onPaid: () => setTimeout(() => this.loadCredit(), 0)
            });
            this.creditWidget.container = creditElement;
            if (this.creditWidget.config) this.creditWidget.draw();
            else this.creditWidget.render();
            this.loadCredit();
        }

        // Konto löschen: mit laufendem Vertrag zusammen mit der Kündigung (Erstattung)
        const deleteElement = this.root.querySelector("#deleteBlock");
        if (deleteElement) {
            new CancelWidget(deleteElement, {
                mode: "delete",
                email: this.me?.email,
                onDelete: async (email, result) => {
                    await this.controller.deleteAccount(email);
                    this.paymentWidget = null;
                    this.setState({
                        name: "loggedOut",
                        message: result ? `Vertrag gekündigt und Konto gelöscht.${result.totalCents ? " Die Erstattung kommt wie angezeigt; die Bestätigung per E-Mail." : ""}` : "Konto gelöscht.",
                        messageType: "ok"
                    });
                }
            }).render();
        }

        // Kündigen mit Erstattung (nur sichtbar, wenn eine bezahlte Zeit läuft)
        const cancelElement = this.root.querySelector("#cancelBlock");
        if (cancelElement) {
            new CancelWidget(cancelElement, {
                showTitle: false,
                onDone: () => setTimeout(() => {
                    this.paymentWidget = null;
                    this.showLoggedIn({ message: "Gekündigt - die Bestätigung kommt per E-Mail.", messageType: "ok" });
                }, 1500)
            }).render();
        }
    }
}
