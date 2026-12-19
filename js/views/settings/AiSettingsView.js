import { AiSettingsTemplate } from "../../templates/settings/AiSettingsTemplate.js";
import { CoverLetterSectionController } from "../../controllers/detail/CoverLetterSectionController.js";
import { ProfileModel } from "../../models/ProfileModel.js";
import { InfoPrompt } from "../windows/InfoPrompt.js";
import { VerifyPrompt } from "../windows/VerifyPrompt.js";
import { Toast } from "../windows/Toast.js";

/**
 * Einstellungen → "KI & Anschreiben" (#/ki): Absender und Unterschrift, Vorlagen, KI-Weg und Schlüssel,
 * welche Bereiche die KI lesen darf. Funktioniert auch ohne Anmeldung (Angaben bleiben dann im Browser).
 * Eingaben werden verzögert gespeichert, ohne die Seite neu zu zeichnen (Cursor bleibt).
 */
export class AiSettingsView {
    static OPEN_KEY = "bm-ai-settings-open";

    constructor() {
        this.controller = new CoverLetterSectionController(null);
        this.template = new AiSettingsTemplate();
        this.timers = {};
        this.aiStatus = null;
        this.open = new Set(AiSettingsView.loadOpen());
    }

    static loadOpen() {
        try {
            const value = JSON.parse(sessionStorage.getItem(AiSettingsView.OPEN_KEY) ?? "null");
            return Array.isArray(value) ? value : null;
        } catch {
            return null;
        }
    }

    saveOpen() {
        try {
            sessionStorage.setItem(AiSettingsView.OPEN_KEY, JSON.stringify([...this.open]));
        } catch {
            // ohne Speicher: beim nächsten Öffnen Standard
        }
    }

    async render(root) {
        this.root = root;
        this.profile = await this.controller.loadProfile();
        if (!AiSettingsView.loadOpen()) {
            this.open = new Set(this.profile.incomplete().length ? ["sender"] : ["mode"]);
        }
        this.draw();
        this.listen();
        this.aiStatus = await this.controller.aiStatus();
        if (this.root?.isConnected) this.draw();
    }

    state() {
        return {
            profile: this.profile,
            aiStatus: this.aiStatus,
            open: this.open,
            ownKeys: { own: this.controller.ownKey("own"), openrouter: this.controller.ownKey("openrouter") },
            openRouterModel: this.controller.openRouterModel()
        };
    }

    draw() {
        const scroll = document.querySelector("#pageScroll") ?? document.scrollingElement;
        const top = scroll?.scrollTop;
        this.root.innerHTML = this.template.render(this.state());
        if (scroll && top !== undefined) scroll.scrollTop = top;
    }

    /** Kopfzeilen der Bereiche aktualisieren, ohne Eingabefelder zu ersetzen. */
    refreshLight() {
        const temp = document.createElement("div");
        temp.innerHTML = this.template.render(this.state());
        temp.querySelectorAll("details[data-step]").forEach(step => {
            const target = this.root.querySelector(`details[data-step="${step.dataset.step}"] .cover-letter__step-state`);
            if (target) target.innerHTML = step.querySelector(".cover-letter__step-state").innerHTML;
        });
    }

    later(name, task, delay = 600) {
        clearTimeout(this.timers[name]);
        this.timers[name] = setTimeout(task, delay);
    }

    async save() {
        clearTimeout(this.timers.profile);
        await this.controller.saveProfile(this.profile);
    }

    listen() {
        const root = this.root;
        root.addEventListener("toggle", event => {
            const step = event.target.closest?.("details[data-step]");
            if (!step || event.target !== step) return;
            if (step.open) this.open.add(step.dataset.step);
            else this.open.delete(step.dataset.step);
            this.saveOpen();
        }, true);
        root.addEventListener("input", event => this.onInput(event));
        root.addEventListener("change", event => this.onChange(event));
        root.addEventListener("click", event => this.onClick(event));
    }

    onInput(event) {
        const target = event.target;
        if (target.dataset.templateField && target.tagName !== "SELECT") {
            this.profile.activeTemplate[target.dataset.templateField] = target.value;
        } else if (target.dataset.profileField) {
            this.profile[target.dataset.profileField] = target.value;
        } else if (target.matches("[data-cl-model]")) {
            this.controller.setOpenRouterModel(target.value);
            return;
        } else {
            return;
        }
        this.later("profile", () => this.controller.saveProfile(this.profile));
        this.later("light", () => this.refreshLight(), 250);
    }

