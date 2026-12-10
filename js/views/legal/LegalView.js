import { LegalController } from "../../controllers/legal/LegalController.js";
import { LegalTemplate } from "../../templates/legal/LegalTemplate.js";

/**
 * Seiten #/impressum, #/datenschutz, #/agb und #/widerruf (Texte vom eigenen Server).
 */
export class LegalView {

    /** @param {"impressum"|"datenschutz"|"agb"|"widerruf"} name Seite. */
    constructor(name) {
        this.name = name;
        this.controller = new LegalController();
        this.template = new LegalTemplate();
    }

    async render(root) {
        root.innerHTML = this.template.render(`<p class="muted">Wird geladen ...</p>`);
        try {
            const html = await this.controller.load(this.name);
            if (location.hash === `#/${this.name}`) root.innerHTML = this.template.render(html);
        } catch (error) {
            if (location.hash === `#/${this.name}`) root.innerHTML = this.template.error(error.message);
        }
    }
}
