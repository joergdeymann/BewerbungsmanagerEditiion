import { JobConstants } from "../../constants/JobConstants.js";
import { WorkModelConstants } from "../../constants/WorkModelConstants.js";

export class OverviewTemplate {

    create(trashCount = 0) {
        return `
            ${this.createHeader(trashCount)}
            ${this.createList()}
        `;
    }

    createHeader(trashCount = 0) {
        const statusOptions = this.createStatusOptions();
        const workModelOptions = this.createWorkModelOptions();
        const employmentTypeOptions = this.createEmploymentTypeOptions();

        return `
            <div class="app-header">
                <input id="search"
                       placeholder="Firma, Stelle oder Ort suchen">

                <button class="primary width8em" id="compact">
                    Compact
                </button>

                <button class="secondary" id="deleteMode" title="Mehrere Bewerbungen auswählen und in den Papierkorb legen">Bewerbungen löschen</button>
                ${trashCount ? `<button class="secondary" data-route="#/papierkorb" title="Gelöschte Bewerbungen (30 Tage wiederherstellbar)">🗑 Papierkorb (${trashCount})</button>` : ""}

                <div class="overview-select-bar" id="selectBar" hidden>
                    <span id="selectCount">Bewerbungen anklicken, um sie auszuwählen</span>
                    <button type="button" class="secondary" id="selectAll">Alle auswählen</button>
                    <button type="button" class="secondary" id="selectNone" disabled>Keine auswählen</button>
                    <button type="button" class="danger" id="selectDelete" disabled>In den Papierkorb</button>
                    <button type="button" class="secondary" id="selectDone">Abbrechen</button>
                </div>

                <div style="flex-basis: 100%;height:0;"></div>
                <select id="statusFilter">
                    <option value="">Alle Status</option>
                    ${statusOptions}
                </select>

                <select id="workModelFilter">
                    <option value="">Alle Arbeitsmodelle</option>
                    ${workModelOptions}
                </select>

                <select id="employmentTypeFilter">
                    <option value="">Alle Beschäftigungsarten</option>
                    ${employmentTypeOptions}
                </select>

                <select id="sort">
                    <option value="name">Firma A–Z</option>
                    <option value="nameDesc">Firma Z–A</option>
                    <option value="new">Neueste zuerst</option>
                    <option value="old">Älteste zuerst</option>
                </select>

            </div>
        `;
    }

    createStatusOptions() {
        return Object.values(JobConstants.STATUS)
            .map(status => `
                <option value="${status}">
                    ${JobConstants.STATUS_LABEL[status]}
                </option>
            `)
            .join("");
    }

    createWorkModelOptions() {
        return WorkModelConstants.WORK_DAY_TYPES
            .map(option => `<option value="${option}">${option}</option>`)
            .join("");
    }

    createEmploymentTypeOptions() {
        return WorkModelConstants.TYPE
            .map(option => `<option value="${option}">${option}</option>`)
            .join("");
    }

    createList() {
        return `<div id="list" class="content-frame"></div>`;
    }
}
