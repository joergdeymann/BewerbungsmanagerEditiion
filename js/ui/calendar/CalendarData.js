import { JobConstants } from "../../constants/JobConstants.js";
import { FormatUtils } from "../../utils/FormatUtils.js";

/**
 * Kalender: sammelt aus allen Bewerbungen die Aktionen je Tag (Statuswechsel, Kontakte, Bewerbungsdatum).
 * Reine Datenlogik ohne DOM, damit sie testbar ist.
 */
export class CalendarData {

    static CHANNEL_LABEL = {
        portal: "Bewerbung über Portal",
        email: "E-Mail",
        phone: "Telefonat",
        personal: "Persönlicher Kontakt"
    };

    /**
     * Datum (ISO mit Zeit, "JJJJ-MM-TT" oder deutsch) -> Tagesschlüssel "JJJJ-MM-TT" in Ortszeit.
     * @param {string} value Datum.
     * @returns {string} Schlüssel oder "".
     */
    static dayKey(value) {
        if (!value) return "";
        const text = String(value).trim();
        const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(FormatUtils.parseGermanDate(text));
        if (plain) return `${plain[1]}-${plain[2]}-${plain[3]}`;
        const date = new Date(text);
        if (Number.isNaN(date.getTime())) return "";
        return CalendarData.keyOf(date);
    }

    /** Date -> "JJJJ-MM-TT" (Ortszeit). */
    static keyOf(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    }

    /** Zeitstempel zum Sortieren innerhalb eines Tages (ohne Uhrzeit: Tagesbeginn). */
    static time(value) {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : 0;
    }

    /**
     * @param {Array<object>} records Bewerbungen (AppModel.data oder Modelle mit gleichen Feldern).
     * @returns {Map<string, Array<object>>} Tag -> Aktionen (sortiert nach Zeit).
     */
    static collect(records) {
        const days = new Map();
        const add = (key, event) => {
            if (!key) return;
            if (!days.has(key)) days.set(key, []);
            days.get(key).push(event);
        };

        for (const record of records) {
            const application = record.application ?? {};
            const base = {
                appId: record.id,
                company: record.company?.name || "Unbenannte Firma",
                job: record.job?.title || ""
            };
            const statuses = (application.statusHistory ?? [])
                .filter(entry => entry?.status && CalendarData.dayKey(entry.date))
                .map(entry => ({ ...entry, key: CalendarData.dayKey(entry.date) }))
                .sort((a, b) => a.key.localeCompare(b.key) || CalendarData.time(a.date) - CalendarData.time(b.date));
            const current = application.status || JobConstants.STATUS.ENTWURF;
            // Status, der an einem Tag galt (für Kontakte ohne eigenen Status)
            const statusAt = key => [...statuses].reverse().find(entry => entry.key <= key)?.status ?? current;

            for (const entry of statuses) {
                add(entry.key, {
                    ...base, kind: "status", status: entry.status, time: CalendarData.time(entry.date),
                    label: `Status: ${JobConstants.STATUS_LABEL[entry.status] ?? entry.status}`,
                    detail: entry.reason || ""
                });
            }

            const appliedKey = CalendarData.dayKey(application.appliedAt);
            const appliedListed = statuses.some(entry => entry.key === appliedKey && entry.status === JobConstants.STATUS.BEWORBEN);
            if (appliedKey && !appliedListed) {
                add(appliedKey, {
                    ...base, kind: "applied", status: JobConstants.STATUS.BEWORBEN, time: CalendarData.time(application.appliedAt),
                    label: "Beworben", detail: ""
                });
            }

            for (const item of application.history ?? []) {
                const entry = item?.entry ?? {};
                const key = CalendarData.dayKey(entry.date);
                if (!key) continue;
                add(key, {
                    ...base, kind: "contact", status: statusAt(key), time: CalendarData.time(entry.date),
                    label: CalendarData.CHANNEL_LABEL[item.channel] ?? "Kontakt",
                    detail: entry.subject || entry.portalName || entry.address || ""
                });
            }
        }

        for (const list of days.values()) list.sort((a, b) => a.time - b.time);
        return days;
    }

    /**
     * Wochen eines Monats (Montag zuerst), je Woche 7 Zellen; Tage außerhalb des Monats sind null.
     * @param {number} year Jahr.
     * @param {number} month Monat 0-11.
     * @returns {Array<Array<Date|null>>} Wochen.
     */
    static weeks(year, month) {
        const first = new Date(year, month, 1);
        const offset = (first.getDay() + 6) % 7;
        const count = new Date(year, month + 1, 0).getDate();
        const cells = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, index) => new Date(year, month, index + 1))];
        while (cells.length % 7) cells.push(null);
        const weeks = [];
        for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
        return weeks;
    }

    /** Kalenderwoche nach ISO 8601. */
    static isoWeek(date) {
        const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        const weekday = day.getUTCDay() || 7;
        day.setUTCDate(day.getUTCDate() + 4 - weekday);
        const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
        return Math.ceil(((day - yearStart) / 86400000 + 1) / 7);
    }
}
