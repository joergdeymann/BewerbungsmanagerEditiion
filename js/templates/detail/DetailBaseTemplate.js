import { SkillAliasConstants } from "../../constants/SkillAliasConstants.js";
import { SkillConstants } from "../../constants/SkillConstants.js";
import { HtmlUtils } from "../../utils/HtmlUtils.js";

export class DetailBaseTemplate {

    list(items) {

        if (!items?.length) {
            return `<p class="muted">Keine Angaben</p>`;
        }

        return `
            <ul>
                ${items.map(item => `
                    <li>${HtmlUtils.escape(item)}</li>
                `).join("")}
            </ul>
        `;
    }


    badges(items) {

        if (!items?.length) {
            return "—";
        }

        return items
            .map(item => `<span class="tag-badge">${HtmlUtils.escape(item)}</span>`)
            .join(" ");
    }

    /**
     * Kenntnisse als Badges in der Farbe der eigenen Einstufung; ein Klick öffnet die Kenntnis in den Einstellungen
     * (Einstellungen → Kenntnisse, #/skills/<name>) zum Einstufen.
     * @param {string[]} items Kenntnisse.
     * @param {object[]} [skills] Eigene Kenntnisse (SkillModel).
     */
    skillBadges(items, skills = []) {
        if (!items?.length) {
            return "—";
        }
        return items
            .map(item => {
                const skill = skills.find(entry => entry.matches(item));
                const levelClass = skill ? SkillConstants.getClass(skill.level) : "";
                const label = skill?.name || SkillAliasConstants.resolve(item) || item;
                return `<a class="tag-badge tag-badge--link ${levelClass}" href="#/skills/${encodeURIComponent(item)}" title="In den Kenntnissen einstufen">${HtmlUtils.escape(label)}</a>`;
            })
            .join(" ");
    }

    links(urls) {
        const unique = [...new Set(urls ?? [])].filter(Boolean);

        if (unique.length === 0) {
            return "<p>—</p>";
        }

        if (unique.length === 1) {
            return `<p>${this.link(unique[0])}</p>`;
        }

        const items = unique
            .map(url => `<li>${this.link(url)}</li>`)
            .join("");

        return `<ul>${items}</ul>`;
    }

    /**
     * Anzeige einer Adresse ohne den Teil ab "?" (Parameter); der Link selbst bleibt vollständig.
     * @param {string} url Adresse.
     * @returns {string} Gekürzte Adresse.
     */
    urlLabel(url) {
        const text = String(url ?? "");
        const index = text.indexOf("?");
        return index > 0 ? text.slice(0, index) : text;
    }

    link(url, label = null) {

        if (!url) {
            return "—";
        }
        if (typeof url !== "string") {
            return this.links(url);
        }

        const safe = HtmlUtils.escape(url);
        const text = label ? HtmlUtils.escape(label) : safe;

        return `
            <a href="${safe}"
               target="_blank"
               rel="noopener">
                ${text}
            </a>
        `;
    }
}