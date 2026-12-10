import { WithdrawalForm } from "../../../payment/client/WithdrawalForm.js";
import { LegalTemplate } from "../../templates/legal/LegalTemplate.js";
import { AccountApi } from "../../api/AccountApi.js";

/**
 * Seite #/widerrufen: Widerrufsfunktion nach § 356a BGB ("Vertrag widerrufen"), auch ohne Anmeldung.
 * Angemeldete Kunden bekommen Name/E-Mail vorbelegt und ihre bezahlten Verträge zur Auswahl.
 */
export class WithdrawView {
    constructor() {
        this.template = new LegalTemplate();
    }

    async render(root) {
        root.innerHTML = this.template.render(`
            <h2>Vertrag widerrufen</h2>
            <p>Hier kannst du einen Vertrag über eine bezahlte Laufzeit widerrufen - auch ohne Anmeldung. Einen Grund musst du nicht angeben.
               Einzelheiten stehen in der <a href="#/widerruf">Widerrufsbelehrung</a>.</p>
            <div id="withdrawalForm"></div>
        `);

        const options = { apiBase: "/api/payment" };
        try {
            const me = await AccountApi.me();
            if (me?.loggedIn && me.email) {
                options.prefill = { email: me.email };
                const mine = await AccountApi.request("/api/payment/mine");
                const contracts = (mine.payments ?? [])
                    .filter(payment => payment.status === "paid" || payment.status === "pending")
                    .map(payment => ({
                        value: payment.reference,
                        label: `${payment.reference} - ${payment.months === 1 ? "1 Monat" : `${payment.months} Monate`}, bestellt am ${new Date(payment.createdAt).toLocaleDateString("de-DE")}`
                    }));
                if (contracts.length) options.contracts = contracts;
            }
        } catch {
            // ohne Anmeldung: freie Eingabe
        }
        const container = root.querySelector("#withdrawalForm");
        if (container) new WithdrawalForm(container, options).render();
    }
}
