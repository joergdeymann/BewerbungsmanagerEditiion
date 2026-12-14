// payment/server/PaymentError.js
/** Fehler mit HTTP-Status und einer Meldung für den Nutzer. */
export class PaymentError extends Error {
    /**
     * @param {number} status HTTP-Status für die Antwort.
     * @param {string} message Meldung.
     * @param {{transient?: boolean}} [options] transient: vorübergehende Störung beim Anbieter (5xx, 429,
     *   Zeitüberschreitung, nicht erreichbar) - lohnt einen neuen Versuch.
     */
    constructor(status, message, options = {}) {
        super(message);
        this.status = status;
        this.transient = Boolean(options.transient);
    }
}
