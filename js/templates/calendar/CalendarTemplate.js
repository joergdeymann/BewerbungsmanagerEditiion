import { JobConstants } from "../../constants/JobConstants.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { CalendarData } from "../../ui/calendar/CalendarData.js";

const esc = HtmlUtils.escape;

/**
 * Seite "Kalender": Monatskacheln (jede Zeile eine Woche), Tage mit Aktionen in den Statusfarben.
 */
export class CalendarTemplate {

    static WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
    static SPANS = [1, 3, 12];

    /**
     * @param {{months: Array<{year: number, month: number}>, span: number, days: Map, today: string, selected: string|null}} state
     * @returns {string} HTML der Seite.
     */
    render(state) {
        const first = state.months[0];
        const last = state.months.at(-1);
        const range = state.months.length === 1
            ? this.monthName(first.year, first.month, true)
            : `${this.monthName(first.year, first.month, first.year !== last.year)} – ${this.monthName(last.year, last.month, true)}`;
        const count = state.months.reduce((sum, { year, month }) => sum + [...state.days.entries()]
            .filter(([key]) => key.startsWith(`${year}-${String(month + 1).padStart(2, "0")}-`))
            .reduce((total, [, list]) => total + list.length, 0), 0);

        return `
            <section class="subsection-display content-frame calendar-page">
                <section class="section-header">
                    <div>
                        <span class="section-icon">📅</span>
                        <div>
                            <h2>Kalender</h2>
                            <p>Alle Aktionen deiner Bewerbungen nach Tagen - Tag anklicken für Einzelheiten</p>
                        </div>
                    </div>
                </section>

                <section class="section-body">
                    <div class="calendar-toolbar">
                        <div class="calendar-nav">
                            <button type="button" class="calendar-arrow" data-calendar-move="-1" aria-label="Einen Monat zurück">‹</button>
                            <button type="button" class="calendar-today" data-calendar-today>Heute</button>
                            <button type="button" class="calendar-arrow" data-calendar-move="1" aria-label="Einen Monat vor">›</button>
                            <strong class="calendar-range">${esc(range)}</strong>
                            <span class="calendar-count">${count} Aktion${count === 1 ? "" : "en"}</span>
                        </div>
                        <div class="calendar-spans" role="group" aria-label="Zeitraum">
                            ${CalendarTemplate.SPANS.map(span => `<button type="button" data-calendar-span="${span}" aria-pressed="${span === state.span}" class="${span === state.span ? "calendar-span--active" : ""}">${span} Monat${span === 1 ? "" : "e"}</button>`).join("")}
                        </div>
                    </div>

                    <div class="calendar-grid calendar-grid--${state.span}">
                        ${state.months.map(({ year, month }) => this.month(year, month, state)).join("")}
                    </div>

                    <div class="calendar-legend" aria-label="Farben">
                        ${Object.keys(JobConstants.STATUS).map(status => `<span><i class="calendar-dot ${JobConstants.getClass(status)}"></i>${esc(JobConstants.STATUS_LABEL[status])}</span>`).join("")}
                    </div>

                    <div id="calendarDetail" class="calendar-detail">${this.detail(state)}</div>
                </section>
                <div id="calendarTip" class="calendar-tip" role="tooltip" hidden></div>
            </section>
        `;
    }

    monthName(year, month, withYear) {
        return new Date(year, month, 1).toLocaleDateString("de-DE", withYear ? { month: "long", year: "numeric" } : { month: "long" });
    }

    month(year, month, state) {
        const weeks = CalendarData.weeks(year, month);
        return `
            <article class="calendar-month">
                <h3>${esc(this.monthName(year, month, true))}</h3>
                <table class="calendar-table">
                    <thead><tr><th class="calendar-kw" title="Kalenderwoche">KW</th>${CalendarTemplate.WEEKDAYS.map(day => `<th>${day}</th>`).join("")}</tr></thead>
                    <tbody>
                        ${weeks.map(week => `
                            <tr>
                                <td class="calendar-kw">${CalendarData.isoWeek(week.find(Boolean))}</td>
                                ${week.map(date => date ? this.day(date, state) : `<td></td>`).join("")}
                            </tr>`).join("")}
                    </tbody>
                </table>
            </article>`;
    }

    day(date, state) {
        const key = CalendarData.keyOf(date);
        const events = state.days.get(key) ?? [];
        const latest = events.at(-1);
        const classes = [
            "calendar-day",
            latest ? `calendar-day--busy ${JobConstants.getClass(latest.status)}` : "",
            key === state.today ? "calendar-day--today" : "",
            key === state.selected ? "calendar-day--selected" : "",
            date.getDay() === 0 || date.getDay() === 6 ? "calendar-day--weekend" : ""
        ].filter(Boolean).join(" ");
        const label = `${date.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}${events.length ? `, ${events.length} Aktion${events.length === 1 ? "" : "en"}` : ""}`;
        return `
            <td>
                <button type="button" class="${classes}" data-calendar-day="${key}" aria-label="${esc(label)}">
                    ${date.getDate()}${events.length > 1 ? `<span class="calendar-badge">${events.length}</span>` : ""}
                </button>
            </td>`;
    }

    /** Kurzinfo beim Darüberfahren: Firma und Aktion (höchstens 4 Zeilen). */
    tip(events) {
        const lines = events.slice(0, 4).map(event => `
            <div class="calendar-tip-line"><i class="calendar-dot ${JobConstants.getClass(event.status)}"></i><strong>${esc(event.company)}</strong> · ${esc(event.label.replace(/^Status: /, ""))}</div>`);
        if (events.length > 4) lines.push(`<div class="calendar-tip-more">+ ${events.length - 4} weitere</div>`);
        return lines.join("");
    }

    /** Einzelheiten zum gewählten Tag mit Link zur Bewerbung. */
    detail(state) {
        if (!state.selected) return `<p class="calendar-hint">Tag anklicken, um die Aktionen dieses Tages zu sehen.</p>`;
        const [year, month, day] = state.selected.split("-").map(Number);
        const title = new Date(year, month - 1, day).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        const events = state.days.get(state.selected) ?? [];
        return `
            <h3>${esc(title)}</h3>
            ${events.length ? `<ul class="calendar-events">${events.map(event => `
                <li class="calendar-event">
                    <span class="calendar-pill ${JobConstants.getClass(event.status)}">${esc(JobConstants.STATUS_LABEL[event.status] ?? event.status)}</span>
                    <div class="calendar-event-main">
                        <strong>${esc(event.company)}</strong>${event.job ? ` <span class="calendar-job">${esc(event.job)}</span>` : ""}
                        <div class="calendar-event-what">${esc(event.label)}${event.detail ? ` - ${esc(event.detail)}` : ""}</div>
                    </div>
                    <a class="calendar-link" href="#/detail/${encodeURIComponent(event.appId)}">Zur Bewerbung →</a>
                </li>`).join("")}</ul>` : `<p class="calendar-hint">An diesem Tag gibt es keine Aktionen.</p>`}`;
    }
}
