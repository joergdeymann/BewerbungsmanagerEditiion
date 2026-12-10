import { DetailBaseTemplate } from "./DetailBaseTemplate.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";

export class CommunicationTemplate extends DetailBaseTemplate {

    render(application) {


        return `
            <section class="subsection-display">
                <section class="section-header">
                    <div>
                        <span class="section-icon">📞</span>
                        <div>
                            <h2>Telefonate / Kommunikation</h2>
                            <p>Email, Telefonate oder Live Korrespondenz</p>
                        </div>
                    </div>
                </section>
                <section class="section-body">
                    <div class="communication-add">

                        <textarea
                            id="communicationText"
                            rows="10"
                            placeholder="Informationen zum Telefonat eingeben ..."
                        ></textarea>

                        <span><button
                            type="button"
                            class="primary"
                            id="newCommunication">
                            Neues Telefonat
                        </button></span>

                    </div>
                </section>
                
                <section id="communicationList" class="section-body">${this.communicationList(application)}</section>
            </section>  
        `;
    }

    /**
     * Liste der Telefonate, neueste zuerst. Das aktivierte Telefonat wird gekennzeichnet.
     * @param {object} application Bewerbung (AppModel).
     * @param {string|null} [activeId] Id des aktivierten Telefonats.
     * @returns {string} HTML der Liste.
     */
    communicationList(application, activeId = null) {
        const communication =
            (application.application?.history || [])
                .filter(entry => entry.channel === "phone");
        return communication.length
            ? communication.sort((a, b) => b.entry.date.localeCompare(a.entry.date))
                .map(item =>
                    this.communicationItem(item, item.id === activeId)
                )
                .join("")
            : `
                <span class="muted">
                    Noch keine Telefonnotizen vorhanden.
                </span>
            `;
    }

    /**
     * @param {object} item History-Eintrag (ApplicationHistoryModel, Kanal phone).
     * @param {boolean} [active] true für das aktivierte Telefonat.
     * @returns {string} HTML eines Eintrags.
     */
    communicationItem(item, active = false) {

        const date = item.entry.date
            ? new Date(item.entry.date).toLocaleString("de-DE", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
            })
            : "";

        return `
            <div
                class="communication-item${active ? " communication-item--active" : ""}"
                data-communication-id="${HtmlUtils.escape(item.id)}"
                role="button"
                tabindex="0"
                aria-current="${active ? "true" : "false"}"
                title="Telefonat aktivieren und oben bearbeiten">

                <div>

                    <strong>
                        Telefonat
                    </strong>

                    <small>
                        ${HtmlUtils.escape(date)}
                    </small>

                </div>

                <span class="text-content">${HtmlUtils.escape(item.entry.content)}</span>

                <span>
                    <button
                        type="button"
                        class="danger"
                        data-delete-communication="${HtmlUtils.escape(item.id)}">
                        Löschen
                    </button>

                    <button
                        type="button"
                        data-edit-communication="${HtmlUtils.escape(item.id)}">
                        Ändern
                    </button> 
                </span>
            </div>
        `;
    }
}
