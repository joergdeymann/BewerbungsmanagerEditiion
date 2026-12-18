// js/views/overview/TrashView.js
import { AppCache } from "../../store/AppCache.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";
import { FormatUtils } from "../../utils/FormatUtils.js";
import { VerifyPrompt } from "../windows/VerifyPrompt.js";
import { Toast } from "../windows/Toast.js";

/**
 * Papierkorb (#/papierkorb): gelöschte Bewerbungen mit dem Tag, an dem sie endgültig gelöscht werden
 * (AppCache.TRASH_DAYS nach dem Löschen). Wiederherstellen, einzeln endgültig löschen oder den Papierkorb leeren.
 */
export class TrashView {
    constructor(repository) {
        this.repository = repository;
    }

    render(root) {
        const trash = this.repository.getTrash();
        const esc = HtmlUtils.escape;
        const row = app => {
            const purge = AppCache.purgeDate(app);
            const days = purge ? Math.max(0, Math.ceil((purge.getTime() - Date.now()) / 86400000)) : 0;
            return `
                <div class="application-card application-row">
                    <div class="flex-row left-side">
                        <div class="application-main">
                            <strong>${esc(app.company?.name || "Unbenannte Firma")}</strong>
                            <span>${esc(app.job?.title || "Keine Stelle angegeben")}</span>
                            <small class="muted">gelöscht am ${esc(FormatUtils.toGermanDate(String(app.trashedAt).slice(0, 10)))} · endgültig gelöscht ${days <= 1 ? "morgen" : `in ${days} Tagen`}</small>
                        </div>
                    </div>
                    <div class="application-actions">
                        <button type="button" class="primary" data-restore="${esc(app.id)}">Wiederherstellen</button>
                        <button type="button" class="danger" data-purge="${esc(app.id)}">Endgültig löschen</button>
                    </div>
                </div>`;
        };
        root.innerHTML = `
            <div class="app-header">
                <div class="shrink-to-left">
                    <h1>🗑 Papierkorb</h1>
                    <p>Gelöschte Bewerbungen bleiben ${AppCache.TRASH_DAYS} Tage hier und können wiederhergestellt werden - danach werden sie endgültig gelöscht.</p>
                </div>
                <nav class="header-detail-view">
                    <button type="button" class="secondary" data-route="#/">Zur Übersicht</button>
                    ${trash.length ? `<button type="button" class="danger" id="trashEmpty">Papierkorb leeren</button>` : ""}
                </nav>
            </div>
            <div id="list" class="content-frame compact">
                ${trash.length ? trash.map(row).join("") : `<div class="empty">Der Papierkorb ist leer.</div>`}
            </div>`;
        this.bind(root);
    }

    bind(root) {
        root.querySelectorAll("[data-restore]").forEach(button => {
            button.onclick = async () => {
                await this.repository.restore(button.dataset.restore);
                Toast.show("Bewerbung wiederhergestellt.", "success");
                this.render(root);
            };
        });
        root.querySelectorAll("[data-purge]").forEach(button => {
            button.onclick = async () => {
                const app = this.repository.getById(button.dataset.purge);
                const go = await new VerifyPrompt().show(
                    `${HtmlUtils.escape(app?.company?.name || "Unbenannte Firma")} – ${HtmlUtils.escape(app?.job?.title || "Keine Stelle angegeben")}<br>Das lässt sich nicht rückgängig machen.`,
                    "Endgültig löschen?"
                );
                if (!go) return;
                await this.repository.delete(button.dataset.purge);
                Toast.show("Bewerbung endgültig gelöscht.", "info");
                this.render(root);
            };
        });
        const empty = root.querySelector("#trashEmpty");
        if (empty) empty.onclick = async () => {
            const trash = this.repository.getTrash();
            const go = await new VerifyPrompt().show(`${trash.length} ${trash.length === 1 ? "Bewerbung wird" : "Bewerbungen werden"} endgültig gelöscht. Das lässt sich nicht rückgängig machen.`, "Papierkorb leeren?");
            if (!go) return;
            for (const app of trash) await this.repository.delete(app.id);
            Toast.show("Papierkorb geleert.", "info");
            this.render(root);
        };
    }
}
