// server/ai/AiCredit.js
/**
 * KI-Guthaben eines Kontos (account.aiCredit): { balanceCents, history: [{ at, type, cents, balanceCents, ref }] }.
 * type: "topup" (Aufladung, ref = Zahlungskennung), "use" (Anschreiben), "return" (KI-Fehler, Betrag zurück),
 * "admin" (Korrektur durch den Admin, z.B. Erstattung). Verlauf: die letzten 200 Einträge.
 * Alle Funktionen ändern das übergebene Konto (innerhalb von AccountStore.update aufrufen).
 */
export class AiCredit {
    static HISTORY_MAX = 200;

    static balance(account) {
        return Math.max(0, Math.round(Number(account?.aiCredit?.balanceCents) || 0));
    }

    /**
     * @param {object} account Konto (wird geändert).
     * @param {number} cents Betrag (positiv = gutschreiben, negativ = abbuchen).
     * @param {string} type topup | use | return | admin.
     * @param {string} [ref] Bezug (Zahlungskennung, Bewerbung ...).
     * @param {number} [now] Zeitpunkt.
     * @returns {number} Neuer Stand in Cent.
     */
    static book(account, cents, type, ref = "", now = Date.now()) {
        const credit = account.aiCredit && typeof account.aiCredit === "object" ? account.aiCredit : { balanceCents: 0, history: [] };
        credit.balanceCents = Math.max(0, AiCredit.balance(account) + Math.round(cents));
        credit.history = Array.isArray(credit.history) ? credit.history : [];
        credit.history.unshift({ at: new Date(now).toISOString(), type, cents: Math.round(cents), balanceCents: credit.balanceCents, ref: String(ref ?? "").slice(0, 80) });
        credit.history = credit.history.slice(0, AiCredit.HISTORY_MAX);
        account.aiCredit = credit;
        return credit.balanceCents;
    }

    /** Verlauf für die Anzeige (neueste zuerst). */
    static history(account, limit = 20) {
        return (Array.isArray(account?.aiCredit?.history) ? account.aiCredit.history : []).slice(0, limit);
    }
}
