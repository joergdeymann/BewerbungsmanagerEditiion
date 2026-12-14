import { CalendarTemplate } from "../../templates/calendar/CalendarTemplate.js";
import { CalendarData } from "../../ui/calendar/CalendarData.js";

/**
 * Seite "Kalender" (#/kalender): 1, 3 oder 12 Monate, monatsweise vor und zurück.
 * Beim Darüberfahren kurze Info (Firma, Status), Klick zeigt Einzelheiten mit Link zur Bewerbung.
 */
export class CalendarView {

    static STORAGE_KEY = "bm-calendar-span";

    constructor(appCache) {
        this.appCache = appCache;
        this.template = new CalendarTemplate();
        this.span = CalendarView.loadSpan();
        this.selected = null;
        this.resetAnchor();
    }

    static loadSpan() {
        try {
            const span = Number(localStorage.getItem(CalendarView.STORAGE_KEY));
            return CalendarTemplate.SPANS.includes(span) ? span : 3;
        } catch {
            return 3;
        }
    }

    /** Erster sichtbarer Monat so, dass der aktuelle Monat zu sehen ist (bei 3: Mitte, bei 12: mit 3 Monaten Vorschau). */
    resetAnchor() {
        const now = new Date();
        const back = { 1: 0, 3: 1, 12: 8 }[this.span] ?? 0;
        this.anchor = new Date(now.getFullYear(), now.getMonth() - back, 1);
    }

    render(root) {
        this.root = root;
        this.days = CalendarData.collect(this.appCache.getAll().map(app => app.data ?? app));
        this.draw();
    }

    months() {
        return Array.from({ length: this.span }, (_, index) => {
            const date = new Date(this.anchor.getFullYear(), this.anchor.getMonth() + index, 1);
            return { year: date.getFullYear(), month: date.getMonth() };
        });
    }

    draw() {
        this.root.innerHTML = this.template.render({
            months: this.months(),
            span: this.span,
            days: this.days,
            today: CalendarData.keyOf(new Date()),
            selected: this.selected
        });
        this.bind();
    }

    bind() {
        const root = this.root;
        root.querySelectorAll("[data-calendar-move]").forEach(button => {
            button.onclick = () => {
                this.anchor = new Date(this.anchor.getFullYear(), this.anchor.getMonth() + Number(button.dataset.calendarMove), 1);
                this.draw();
            };
        });
        root.querySelector("[data-calendar-today]").onclick = () => {
            this.resetAnchor();
            this.selected = CalendarData.keyOf(new Date());
            this.draw();
        };
        root.querySelectorAll("[data-calendar-span]").forEach(button => {
            button.onclick = () => {
                this.span = Number(button.dataset.calendarSpan);
                try { localStorage.setItem(CalendarView.STORAGE_KEY, String(this.span)); } catch { /* ohne Speicher */ }
                this.resetAnchor();
                this.draw();
            };
        });

        const tip = root.querySelector("#calendarTip");
        const showTip = button => {
            const events = this.days.get(button.dataset.calendarDay) ?? [];
            if (!events.length) return hideTip();
            tip.innerHTML = this.template.tip(events);
            tip.hidden = false;
            const rect = button.getBoundingClientRect();
            const width = tip.offsetWidth;
            const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
            const above = rect.top - tip.offsetHeight - 8;
            tip.style.left = `${left}px`;
            tip.style.top = `${above > 8 ? above : rect.bottom + 8}px`;
        };
        const hideTip = () => { tip.hidden = true; };
        root.querySelectorAll("[data-calendar-day]").forEach(button => {
            button.onmouseenter = () => showTip(button);
            button.onfocus = () => showTip(button);
            button.onmouseleave = hideTip;
            button.onblur = hideTip;
            button.onclick = () => {
                this.selected = button.dataset.calendarDay;
                root.querySelectorAll(".calendar-day--selected").forEach(element => element.classList.remove("calendar-day--selected"));
                button.classList.add("calendar-day--selected");
                const detail = root.querySelector("#calendarDetail");
                detail.innerHTML = this.template.detail({ selected: this.selected, days: this.days });
                hideTip();
                if (detail.getBoundingClientRect().top > window.innerHeight - 80) detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
            };
        });
    }
}
