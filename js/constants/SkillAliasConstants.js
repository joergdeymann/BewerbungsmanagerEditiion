import { ProfessionConstants } from "./ProfessionConstants.js";

export class SkillAliasConstants {

    static ALIASES = {
        "js": "JavaScript",
        "ts": "TypeScript",
        "node": "Node.js", "nodejs": "Node.js",
        "reactjs": "React", "react.js": "React",
        "vue": "Vue.js", "vuejs": "Vue.js",
        "html5": "HTML",
        "css3": "CSS",
        "postgres": "PostgreSQL",
        "k8s": "Kubernetes",
        "gcp": "Google Cloud", "google cloud platform": "Google Cloud",
        "cicd": "CI/CD", "ci/cd": "CI/CD",
        "restful": "REST-API",
        "rest": "REST-API",
        "rest-api": "REST-API", "rest-apis": "REST-API",
        "rest api": "REST-API", "rest apis": "REST-API",
        "restful api": "REST-API", "restful apis": "REST-API"
        // ... weitere nach Bedarf ergänzen
    };

    static resolve(rawName) {
        const trimmed = (rawName || "").trim();
        if (!trimmed) return "";

        return this.ALIASES[trimmed.toLowerCase()] || this.spelling(trimmed);
    }

    /**
     * Schreibweise einer Kenntnis aus den Berufsfeldern ("grundpflege" -> "Grundpflege", "datev" -> "DATEV").
     * Unbekanntes bleibt, wie es ist.
     */
    static spelling(name) {
        if (!this.SPELLINGS) {
            this.SPELLINGS = new Map();
            [...ProfessionConstants.COMMON_SKILLS, ...ProfessionConstants.FIELDS.flatMap(field => field.skills)]
                .forEach(skill => this.SPELLINGS.set(skill.toLowerCase(), skill));
        }
        return this.SPELLINGS.get(name.toLowerCase()) ?? name;
    }
}