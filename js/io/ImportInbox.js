import { ImportConstants } from "../constants/ImportConstants.js";
import { JobBoardConstants } from "../../shared/JobBoardConstants.js";
import { Toast } from "../views/windows/Toast.js";

/**
 * Nimmt Seiten vom Bookmarklet entgegen und reicht sie an den Import-Reiter des
 * geöffneten Editors weiter. Ist gerade kein Editor offen, wird ein neuer geöffnet
 * und die Seite dort zugestellt. Das Bookmarklet nutzt dasselbe App-Fenster für
 * jeden Import, die Daten landen also im bereits offenen Editor.
 */
export class ImportInbox {
    static #queue = [];
    static #subscriber = null;
    static #listening = false;
    static #received = false;
    // Seiten nacheinander zustellen (Hauptseite, dann Info-Seite der Firma)
    static #chain = Promise.resolve();

    /** Hört dauerhaft auf Nachrichten des Bookmarklets (einmal beim Start der App aufrufen). */
    static listen() {
        if (this.#listening) return;
        this.#listening = true;

        window.addEventListener("message", event => {
            const data = event.data;

            // Das Lesezeichen fragt, ob dies die App ist (so bleibt der Import im selben Tab).
            if (data?.type === ImportConstants.MESSAGE_PING) {
                const origin = event.origin && event.origin !== "null" ? event.origin : "*";
                event.source?.postMessage({ type: ImportConstants.MESSAGE_PONG }, origin);
                return;
            }

            if (data?.type !== ImportConstants.MESSAGE_TYPE) return;
            if (!event.source || event.source === window) return;

            // Zusatzseite (Info-Seite der Firma) darf ohne HTML kommen: Dann wird sie über den Server geholt.
            const optional = data.optional === true;
            if (typeof data.html !== "string" && !(optional && data.html === null)) return;

            ImportInbox.#received = true;
            ImportInbox.deliver({
                url: String(data.url || ""),
                html: data.html,
                optional,
                aboutExpected: data.aboutExpected === true,
                source: "bookmarklet",
                outdated: (Number(data.version) || 0) < ImportConstants.BOOKMARKLET_VERSION
            });
        });
    }

    /**
     * Stellt eine Seite zu. Ist kein Editor offen, wird ein neuer Editor geöffnet.
     * @param {{url: string, html: string|null, optional?: boolean, aboutExpected?: boolean, source?: string}} payload
     *        Seite; html ist null, wenn nur die URL bekannt ist. optional = Info-Seite der Firma,
     *        aboutExpected = das Bookmarklet liefert die Info-Seite selbst (kein Abruf über den Server),
     *        source = bookmarklet oder fallback (siehe ImportConstants.SOURCE_LABELS).
     */
    static deliver(payload) {
        try { window.focus(); } catch { /* Fokus kann der Browser verweigern */ }

        if (!/^#\/(new|edit\/)/.test(location.hash)) location.hash = "#/new";
        this.push(payload);
    }

    /**
     * Übergibt die Seite dem Import-Reiter. Ist er nicht (mehr) sichtbar, wartet sie,
     * bis sich ein Editor anmeldet.
     */
    static push(payload) {
        const subscriber = this.#subscriber;

        if (subscriber && subscriber.isAlive()) this.#chain = this.#chain.then(() => subscriber.listener(payload)).catch(error => console.error(error));
        else this.#queue.push(payload);
    }

    /**
     * Meldet den Import-Reiter an. Eine bereits wartende Seite wird nach dem
     * Aufbau des Editors zugestellt.
     * @param {(payload: {url: string, html: string|null}) => void} listener
     * @param {() => boolean} isAlive Gibt false zurück, sobald der Reiter nicht mehr angezeigt wird.
     */
    static subscribe(listener, isAlive = () => true) {
        this.#subscriber = { listener, isAlive };
        if (!this.#queue.length) return;

        const waiting = this.#queue;
        this.#queue = [];
        for (const payload of waiting) this.#chain = this.#chain.then(() => listener(payload)).catch(error => console.error(error));
    }

    /**
     * Für das neu geöffnete Fenster: meldet dem Bookmarklet "bereit" und ruft die URL über den
     * Server ab, falls innerhalb der Wartezeit keine Seite ankommt.
     * @param {string} fallbackUrl URL der Stellenanzeige.
     */
    static expectBookmarklet(fallbackUrl) {
        this.#received = false;
        window.opener?.postMessage({ type: ImportConstants.MESSAGE_READY }, "*");

        // Jobbörsen, die der Server nicht abrufen darf (z. B. LinkedIn): länger warten, dann ein Hinweis statt Abruf
        const board = JobBoardConstants.find(fallbackUrl);
        const forbidden = board?.serverFetch === false;
        setTimeout(() => {
            if (ImportInbox.#received) return;
            if (!forbidden) {
                ImportInbox.deliver({ url: fallbackUrl, html: null, source: "fallback" });
                return;
            }
            Toast.show(
                `Vom Lesezeichen ist keine Seite angekommen (${board.name}). Bitte das Lesezeichen "Stelle importieren" im Reiter Import neu in die Lesezeichen-Leiste ziehen (das alte löschen) und im Tab der Anzeige noch einmal anklicken.`,
                "error", ImportConstants.HINT_MS
            );
        }, forbidden ? ImportConstants.FALLBACK_DELAY_FORBIDDEN_MS : ImportConstants.FALLBACK_DELAY_MS);
    }

    /**
     * Neues App-Fenster vom Lesezeichen (Übergabe über den Server, ?importToken=...): Seite abholen und zustellen,
     * danach die Info-Seite der Firma, falls mitgeschickt.
     * @param {string} token Kennung aus der Adresse.
     */
    static async fromServer(token) {
        let data;
        try {
            const response = await fetch(`${ImportConstants.INBOX_PATH}?token=${encodeURIComponent(token)}`, { cache: "no-store" });
            data = await response.json();
            if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        } catch (error) {
            Toast.show(`Übernahme vom Lesezeichen fehlgeschlagen: ${error.message}`, "error", ImportConstants.HINT_MS);
            return;
        }
        const page = data.page;
        ImportInbox.#received = true;
        const aboutExpected = Boolean(page.aboutUrl && page.aboutHtml);
        const outdated = (Number(page.version) || 0) < ImportConstants.BOOKMARKLET_VERSION;
        ImportInbox.deliver({ url: page.url, html: page.html, aboutExpected, source: "bookmarklet", outdated });
        if (aboutExpected) ImportInbox.push({ url: page.aboutUrl, html: page.aboutHtml, optional: true, source: "bookmarklet" });
    }
}
