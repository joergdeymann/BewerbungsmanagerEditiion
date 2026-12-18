import { AppVersion } from "../constants/AppVersion.js";

/**
 * Hinweis des Betreibers für alle, die die App offen haben (z.B. geplanter Neustart des Servers), aus /api/notice:
 * - einmal als Meldung zum Wegklicken ("Verstanden", gemerkt je Hinweis in localStorage)
 * - danach bis zum Neustart als eine Zeile im Kopf der App: "Neustart in 12 Minuten" (Minuten, Stunden oder Tage,
 *   je nachdem, was passt). Ist der Server neu gestartet (kein Hinweis mehr), verschwindet die Zeile.
 * Abfrage beim Start, alle 5 Minuten, beim Zurückkehren in den Tab und ab dem Zeitpunkt alle 15 Sekunden.
 * {datum} und {zeit} im Text werden in der Ortszeit des Benutzers eingesetzt.
 */
export class ServiceNotice {
    static INTERVAL_MS = 5 * 60 * 1000;
    static FAST_INTERVAL_MS = 15 * 1000;
    static TICK_MS = 20 * 1000;
    static STORAGE = "bm-notice-dismissed";
    static RELOAD_COUNTDOWN_S = 5;
    static SAFE_CHECK_MS = 3000;
    /** Ansichten ohne Eingaben: dort darf automatisch neu geladen werden (Bearbeiten, Konto, KI, Daten nicht). */
    static SAFE_ROUTES = [/^#?\/?$/, /^#\/detail\//, /^#\/kalender\/?$/, /^#\/papierkorb\/?$/, /^#\/(impressum|datenschutz|agb|widerruf)\/?$/];

    static start() {
        const notice = new ServiceNotice();
        notice.check();
        notice.schedule();
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") notice.check();
        });
        return notice;
    }

    constructor() {
        this.pendingVersion = "";
        this.postponed = "";
        this.countdown = null;
        this.notice = null;
        this.banner = null;
        this.line = null;
        this.tick = null;
    }

    /** Nächste Abfrage: normal alle 5 Minuten, ab dem Zeitpunkt des Neustarts öfter (bis der Server wieder da ist). */
    schedule() {
        clearTimeout(this.next);
        const due = this.notice && Date.parse(this.notice.at) <= Date.now();
        this.next = setTimeout(async () => {
            await this.check();
            this.schedule();
        }, due ? ServiceNotice.FAST_INTERVAL_MS : ServiceNotice.INTERVAL_MS);
    }

    dismissed() {
        try {
            return localStorage.getItem(ServiceNotice.STORAGE) ?? "";
        } catch {
            return this.dismissedId ?? "";
        }
    }

    dismiss(id) {
        this.dismissedId = id;
        try {
            localStorage.setItem(ServiceNotice.STORAGE, id);
        } catch {
            // ohne Speicher: nur für diese Sitzung
        }
        this.banner?.remove();
        this.banner = null;
    }

    async check() {
        let notice;
        try {
            const response = await fetch("/api/notice", { cache: "no-store" });
            if (!response.ok) return; // Server startet gerade neu: Zeile bleibt stehen
            const data = await response.json();
            notice = data?.notice ?? null;
            this.showUpdate(data?.app);
        } catch {
            return;
        }
        const wasDue = this.notice && Date.parse(this.notice.at) <= Date.now();
        this.notice = notice;
        if (!notice) {
            this.clear();
            return;
        }
        this.showLine(notice);
        if (notice.id !== this.dismissed()) this.showBanner(notice);
        if (!wasDue && Date.parse(notice.at) <= Date.now()) this.schedule();
    }

    clear() {
        this.banner?.remove();
        this.banner = null;
        this.line?.remove();
        this.line = null;
        clearInterval(this.tick);
        this.tick = null;
    }

    /** Text mit Datum und Uhrzeit in der Ortszeit des Benutzers. */
    static text(notice) {
        const at = new Date(notice.at);
        const datum = at.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
        const zeit = ServiceNotice.time(at);
        return String(notice.message ?? "").replaceAll("{datum}", datum).replaceAll("{zeit}", zeit);
    }

    static time(date) {
        return date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    }

    /**
     * Restzeit in der passenden Einheit: unter 2 Stunden Minuten, unter 2 Tagen Stunden, sonst Tage.
     * @param {number} ms Millisekunden bis zum Neustart.
     * @returns {string} z.B. "in 12 Minuten", "in 5 Stunden", "in 3 Tagen".
     */
    static remaining(ms) {
        const minutes = Math.ceil(ms / 60000);
        if (minutes <= 1) return "in weniger als einer Minute";
        if (minutes < 120) return `in ${minutes} Minuten`;
        const hours = Math.round(minutes / 60);
        if (hours < 48) return `in ${hours} Stunden`;
        return `in ${Math.round(hours / 24)} Tagen`;
    }

    /** Zeile im Kopf der App. */
    static lineText(notice, now = Date.now()) {
        const at = new Date(notice.at);
        const left = at.getTime() - now;
        if (left <= 0) return "Der Server startet gerade neu - gleich ist alles wieder da.";
        const sameDay = at.toDateString() === new Date(now).toDateString();
        const when = sameDay ? `um ${ServiceNotice.time(at)} Uhr` : `am ${at.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" })} um ${ServiceNotice.time(at)} Uhr`;
        return `Neustart ${ServiceNotice.remaining(left)} (${when}) - bitte Eingaben vorher abschließen.`;
    }

    showLine(notice) {
        const header = document.querySelector(".app-header.main-header");
        if (!header) return;
        if (!this.line || !this.line.isConnected) {
            this.line = document.createElement("div");
            this.line.className = "service-countdown";
            this.line.setAttribute("role", "status");
            this.line.append(
                Object.assign(document.createElement("span"), { className: "service-countdown__icon", textContent: "🔧", ariaHidden: "true" }),
                Object.assign(document.createElement("span"), { className: "service-countdown__text" })
            );
            this.line.title = "Hinweis wieder anzeigen";
            this.line.onclick = () => this.notice && this.showBanner(this.notice);
            header.append(this.line);
        }
        const update = () => {
            if (!this.notice || !this.line) return;
            this.line.querySelector(".service-countdown__text").textContent = ServiceNotice.lineText(this.notice);
            this.line.classList.toggle("service-countdown--due", Date.parse(this.notice.at) <= Date.now());
        };
        update();
        clearInterval(this.tick);
        this.tick = setInterval(update, ServiceNotice.TICK_MS);
    }

    /**
     * Sicherer Moment zum automatischen Neuladen: Ansicht ohne Eingaben (SAFE_ROUTES), kein Fenster offen, kein
     * Eingabefeld im Fokus. Der Server liefert die Programmdateien ohne Zwischenspeicher, location.reload() wirkt daher
     * wie STRG+F5.
     */
    static safeMoment(doc = document, hash = location.hash) {
        if (!ServiceNotice.SAFE_ROUTES.some(pattern => pattern.test(hash))) return false;
        if (doc.querySelector("dialog[open], [aria-modal='true'], .modal-overlay, .modal.open, .window-overlay")) return false;
        const active = doc.activeElement;
        if (active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))) return false;
        return true;
    }

    /**
     * Neue Version: im sicheren Moment automatisch neu laden. Sichtbarer Tab: erst 5 Sekunden Einblendung mit
     * "Später" und "Jetzt"; Tab im Hintergrund: sofort. Sonst warten, bis der Moment sicher ist (Prüfung alle
     * 3 Sekunden und beim Wechsel der Ansicht). "Später" gilt für diese Version in diesem Tab - die Zeile im Kopf
     * mit "Jetzt neu laden" bleibt.
     */
    autoReload(version) {
        if (!version || this.postponed === version || this.countdown) return;
        // Schon einmal für diese Version neu geladen und trotzdem alt (z.B. Zwischenspeicher vor dem Server):
        // keine Schleife - dann nur die Zeile im Kopf
        if (ServiceNotice.reloadedFor() === version) return;
        this.pendingVersion = version;
        if (!this.waiting) {
            this.waiting = setInterval(() => this.tryReload(), ServiceNotice.SAFE_CHECK_MS);
            this.onRoute = () => setTimeout(() => this.tryReload(), 300);
            window.addEventListener("hashchange", this.onRoute);
        }
        this.tryReload();
    }

    static RELOADED = "bm-reloaded-for";

    static reloadedFor() {
        try {
            return sessionStorage.getItem(ServiceNotice.RELOADED) ?? "";
        } catch {
            return "";
        }
    }

    static reload(version) {
        try {
            sessionStorage.setItem(ServiceNotice.RELOADED, version);
        } catch {
            // ohne Speicher trotzdem neu laden
        }
        location.reload();
    }

    stopWaiting() {
        clearInterval(this.waiting);
        this.waiting = null;
        if (this.onRoute) window.removeEventListener("hashchange", this.onRoute);
        this.onRoute = null;
    }

    tryReload() {
        if (!this.pendingVersion || this.countdown || this.postponed === this.pendingVersion) return;
        if (!ServiceNotice.safeMoment()) return;
        if (document.visibilityState === "hidden") {
            ServiceNotice.reload(this.pendingVersion);
            return;
        }
        this.showCountdown(this.pendingVersion);
    }

    showCountdown(version) {
        let left = ServiceNotice.RELOAD_COUNTDOWN_S;
        const element = document.createElement("div");
        element.className = "service-notice service-reload";
        element.setAttribute("role", "alert");
        const text = document.createElement("p");
        const render = () => { text.textContent = `Neue Version ${version} - die App wird in ${left} Sekunden neu geladen.`; };
        render();
        const later = Object.assign(document.createElement("button"), { type: "button", className: "secondary", textContent: "Später" });
        const now = Object.assign(document.createElement("button"), { type: "button", className: "primary", textContent: "Jetzt" });
        const stop = () => {
            clearInterval(this.countdown);
            this.countdown = null;
            element.remove();
        };
        later.onclick = () => {
            stop();
            this.postponed = version;
            this.stopWaiting();
        };
        now.onclick = () => ServiceNotice.reload(version);
        element.append(Object.assign(document.createElement("span"), { className: "service-notice__icon", textContent: "⬆", ariaHidden: "true" }), text, later, now);
        document.body.append(element);
        this.countdown = setInterval(() => {
            // Inzwischen etwas begonnen (Ansicht gewechselt, Feld angeklickt): abbrechen und später erneut versuchen
            if (!ServiceNotice.safeMoment()) {
                stop();
                return;
            }
            left -= 1;
            if (left <= 0) {
                stop();
                ServiceNotice.reload(version);
                return;
            }
            render();
        }, 1000);
    }

    /**
     * Neue Version auf dem Server (nach einem Push), dieser Tab läuft aber noch mit der alten: Zeile im Kopf mit
     * "Jetzt neu laden" und automatisches Neuladen im sicheren Moment (autoReload).
     * @param {string} [serverVersion] Version der App-Dateien auf dem Server.
     */
    showUpdate(serverVersion) {
        const outdated = ServiceNotice.isNewer(serverVersion, AppVersion.VERSION);
        if (!outdated) {
            this.updateLine?.remove();
            this.updateLine = null;
            return;
        }
        this.autoReload(serverVersion);
        const header = document.querySelector(".app-header.main-header");
        if (!header || this.updateLine?.isConnected) return;
        const line = document.createElement("div");
        line.className = "service-countdown service-update";
        line.setAttribute("role", "status");
        const text = Object.assign(document.createElement("span"), { className: "service-countdown__text", textContent: `Neue Version ${serverVersion} ist da (geladen: ${AppVersion.VERSION}) - bitte neu laden, damit die Verbesserungen gelten.` });
        const button = Object.assign(document.createElement("button"), { type: "button", className: "primary", textContent: "Jetzt neu laden" });
        button.onclick = event => {
            event.stopPropagation();
            location.reload();
        };
        line.append(Object.assign(document.createElement("span"), { className: "service-countdown__icon", textContent: "⬆", ariaHidden: "true" }), text, button);
        header.append(line);
        this.updateLine = line;
    }

    /** "1.00.0108" neuer als "1.00.0107"? (Zahlen je Teil) */
    static isNewer(candidate, current) {
        if (!candidate || !current || candidate === current) return false;
        const a = String(candidate).split(".").map(Number);
        const b = String(current).split(".").map(Number);
        for (let index = 0; index < Math.max(a.length, b.length); index++) {
            if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) > (b[index] ?? 0);
        }
        return false;
    }

    showBanner(notice) {
        if (this.banner?.dataset.id === notice.id) return;
        this.banner?.remove();
        const element = document.createElement("div");
        element.className = "service-notice";
        element.setAttribute("role", "alert");
        element.dataset.id = notice.id;
        const text = document.createElement("p");
        text.textContent = ServiceNotice.text(notice);
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Verstanden";
        button.onclick = () => this.dismiss(notice.id);
        element.append(Object.assign(document.createElement("span"), { className: "service-notice__icon", textContent: "🔧", ariaHidden: "true" }), text, button);
        document.body.append(element);
        this.banner = element;
    }
}
