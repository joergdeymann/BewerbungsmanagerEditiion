// js/ui/OnceNotice.js
/**
 * Einmaliger Hinweis zum Wegklicken, im Aussehen wie der Hinweis zum Neustart (css/components/service-notice.css):
 * oben eingeblendet, "Verstanden" blendet ihn aus und er kommt in diesem Browser nicht wieder (localStorage
 * "bm-once-<id>"). Ohne Speicher (privates Fenster): nur für diese Sitzung.
 */
export class OnceNotice {
    static PREFIX = "bm-once-";
    static shown = new Set();

    static seen(id) {
        try {
            return localStorage.getItem(OnceNotice.PREFIX + id) === "1";
        } catch {
            return OnceNotice.shown.has(id);
        }
    }

    static flag(name) {
        try {
            return localStorage.getItem(OnceNotice.PREFIX + name) === "1";
        } catch {
            return OnceNotice.shown.has(name);
        }
    }

    static setFlag(name) {
        OnceNotice.shown.add(name);
        try {
            localStorage.setItem(OnceNotice.PREFIX + name, "1");
        } catch {
            // ohne Speicher: nur für diese Sitzung
        }
    }

    static remember(id) {
        OnceNotice.shown.add(id);
        try {
            localStorage.setItem(OnceNotice.PREFIX + id, "1");
        } catch {
            // ohne Speicher: nur für diese Sitzung
        }
    }

    /**
     * @param {string} id Kennung des Hinweises.
     * @param {{icon?: string, title?: string, text: string}} content Inhalt (Text, nicht HTML).
     * @returns {HTMLElement|null} Der Hinweis oder null, wenn er schon weggeklickt wurde.
     */
    static show(id, { icon = "💡", title = "", text }) {
        if (typeof document === "undefined" || OnceNotice.seen(id) || OnceNotice.shown.has(id)) return null;
        if (document.querySelector(`.once-notice[data-id="${CSS.escape(id)}"]`)) return null;
        const element = document.createElement("div");
        element.className = "service-notice once-notice";
        element.setAttribute("role", "status");
        element.dataset.id = id;
        const body = document.createElement("p");
        if (title) body.append(Object.assign(document.createElement("strong"), { textContent: title }), document.createElement("br"));
        body.append(document.createTextNode(text));
        const button = Object.assign(document.createElement("button"), { type: "button", textContent: "Verstanden" });
        button.onclick = () => {
            OnceNotice.remember(id);
            element.remove();
        };
        element.append(Object.assign(document.createElement("span"), { className: "service-notice__icon", textContent: icon, ariaHidden: "true" }), body, button);
        document.body.append(element);
        return element;
    }

    /**
     * Hinweis als Zeile im Kopf der App (wie "Neustart in 12 Minuten"): bleibt stehen, bis er weggeklickt wird -
     * auch nach dem Neuladen. Weggeklickt kommt er in diesem Browser nicht wieder.
     * @param {string} id Kennung des Hinweises.
     * @param {{icon?: string, text: string}} content Inhalt (Text, nicht HTML).
     * @returns {HTMLElement|null}
     */
    static showInHeader(id, { icon = "💡", text }) {
        if (typeof document === "undefined" || OnceNotice.seen(id)) return null;
        const header = document.querySelector(".app-header.main-header");
        if (!header || header.querySelector(`.once-line[data-id="${CSS.escape(id)}"]`)) return null;
        const line = document.createElement("div");
        // Beim ersten Mal als Warnung (gelb, wie der Neustart-Hinweis), danach dezent
        const first = !OnceNotice.flag(`${id}-shown`);
        if (first) OnceNotice.setFlag(`${id}-shown`);
        line.className = `service-countdown once-line${first ? " once-line--first" : ""}`;
        line.setAttribute("role", "status");
        line.dataset.id = id;
        const button = Object.assign(document.createElement("button"), { type: "button", className: "once-line__close", textContent: "✕" });
        button.title = "Hinweis ausblenden (kommt nicht wieder)";
        button.setAttribute("aria-label", "Hinweis ausblenden");
        button.onclick = event => {
            event.stopPropagation();
            OnceNotice.remember(id);
            line.remove();
        };
        line.append(
            Object.assign(document.createElement("span"), { className: "service-countdown__icon", textContent: icon, ariaHidden: "true" }),
            Object.assign(document.createElement("span"), { className: "service-countdown__text", textContent: text }),
            button
        );
        header.append(line);
        return line;
    }

    /** Hinweis ausblenden, ohne ihn als gelesen zu merken (z.B. beim Verlassen der Seite). */
    static hide(id) {
        if (typeof document === "undefined") return;
        document.querySelector(`.once-notice[data-id="${CSS.escape(id)}"]`)?.remove();
    }
}
