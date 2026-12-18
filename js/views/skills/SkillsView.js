import { SkillAliasConstants } from "../../constants/SkillAliasConstants.js";
import { SkillsTemplate } from "../../templates/skills/SkillsTemplate.js";
import { SkillsEvent } from "../../events/skills/SkillsEvent.js";

export class SkillsView {

    /**
     * @param {object} skillCache Eigene Kenntnisse.
     * @param {string} [selectName] Kenntnis, die gleich ausgewählt sein soll (Klick auf ein Badge in einer Bewerbung);
     *        noch nicht erfasst -> wird angelegt.
     */
    constructor(skillCache, selectName = "") {
        this.skillCache = skillCache;
        this.template = new SkillsTemplate();
        this.event = new SkillsEvent(skillCache);
        this.selectedId = null;
        this.selectName = selectName;
    }

    async render(root) {
        if (this.selectName) {
            const find = () => this.skillCache.getAll().find(skill => skill.matches(this.selectName)
                || skill.matches(SkillAliasConstants.resolve(this.selectName) ?? ""));
            if (!find()) await this.skillCache.addManual(this.selectName);
            this.selectedId = find()?.id ?? null;
        }
        this.draw(root);
        root.querySelector(".skill-detail")?.scrollIntoView?.({ block: "center" });
    }

    draw(root, selectedId = this.selectedId) {
        this.selectedId = selectedId;
        root.innerHTML = this.template.render(this.skillCache.getAll(), this.selectedId);
        this.event.bind(root, id => this.draw(root, id));
    }
}