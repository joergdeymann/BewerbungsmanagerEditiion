import { VerifyPrompt } from "../../views/windows/VerifyPrompt.js";
import { Toast } from "../../views/windows/Toast.js";

export class OverviewEvent {

    constructor(view) {
        this.view = view;
    }

    bind(root) {
        root.querySelector("#compact").onclick =
            () => this.toggleCompact(root);

        const view = this.view;
        const deleteMode = root.querySelector("#deleteMode");
        if (deleteMode) deleteMode.onclick = () => view.setSelectMode(root, true);
        const done = root.querySelector("#selectDone");
        if (done) done.onclick = () => {
            view.setSelectMode(root, false);
            if (!root.querySelector("#compact")?.innerText.includes("Informiert")) root.querySelector("#list")?.classList.remove("compact");
        };
        const all = root.querySelector("#selectAll");
        if (all) all.onclick = () => {
            (view.visibleIds ?? []).forEach(id => view.selected.add(id));
            view.draw(root);
        };
        const none = root.querySelector("#selectNone");
        if (none) none.onclick = () => {
            view.selected.clear();
            view.draw(root);
        };
        const remove = root.querySelector("#selectDelete");
        if (remove) remove.onclick = async () => {
            const ids = [...view.selected];
            if (!ids.length) return;
            const go = await new VerifyPrompt().show(
                `${ids.length === 1 ? "Die ausgewählte Bewerbung kommt" : `Die ${ids.length} ausgewählten Bewerbungen kommen`} in den Papierkorb und können dort 30 Tage lang wiederhergestellt werden.`,
                "In den Papierkorb legen?"
            );
            if (!go) return;
            for (const id of ids) await view.repository.moveToTrash(id);
            Toast.show(`${ids.length} ${ids.length === 1 ? "Bewerbung" : "Bewerbungen"} im Papierkorb - 30 Tage wiederherstellbar.`, "info");
            view.selectMode = false;
            view.selected.clear();
            view.render(root);
        };
    }

    toggleCompact(root) {
        const button = root.querySelector("#compact");
        const list = root.querySelector("#list");

        button.innerText =
            button.innerText === "Compact"
                ? "Informiert"
                : "Compact";

        button.style.width = "8em";
        list.classList.toggle("compact");
    }
}