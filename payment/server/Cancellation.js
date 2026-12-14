// payment/server/Cancellation.js
/**
 * Berechnung einer Kündigung mit Erstattung (rein rechnerisch, ohne Speicher und Anbieter).
 *
 * Regeln (siehe AGB):
 * - Zahlungen, deren Bestellung höchstens 14 Tage zurückliegt, gelten als Widerruf: voller Betrag zurück.
 *   Betrifft das die gerade laufende Zahlung, endet die Nutzung sofort.
 * - Sonst: Der angefangene Monat bleibt nutzbar und wird nicht erstattet. Jeder volle Restmonat wird mit dem
 *   halben Monatspreis erstattet (Monatspreis = gezahlter Betrag / Monate der Zahlung).
 * - Noch nicht begonnene Verlängerungen: alle Monate (Widerruf: voller Betrag, sonst halber Monatspreis).
 * - Mehrere Zahlungen: jede wird für sich gerechnet; die Nutzung endet am Ende des angefangenen Monats der
 *   laufenden Zahlung (bzw. sofort beim Widerruf der laufenden Zahlung).
 */
export class Cancellation {
    static WITHDRAWAL_DAYS = 14;
    static DAY = 24 * 60 * 60 * 1000;

    /** Datum + Monate (31.01. + 1 Monat -> 28./29.02., wie bei der Freischaltung). */
    static addMonths(value, months) {
        const start = new Date(value);
        const result = new Date(start);
        result.setMonth(result.getMonth() + months);
        if (result.getDate() !== start.getDate()) result.setDate(0);
        return result;
    }

    /** Zeitraum einer bezahlten Zahlung; ältere Zahlungen ohne gespeicherten Zeitraum: ab Bezahlung. */
    static period(payment) {
        const start = Date.parse(payment.period?.start ?? payment.paidAt ?? payment.createdAt);
        const end = payment.period?.end ? Date.parse(payment.period.end) : Cancellation.addMonths(start, payment.months).getTime();
        return { start, end };
    }

    /** Liegt die Bestellung höchstens 14 Tage zurück (Widerrufsfrist)? */
    static isWithdrawal(payment, now) {
        const ordered = Date.parse(payment.consent?.at ?? payment.createdAt);
        return Number.isFinite(ordered) && now - ordered <= Cancellation.WITHDRAWAL_DAYS * Cancellation.DAY;
    }

    /**
     * @param {object[]} payments Zahlungen eines Kunden.
     * @param {number} now Zeitpunkt (ms).
     * @returns {{possible: boolean, accessUntil: string|null, withdrawal: boolean, totalCents: number,
     *           items: {payment: object, type: "withdrawal"|"cancel", months: number, amountCents: number}[]}}
     */
    static quote(payments, now) {
        const running = payments
            // Guthaben (product "credit") hat keine Laufzeit - es wird nicht über die Kündigung erstattet
            .filter(payment => payment.status === "paid" && !payment.refund && payment.product !== "credit")
            .map(payment => ({ payment, ...Cancellation.period(payment) }))
            .filter(item => item.end > now)
            .sort((a, b) => a.start - b.start);
        if (!running.length) return { possible: false, accessUntil: null, withdrawal: false, totalCents: 0, items: [] };

        // Ende der Nutzung
        const current = running.find(item => item.start <= now && now < item.end) ?? null;
        let accessUntil = now;
        if (current && !Cancellation.isWithdrawal(current.payment, now)) {
            let boundary = current.start;
            let index = 0;
            while (index < current.payment.months && Cancellation.addMonths(current.start, index + 1).getTime() <= now) index++;
            boundary = Math.min(Cancellation.addMonths(current.start, index + 1).getTime(), current.end);
            accessUntil = boundary;
            current.usedMonths = index + 1;
        }

        const items = running.map(item => {
            const { payment } = item;
            const perMonth = payment.amountCents / payment.months;
            if (Cancellation.isWithdrawal(payment, now)) {
                return { payment, type: "withdrawal", months: payment.months, amountCents: payment.amountCents };
            }
            const months = item === current ? Math.max(0, payment.months - (item.usedMonths ?? payment.months)) : payment.months;
            return { payment, type: "cancel", months, amountCents: months * Math.round(perMonth / 2) };
        });
        return {
            possible: true,
            accessUntil: new Date(accessUntil).toISOString(),
            withdrawal: items.some(item => item.type === "withdrawal"),
            totalCents: items.reduce((sum, item) => sum + item.amountCents, 0),
            items
        };
    }
}
