import { AppModel } from "../../models/AppModel.js";
import { EditHeaderTemplate } from "../../templates/edit/EditHeaderTemplate.js";
import { EditNavigationTemplate } from "../../templates/edit/EditNavigationTemplate.js";
import { EditNavigationEvent } from "../../events/edit/EditNavigationEvent.js";
import { EditController } from "../../controllers/edit/EditController.js";
import { ImportEditTab } from "./ImportEditTab.js";
import { CompanyEditTab } from "./CompanyEditTab.js";
import { ContactEditTab } from "./ContactEditTab.js";
import { JobEditTab } from "./JobEditTab.js";
import { RequirementsEditTab } from "./RequirementsEditTab.js";
import { BenefitsEditTab } from "./BenefitsEditTab.js";

export class EditView {

    constructor(repository, id) {
        this.repository = repository;
        this.id = id;
        this.headerTemplate = new EditHeaderTemplate();
        this.navigationTemplate = new EditNavigationTemplate();
        this.navigationEvent = new EditNavigationEvent();
        this.controller = new EditController(repository);
    }

    render(root) {
        const application = this.id
            ? this.repository.getById(this.id)
            : new AppModel();

        if (this.id && !application) {
            location.hash = "#/";
            return;
        }

        this.application = application;

        root.innerHTML =
            this.headerTemplate.render(application) +
            this.navigationTemplate.render();

        const content = root.querySelector("#editorTabContent");

        this.tabs = [
            new ImportEditTab(content),
            new CompanyEditTab(content),
            new ContactEditTab(content, this.repository),
            new JobEditTab(content),
            new RequirementsEditTab(content),
            new BenefitsEditTab(content)
        ];

        content.innerHTML = this.tabs.map(tab => tab.render()).join("");
        this.tabs.forEach(tab => {
            if (tab instanceof ImportEditTab) {
                tab.init(application, (result, mode, options) => this.applyAnalysisToAllTabs(result, mode, options));
            } else {
                tab.init(application);
            }
        });

        this.navigationEvent.bind(root, section => this.onSectionChange(section));
        this.bindActions(root);
        this.root = root;
        this.bindBusy(root);
    }

    /** Während eine Seite geladen wird: Speichern und Abbrechen gesperrt (ImportEditTab.notifyBusy). */
    bindBusy(root) {
        const header = root.querySelector(".app-header");
        const onBusy = event => {
            if (!header?.isConnected) {
                document.removeEventListener("bm-import-busy", onBusy);
                return;
            }
            header.querySelectorAll('[data-action="save"], [data-action="cancel"]').forEach(button => {
                button.disabled = Boolean(event.detail?.busy);
                button.title = event.detail?.busy ? "Bitte warten, bis die Seite geladen ist" : "";
            });
        };
        document.addEventListener("bm-import-busy", onBusy);
    }

    /** Kopf nach dem Import: Firmenname und Stelle statt "Neue Bewerbung". */
    updateHeader() {
        const header = this.root?.querySelector(".app-header");
        if (!header) return;
        const name = this.application.company?.name || "";
        const title = this.application.job?.title || "";
        const isNew = !this.application.id;
        const h1 = header.querySelector("h1");
        const p = header.querySelector("p");
        if (h1) h1.textContent = name || (isNew ? "Neue Bewerbung" : "Bewerbung bearbeiten");
        if (p) p.textContent = title || (isNew ? "Alle Angaben können später ergänzt werden." : "");
    }

    /**
     * Rendert den Kontakt-Reiter beim Reiterwechsel neu. Die Anzeige liest
     * ausschließlich aus dem Model; ein Firmenreiter schreibt nicht ins Model.
     * @param {string} section Aktiver Reiter.
     */
    onSectionChange(section) {
        if (section !== "contact") return;

        this.tabs.find(tab => tab instanceof ContactEditTab)?.renderContactSection();
    }

    /**
     * Übernimmt das Analyseergebnis in das Model und lädt danach alle Reiter neu
     * aus dem Model. Die Reiter selbst schreiben nichts ins Model.
     * @param {object} result Ergebnis der Textanalyse.
     * @param {"apply"|"supplement"|"refresh"} [mode] apply überschreibt mit gefundenen Werten (Anzeige),
     *        supplement füllt nur Leeres und ergänzt Neues (Seiten der Firmen-Website),
     *        refresh lädt die Reiter nur neu (das Model wurde schon geändert, result bleibt leer).
     */
    applyAnalysisToAllTabs(result, mode = "apply", options = {}) {
        const controller = this.controller.analysisController;
        let record = null;

        if (mode === "supplement") record = controller.supplement(this.application, result, options);
        else if (mode === "undo-supplement") controller.undoSupplement(this.application, options.record);
        else if (mode !== "refresh") controller.apply(this.application, result);

        if (mode !== "undo-supplement") this.reloadTabs();
        return record;
    }

    /**
     * Liest die Model-Werte erneut in die Reiter-Felder ein.
     */
    reloadTabs() {
        this.tabs.forEach(tab => {
            if (tab instanceof ImportEditTab) return;
            tab.init(this.application);
        });
        this.updateHeader();
    }

    bindActions(root) {
        root.querySelector('[data-action="save"]').onclick = () =>
            this.controller.save(this.application, this.tabs);

        root.querySelector('[data-action="cancel"]').onclick = () =>
            this.controller.cancel(this.application);
    }
}