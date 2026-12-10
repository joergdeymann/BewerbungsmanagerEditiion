// payment/server/PaymentError.js
/** Fehler mit HTTP-Status und einer Meldung für den Nutzer. */
export class PaymentError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
