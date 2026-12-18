import { DataTemplate } from "../../templates/data/DataTemplate.js";
import { DataEvent } from "../../events/data/DataEvent.js";
import { BackupFile } from "../../io/BackupFile.js";

/**
 * Seite "Daten" (#/data): Sichern und Wiederherstellen.
 */
export class DataView {

    constructor(appCache, skillCache) {
        this.appCache = appCache;
        this.template = new DataTemplate();
        this.event = new DataEvent(appCache, skillCache);
    }

    render(root) {
        this.draw(root);
    }

    draw(root) {
        const status = root.querySelector("#dataStatus")?.innerHTML ?? "";
        const records = (this.appCache.getEverything?.() ?? this.appCache.getAll()).map(app => app.data);

        root.innerHTML = this.template.render({
            applications: BackupFile.countApplications(records),
            files: BackupFile.collectFiles(records).length
        });

        const statusElement = root.querySelector("#dataStatus");
        if (statusElement) statusElement.innerHTML = status;
        this.event.bind(root, () => this.draw(root));
    }
}
