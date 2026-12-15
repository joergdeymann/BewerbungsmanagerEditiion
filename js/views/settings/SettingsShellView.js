import { NavigationState } from "../../core/NavigationState.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";

/**
 * Einstellungen (⚙ in der Hauptnavigation): eigene Menüzeile wie in der Detailansicht mit Kenntnisse,
 * KI & Anschreiben, Daten und Konto; darunter die jeweilige Seite. Die Seiten behalten ihre Adressen
 * (#/skills, #/ki, #/data, #/konto), damit bestehende Links weiter funktionieren.
 */
export class SettingsShellView {
    static AREAS = [
        ["#/skills", "Kenntnisse"],
        ["#/ki", "KI & Anschreiben"],
        ["#/data", "Daten"],
        ["#/konto", "Konto"]
    ];
    static LAST_KEY = "bm-settings-last";

    /** Zuletzt geöffneter Bereich (für ⚙ Einstellungen). */
    static last() {
        try {
            const value = sessionStorage.getItem(SettingsShellView.LAST_KEY);
            return SettingsShellView.AREAS.some(([route]) => route === value) ? value : "#/ki";
        } catch {
            return "#/ki";
        }
    }

    /**
     * @param {string} route Aktiver Bereich, z.B. "#/ki".
     * @param {{render: Function}} inner Seite des Bereichs.
     * @param {{loggedIn?: boolean}} [options] Konto-Knopf beschriften.
     */
    constructor(route, inner, options = {}) {
        this.route = route;
        this.inner = inner;
        this.options = options;
    }

    render(root) {
        try {
            sessionStorage.setItem(SettingsShellView.LAST_KEY, this.route);
        } catch {
            // ohne Speicher: ⚙ öffnet "KI & Anschreiben"
        }
        const back = NavigationState.lastDetail
            ? `<button type="button" class="settings-back" data-route="#/detail/${encodeURIComponent(NavigationState.lastDetail.id)}" title="Zurück zur Bewerbung">← ${HtmlUtils.escape(NavigationState.lastDetail.companyName)}</button>`
            : "";
        const label = route => route === "#/konto" && this.options.loggedIn === false ? "Anmelden" : SettingsShellView.AREAS.find(([item]) => item === route)[1];
        root.innerHTML = `
            <header class="app-header settings-header">
                <nav class="detail-navigation" aria-label="Einstellungen">
                    ${back}
                    ${SettingsShellView.AREAS.map(([route]) => `<button type="button" data-route="${route}" class="${route === this.route ? "active" : ""}" ${route === this.route ? 'aria-current="page"' : ""}>${label(route)}</button>`).join("")}
                </nav>
            </header>
            <div id="settingsContent"></div>`;
        return this.inner.render(root.querySelector("#settingsContent"));
    }
}
