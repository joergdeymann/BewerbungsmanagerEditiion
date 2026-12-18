import { JobConstants } from "../../constants/JobConstants.js";
import { OverviewTemplate } from "../../templates/overview/OverviewTemplate.js";
import { ApplicationCardTemplate } from "../../templates/overview/ApplicationCardTemplate.js";
import { OverviewFilter } from "../../ui/overview/OverviewFilter.js";
import { OverviewEvent } from "../../events/overview/OverviewEvent.js";
import { OverviewFilterEvent } from "../../events/overview/OverviewFilterEvent.js";
import { OverviewListEvent } from "../../events/overview/OverviewListEvent.js";

export class OverviewView {

    constructor(repository) {
        this.repository = repository;
        // Auswahl-Modus "Bewerbungen löschen": Kompaktansicht, Klick auf eine Bewerbung wählt sie aus
        this.selectMode = false;
        this.selected = new Set();
        this.template = new OverviewTemplate();
        this.cardTemplate = new ApplicationCardTemplate();
        this.filter = new OverviewFilter(repository);
    }

    render(root) {
        root.innerHTML = this.template.create(this.repository.getTrash?.().length ?? 0);

        new OverviewEvent(this).bind(root);
        new OverviewFilterEvent(this).bind(root);

        this.draw(root);
    }

    draw(root) {
        const filters = this.getFilters(root);
        const applications = this.filter.getApplications(filters);

        this.visibleIds = applications.map(application => application.id);
        const html = applications.length
            ? applications
                .map(application =>
                    this.cardTemplate.create(application, { selectable: this.selectMode, selected: this.selected.has(application.id) })
                )
                .join("")
            : `
                <div class="empty">
                    Noch keine passenden Bewerbungen vorhanden.
                </div>
            `;

        root.querySelector("#list").innerHTML = html;

        new OverviewListEvent(this).bind(root);
        this.updateSelectBar(root);
    }

    /** Auswahl-Modus an/aus: Kompaktansicht, Leiste mit Anzahl und "In den Papierkorb". */
    setSelectMode(root, on) {
        this.selectMode = on;
        this.selected.clear();
        root.querySelector("#list")?.classList.toggle("select-mode", on);
        if (on) root.querySelector("#list")?.classList.add("compact");
        root.querySelector("#deleteMode")?.toggleAttribute("hidden", on);
        root.querySelector("#compact")?.toggleAttribute("hidden", on);
        this.draw(root);
    }

    toggleSelected(root, id) {
        if (this.selected.has(id)) this.selected.delete(id);
        else this.selected.add(id);
        this.draw(root);
    }

    updateSelectBar(root) {
        const bar = root.querySelector("#selectBar");
        if (!bar) return;
        bar.hidden = !this.selectMode;
        const count = this.selected.size;
        bar.querySelector("#selectCount").textContent = count ? `${count} ausgewählt` : "Bewerbungen anklicken, um sie auszuwählen";
        bar.querySelector("#selectDelete").disabled = !count;
        bar.querySelector("#selectAll").disabled = !this.visibleIds?.length || this.visibleIds.every(id => this.selected.has(id));
        bar.querySelector("#selectNone").disabled = !count;
    }

    getStatus(application) {
        return application.application?.status
            || JobConstants.STATUS.ENTWURF;
    }

    getCompanyName(application) {
        return application.company?.name
            || "Unbenannte Firma";
    }

    getFilters(root) {
        return {
            search: root.querySelector("#search")
                .value
                .toLowerCase()
                .trim(),

            status: root.querySelector("#statusFilter").value,

            workModel: root.querySelector("#workModelFilter").value,

            employmentType: root.querySelector("#employmentTypeFilter").value,

            sort: root.querySelector("#sort").value
        };
    }
}
