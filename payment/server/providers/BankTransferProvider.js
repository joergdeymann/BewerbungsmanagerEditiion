// payment/server/providers/BankTransferProvider.js
/**
 * Überweisung: Der Nutzer bekommt Bankverbindung, Betrag und Verwendungszweck (mit Benutzer, Programmname und
 * Kennung). Bestätigt wird der Eingang durch den Admin (Admin-Seite: "Eingang bestätigen"); dann wird
 * freigeschaltet und der Nutzer per Mail benachrichtigt. Optional: EPC-QR-Code ("GiroCode") für Banking-Apps.
 */
export class BankTransferProvider {
    /**
     * @param {{holder: string, iban: string, bic?: string, bankName?: string}} config
     */
    constructor(config) {
        this.holder = config.holder;
        this.iban = String(config.iban).replace(/\s/g, "").toUpperCase();
        this.bic = String(config.bic ?? "").replace(/\s/g, "").toUpperCase();
        this.bankName = config.bankName ?? "";
    }

    /**
     * @param {object} payment Zahlung.
     * @returns {{holder: string, iban: string, bic: string, bankName: string, amount: string, currency: string, purpose: string, epcQr: string}}
     */
    instructions(payment) {
        const amount = (payment.amountCents / 100).toFixed(2);
        return {
            holder: this.holder,
            iban: this.iban.replace(/(.{4})/g, "$1 ").trim(),
            bic: this.bic,
            bankName: this.bankName,
            amount,
            currency: payment.currency,
            purpose: payment.purpose,
            // EPC069-12 (GiroCode): Banking-Apps füllen damit die Überweisung aus
            epcQr: ["BCD", "002", "1", "SCT", this.bic, this.holder.slice(0, 70), this.iban, `${payment.currency}${amount}`, "", "", payment.purpose.slice(0, 140), ""].join("\n")
        };
    }
}