    async onChange(event) {
        const target = event.target;
        // Eigener KI-Schlüssel: beim Verlassen des Feldes bzw. Enter gespeichert (ohne Knopf)
        if (target.matches("[data-cl-key]")) {
            const value = target.value.trim();
            if (!value) return;
            this.controller.setOwnKey(this.profile.aiMode, value);
            Toast.show("Schlüssel in diesem Browser gespeichert.", "success");
            this.draw();
            return;
        }
        if (target.dataset.templateField === "name") {
            const option = this.root.querySelector(`[data-cl-template-select] option[value="${CSS.escape(this.profile.activeTemplate.id)}"]`);
            if (option) option.textContent = target.value || "Vorlage";
            return;
        }
        if (target.matches("[data-cl-template-select]")) {
            this.profile.activeTemplateId = target.value;
        } else if (target.name === "coverLetterLayout") {
            this.profile.activeTemplate.layout = target.value;
        } else if (target.dataset.templateField && target.tagName === "SELECT") {
            this.profile.activeTemplate[target.dataset.templateField] = target.dataset.templateField === "fontSize" ? Number(target.value) : target.value;
        } else if (target.name === "coverLetterMode") {
            this.profile.aiMode = target.value;
        } else if (target.matches("[data-ai-share]")) {
            this.profile.aiShareSamples = target.checked;
        } else if (target.dataset.aiSource) {
            this.profile.aiSources[target.dataset.aiSource] = target.checked;
            await this.save();
            this.refreshLight();
            return;
        } else if (target.id === "coverLetterSignatureFile" && target.files?.[0]) {
            try {
                this.profile.signatureImage = await this.controller.signatureFromFile(target.files[0]);
            } catch (error) {
                await new InfoPrompt().show(error.message, "Unterschrift");
                return;
            }
        } else {
            return;
        }
        await this.save();
        this.draw();
    }

    async onClick(event) {
        const button = event.target.closest("[data-cl-action]");
        if (!button || button.disabled) return;
        const action = button.dataset.clAction;
        switch (action) {
            case "signature-pick":
                this.root.querySelector("#coverLetterSignatureFile")?.click();
                return;
            case "signature-remove":
                this.profile.signatureImage = "";
                break;
            case "rules-reset":
                this.profile.activeTemplate.rules = ProfileModel.DEFAULT_RULES;
                break;
            case "template-new":
            case "template-copy": {
                const base = action === "template-copy" ? this.profile.activeTemplate : {};
                const template = ProfileModel.template({ ...base, id: "", name: action === "template-copy" ? `${base.name} (Kopie)` : "Neue Vorlage" });
                this.profile.templates.push(template);
                this.profile.activeTemplateId = template.id;
                await this.save();
                this.draw();
                this.root.querySelector('[data-template-field="name"]')?.select();
                return;
            }
            case "template-remove": {
                if (this.profile.templates.length < 2) return;
                const template = this.profile.activeTemplate;
                if (!await new VerifyPrompt().show(template.name, "Vorlage löschen?")) return;
                this.profile.templates = this.profile.templates.filter(item => item.id !== template.id);
                this.profile.activeTemplateId = this.profile.templates[0].id;
                break;
            }
            case "key-save": {
                const value = this.root.querySelector("[data-cl-key]")?.value.trim() ?? "";
                if (!value) return;
                this.controller.setOwnKey(this.profile.aiMode, value);
                Toast.show("Schlüssel in diesem Browser gespeichert.", "success");
                this.draw();
                return;
            }
            case "key-remove":
                this.controller.setOwnKey(this.profile.aiMode, "");
                this.draw();
                return;
            case "credit-topup":
                await this.save();
                try {
                    sessionStorage.setItem("bm-account-area", "guthaben");
                } catch {
                    // ohne Speicher öffnet die Kontoseite den zuletzt gewählten Bereich
                }
                location.hash = "#/konto";
                return;
            default:
                return;
        }
        await this.save();
        this.draw();
    }
}
