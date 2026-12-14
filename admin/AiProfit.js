// admin/AiProfit.js
/**
 * Rechner im Adminbereich (Schritt "KI für Anschreiben", Feld "Preis je Anschreiben"): was je Aufladung (5, 10, 20 €)
 * nach Umsatzsteuer, Gebühr des Zahlungsanbieters und den Kosten bei Mistral übrig bleibt, wenn der Kunde das
 * Guthaben ganz verbraucht. Schätzung - Mistral rechnet nach Tokens (je Anschreiben grob 0,1 bis 0,3 Cent).
 */
export class AiProfit {
    static PACKAGES = [500, 1000, 2000];
    // Gebühren (Standard für Deutschland): PayPal 2,99 % + 0,39 €, Stripe (Karte EWR) 1,5 % + 0,25 €, Überweisung 0
    static FEES = {
        paypal: { percent: 2.99, fixedCents: 39, label: "PayPal" },
        card: { percent: 1.5, fixedCents: 25, label: "Karte (Stripe)" },
        bank: { percent: 0, fixedCents: 0, label: "Überweisung" }
    };
    // Kosten bei Mistral je Anschreiben in Cent (netto, Reverse-Charge): üblich / sehr lange Unterlagen
    static MISTRAL_CENTS = { low: 0.1, high: 0.3 };

    static fee(grossCents, method) {
        const fee = AiProfit.FEES[method];
        return fee.percent || fee.fixedCents ? Math.round(grossCents * fee.percent / 100) + fee.fixedCents : 0;
    }

    /**
     * @param {number} priceCents Preis je Anschreiben (brutto, Cent).
     * @param {number} vatRate Umsatzsteuersatz in Prozent (0 bei Kleinunternehmern).
     * @returns {{grossCents: number, vatCents: number, netCents: number, letters: number,
     *            mistralLowCents: number, mistralHighCents: number,
     *            methods: {method: string, label: string, feeCents: number, lowCents: number, highCents: number, unusedCents: number}[]}[]|null}
     *          Je Paket; "lowCents" = was bleibt bei teuren Anfragen, "highCents" bei üblichen, "unusedCents" wenn nichts verbraucht wird.
     */
    static calc(priceCents, vatRate = 19) {
        const price = Number(String(priceCents ?? "").replace(",", "."));
        if (!Number.isFinite(price) || price < 1) return null;
        const rate = Number.isFinite(Number(vatRate)) ? Number(vatRate) : 19;
        return AiProfit.PACKAGES.map(grossCents => {
            const vatCents = Math.round(grossCents * rate / (100 + rate));
            const netCents = grossCents - vatCents;
            const letters = Math.floor(grossCents / Math.round(price));
            const mistralLowCents = letters * AiProfit.MISTRAL_CENTS.low;
            const mistralHighCents = letters * AiProfit.MISTRAL_CENTS.high;
            return {
                grossCents, vatCents, netCents, letters, mistralLowCents, mistralHighCents,
                methods: Object.entries(AiProfit.FEES).map(([method, info]) => {
                    const feeCents = AiProfit.fee(grossCents, method);
                    return {
                        method,
                        label: info.label,
                        feeCents,
                        lowCents: netCents - feeCents - mistralHighCents,
                        highCents: netCents - feeCents - mistralLowCents,
                        unusedCents: netCents - feeCents
                    };
                })
            };
        });
    }

    static money(cents) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Math.round(cents) / 100);
    }

    /**
     * Tabelle als HTML.
     * @param {number|string} priceCents Preis je Anschreiben.
     * @param {number} vatRate Umsatzsteuersatz.
     * @returns {string} HTML.
     */
    static html(priceCents, vatRate = 19) {
        const rows = AiProfit.calc(priceCents === "" || priceCents === undefined ? 5 : priceCents, vatRate);
        if (!rows) return `<p class="ai-profit__hint">Bitte einen Preis ab 1 Cent eintragen.</p>`;
        const money = AiProfit.money;
        const range = (a, b) => Math.round(a) === Math.round(b) ? money(a) : `${money(a)} - ${money(b)}`;
        const body = rows.map(row => `
            <tr>
                <th scope="row">${money(row.grossCents)}</th>
                <td>${row.letters}</td>
                <td>${money(row.vatCents)}</td>
                <td>${range(row.mistralLowCents, row.mistralHighCents)}</td>
                ${row.methods.map(item => `<td title="Gebühr ${money(item.feeCents)}"><strong>${range(item.lowCents, item.highCents)}</strong><br><small>Gebühr ${money(item.feeCents)}</small></td>`).join("")}
            </tr>`).join("");
        return `
            <div class="ai-profit" aria-live="polite">
                <strong class="ai-profit__title">Was dir je Aufladung bleibt (wenn der Kunde alles verbraucht)</strong>
                <table class="ai-profit__table">
                    <thead><tr>
                        <th>Aufladung</th><th>Anschreiben</th><th>Umsatzsteuer${vatRate > 0 ? ` (${vatRate} %)` : ""}</th><th>Mistral (ca.)</th>
                        ${rows[0].methods.map(item => `<th>Bleibt bei ${item.label}</th>`).join("")}
                    </tr></thead>
                    <tbody>${body}</tbody>
                </table>
                <p class="ai-profit__hint">Schätzung: Mistral kostet je Anschreiben grob ${String(AiProfit.MISTRAL_CENTS.low).replace(".", ",")} bis ${String(AiProfit.MISTRAL_CENTS.high).replace(".", ",")} Cent (lange Unterlagen teurer, Abrechnung in Dollar).
                    Wird das Guthaben nicht ganz verbraucht, bleibt entsprechend mehr; Restguthaben erstattest du auf Anfrage.
                    Gebühren: PayPal 2,99 % + 0,39 €, Karte 1,5 % + 0,25 €. Vor Einkommensteuer.</p>
            </div>`;
    }
}
