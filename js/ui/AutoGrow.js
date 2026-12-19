// js/ui/AutoGrow.js
/**
 * Textfelder passen ihre Höhe dem Inhalt an (data-autogrow="15": höchstens 15 Zeilen, darüber mit Rollbalken;
 * data-autogrow-min: mindestens so viele Zeilen, Standard 2). Beim Tippen, beim Füllen (fit/fitAll) und sobald
 * ein verstecktes Feld sichtbar wird (Reiterwechsel).
 */
export class AutoGrow {
    static installed = false;

    static install() {
        if (AutoGrow.installed || typeof document === "undefined") return;
        AutoGrow.installed = true;
        document.addEventListener("input", event => {
            if (event.target?.matches?.("textarea[data-autogrow]")) AutoGrow.fit(event.target);
        });
        if (typeof IntersectionObserver === "function") {
            AutoGrow.observer = new IntersectionObserver(entries => entries.forEach(entry => entry.isIntersecting && AutoGrow.fit(entry.target)));
        }
    }

    static fit(field) {
        if (!field || typeof getComputedStyle !== "function") return;
        AutoGrow.observer?.observe(field);
        if (!field.offsetParent && field.offsetHeight === 0) return; // versteckt: beim Sichtbarwerden
        const style = getComputedStyle(field);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4 || 20;
        const extra = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
        const max = Number(field.dataset.autogrow) || 15;
        const min = Number(field.dataset.autogrowMin) || 2;
        field.style.height = "auto";
        const wanted = field.scrollHeight + (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
        const height = Math.max(min * line + extra, Math.min(wanted, max * line + extra));
        field.style.height = `${Math.ceil(height)}px`;
        field.style.overflowY = wanted > max * line + extra ? "auto" : "hidden";
    }

    static fitAll(root) {
        AutoGrow.install();
        root?.querySelectorAll?.("textarea[data-autogrow]").forEach(field => AutoGrow.fit(field));
    }
}
