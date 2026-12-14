import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { AppVersion } from "../../constants/AppVersion.js";

/**
 * Seite "Daten": Sichern und Wiederherstellen aller Daten dieses Browsers.
 */
export class DataTemplate {

    /**
     * @param {{applications: number, files: number}} stats Anzahl Bewerbungen und hochgeladener Dateien.
     * @returns {string} HTML der Seite.
     */
    render(stats) {
        return `
            <section class="subsection-display content-frame data-page">
                <section class="section-header">
                    <div>
                        <span class="section-icon">💾</span>
                        <div>
                            <h2>Daten sichern und wiederherstellen</h2>
                            <p>Deine Bewerbungen liegen nur in diesem Browser unter dieser Adresse</p>
                        </div>
                    </div>
                </section>

                <section class="section-body">
                    <div class="field">
                        <label>Sichern</label>
                        <p>
                            ${stats.applications} Bewerbung${stats.applications === 1 ? "" : "en"}
                            und ${stats.files} hochgeladene Datei${stats.files === 1 ? "" : "en"}
                            als Datei auf deinen Rechner herunterladen.
                        </p>
                        <label class="data-option">
                            <input type="checkbox" id="backupIncludeFiles" checked>
                            Hochgeladene Dateien (Lebenslauf, Anschreiben) mitsichern
                        </label>
                        <div><button type="button" class="primary" id="createBackup">Sicherung herunterladen</button></div>
                    </div>

                    <div class="field">
                        <label>Wiederherstellen</label>
                        <p class="muted">
                            Eine Sicherung einlesen, z. B. von einer anderen Adresse oder einem anderen Rechner.
                            Bewerbungen aus der Sicherung, die es hier schon gibt, werden ersetzt; alle übrigen
                            bleiben erhalten. Mitgesicherte Dateien werden neu hochgeladen.
                        </p>
                        <input type="file" id="restoreFile" accept=".json,application/json" style="display:none">
                        <div><button type="button" class="secondary" id="chooseRestore">Sicherung auswählen ...</button></div>
                    </div>

                    <div class="field">
                        <div id="dataStatus" class="data-status" role="status" aria-live="polite"></div>
                    </div>

                    <div class="field data-version">
                        <label>Version</label>
                        <p>Bewerbungsmanager <strong>${AppVersion.VERSION}</strong> vom ${AppVersion.formatDate()}</p>
                        <details>
                            <summary>Was ist neu?</summary>
                            <ul>${(AppVersion.HISTORY[0]?.changes ?? []).map(change => `<li>${HtmlUtils.escape(change)}</li>`).join("")}</ul>
                        </details>
                        <details class="data-history">
                            <summary>Verlauf: alle Versionen (${AppVersion.HISTORY.length})</summary>
                            <ol class="data-history-list">${AppVersion.HISTORY.map(entry => `
                                <li>
                                    <strong>${HtmlUtils.escape(entry.version)}</strong>${AppVersion.formatDate(entry.date) ? ` <span>vom ${HtmlUtils.escape(AppVersion.formatDate(entry.date))}</span>` : ""}
                                    <ul>${entry.changes.map(change => `<li>${HtmlUtils.escape(change)}</li>`).join("")}</ul>
                                </li>`).join("")}</ol>
                        </details>
                    </div>
                </section>
            </section>
        `;
    }

    /**
     * @param {string} text Meldung.
     * @param {"info"|"ok"|"error"} [type] Art der Meldung.
     * @returns {string} HTML der Meldung.
     */
    status(text, type = "info") {
        return `<p class="data-status--${type}">${HtmlUtils.escape(text).replace(/\n/g, "<br>")}</p>`;
    }
}
