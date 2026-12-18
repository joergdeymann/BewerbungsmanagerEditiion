import { ParserConstants } from "./ParserConstants.js";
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
        "restful api": "REST-API", "restful apis": "REST-API",
        "llms": "LLM", "large language models": "LLM", "large language model": "LLM",
        "enterprise information management": "EIM", "enterprise content management": "ECM",
        "künstliche intelligenz": "KI", "artificial intelligence": "KI",
        "c-sharp": "C#", "kernbanksystem": "Kernbanksysteme"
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
            // Schreibweise aus der Begriffsliste der Analyse ("cobol" -> "COBOL", "oracle sql" -> "Oracle SQL")
            Object.values(ParserConstants.TAGS).flat()
                .forEach(tag => { if (!this.SPELLINGS.has(tag.toLowerCase())) this.SPELLINGS.set(tag.toLowerCase(), tag); });
        }
        return this.SPELLINGS.get(name.toLowerCase()) ?? name;
    }
}