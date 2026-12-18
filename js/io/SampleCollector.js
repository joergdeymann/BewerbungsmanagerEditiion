import { Analyzer } from "../analysis/Analyzer.js";

/**
 * Beispielseiten für den Adminbereich (Verbesserungen): Übernimmt der Admin eine Anzeige einer Jobbörse, schickt die
 * App die gelesene Seite und das, was sie erkannt hat (Titel, Firma, Ort), an den Server. Nur wenn der Browser im
 * Adminbereich angemeldet ist und das Sammeln eingeschaltet ist - für alle anderen passiert nichts (eine Abfrage je
 * Sitzung, Antwort "nicht erlaubt"). Fehler stören den Import nie. Die Seite wird vorher bereinigt (clean), denn
 * der Server überträgt sie, wenn eingerichtet, in das private Testdaten-Repository.
 */
export class SampleCollector {
    static #enabled = null;

    // Teile der Seite, die zu dir gehören oder nichts mit der Anzeige zu tun haben (LinkedIn zeigt die Seite angemeldet)
    static REMOVE_SELECTORS = [
        "header", "nav", "aside", "footer", "noscript", "iframe", "form", "input", "textarea", "select", "button",
        "img", "picture", "svg", "video", "canvas",
        "[role=navigation]", "[role=banner]", "[role=complementary]", "[role=contentinfo]", "[role=dialog]",
        "[class*=global-nav]", "[id*=global-nav]", "[class*=premium]", "[class*=msg-overlay]", "[class*=artdeco-toast]",
        "[class*=notification]", "[class*=profile-card]", "[class*=feed-identity]", "[aria-label*=Premium]"
    ];
    // Schonend: nur, was nie zur Anzeige gehört
    static GENTLE_SELECTORS = ["noscript", "iframe", "input", "textarea", "select", "button", "img", "picture", "svg", "video", "canvas"];
    // Absätze mit Hinweisen zu deinem Profil / deiner Bewerbung
    static PERSONAL_TEXT = /mitbewerber|ihr profil und lebenslauf|profil passt|bewerber:innen abschneiden|ihre bewerbung wurde|sie haben sich beworben|du hast dich beworben|premium/i;
    static DROP_ATTRIBUTES = /^(?:style|src|srcset|data-.*|on.*)$/i;

    // Hinweise zu deinem Profil stehen in kurzen Absätzen - längere Bereiche (ganze Seite, Anzeige) nie entfernen
    static PERSONAL_MAX_CHARS = 300;
    // Anteil der importierten Zeilen, der nach dem Bereinigen noch in der Seite stehen muss
    static MIN_KEPT = 0.8;

    /**
     * Bereinigt die Seite vor dem Speichern und Übertragen ins Testdaten-Repository: nur der Inhalt der Anzeige,
     * ohne Navigation, Seitenleisten, Bilder, Formulare, Hinweise zu deinem Profil und ohne Skripte (außer den
     * Stellendaten). Klassen und Aufbau bleiben, damit die Erkennung an der Seite geprüft werden kann.
     * Fehlt danach Text der Anzeige (Portale verpacken die ganze Seite z.B. in eine Seitenleiste oder einen Dialog),
     * wird nur schonend bereinigt (Skripte, Bilder, Eingabefelder, Profil-Hinweise) - die Anzeige bleibt immer erhalten.
     * @param {string} html Gelesene Seite.
     * @param {string[]} [expectedLines] Beim Import gelesene Zeilen der Anzeige (zur Kontrolle).
     * @returns {string} Bereinigte Seite.
     */
    static clean(html, expectedLines = []) {
        if (typeof DOMParser === "undefined") return html;
        const strict = SampleCollector.cleanWith(html, true);
        return SampleCollector.keeps(strict, expectedLines) ? strict : SampleCollector.cleanWith(html, false);
    }

    static cleanWith(html, structural) {
        const doc = new DOMParser().parseFromString(String(html ?? ""), "text/html");
        doc.querySelectorAll("script").forEach(script => { if (script.type !== "application/ld+json") script.remove(); });
        doc.querySelectorAll("style, link, meta:not([charset])").forEach(element => element.remove());
        const selectors = structural ? SampleCollector.REMOVE_SELECTORS : SampleCollector.GENTLE_SELECTORS;
        for (const selector of selectors) {
            try {
                doc.querySelectorAll(selector).forEach(element => element.remove());
            } catch {
                // Selektor vom Browser nicht unterstützt
            }
        }
        doc.querySelectorAll("p, li, span, div, section, h1, h2, h3, h4, a").forEach(element => {
            if (!element.isConnected) return;
            const text = (element.textContent ?? "").trim();
            if (text.length > SampleCollector.PERSONAL_MAX_CHARS || !SampleCollector.PERSONAL_TEXT.test(text)) return;
            // nur der kleinste Bereich mit dem Hinweis, nie die Hülle drumherum
            if ([...element.children].some(child => SampleCollector.PERSONAL_TEXT.test(child.textContent ?? ""))) return;
            element.remove();
        });
        doc.querySelectorAll("*").forEach(element => {
            for (const attribute of [...element.attributes]) {
                if (SampleCollector.DROP_ATTRIBUTES.test(attribute.name)) element.removeAttribute(attribute.name);
            }
        });
        return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
    }

    /** Gelesene Zeilen für das Testdaten-Repository - ohne Hinweise zu deinem Profil. */
    static textLines(lines) {
        return (lines ?? []).map(line => String(line ?? "")).filter(line => line.trim() && !SampleCollector.PERSONAL_TEXT.test(line));
    }

    /** Stehen die beim Import gelesenen Zeilen (fast alle) noch in der bereinigten Seite? */
    static keeps(html, expectedLines) {
        const normalize = value => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
        const lines = (expectedLines ?? []).map(normalize).filter(line => line.length >= 25 && !SampleCollector.PERSONAL_TEXT.test(line)).slice(0, 60);
        if (!lines.length) return true;
        const doc = new DOMParser().parseFromString(html, "text/html");
        const text = normalize(`${doc.body?.textContent ?? ""} ${[...doc.querySelectorAll('script[type="application/ld+json"]')].map(script => script.textContent).join(" ")}`);
        const kept = lines.filter(line => text.includes(line)).length;
        return kept / lines.length >= SampleCollector.MIN_KEPT;
    }

    static enabled() {
        SampleCollector.#enabled ??= fetch("/api/admin/jobboard-samples/state", { cache: "no-store" })
            .then(response => (response.ok ? response.json() : null))
            .then(data => Boolean(data?.enabled))
            .catch(() => false);
        return SampleCollector.#enabled;
    }

    /**
     * @param {string} url Adresse der Anzeige.
     * @param {{board?: string, html?: string, text?: string, lines?: string[]}} result Ergebnis des UrlImporter.
     */
    static async collect(url, result) {
        try {
            if (!result?.board || !result.html) return;
            if (!(await SampleCollector.enabled())) return;
            const log = console.log;
            console.log = () => {};
            let analysed;
            try {
                // wie beim Import: mit den Stellendaten der Seite (Firma, Anschrift)
                analysed = new Analyzer().analyze(result.text ?? "", { facts: result.facts ? [result.facts] : [] });
            } finally {
                console.log = log;
            }
            const lines = result.lines ?? String(result.text ?? "").split("\n");
            const recognized = {
                title: analysed?.job?.title ?? "",
                company: analysed?.company?.name ?? "",
                city: analysed?.job?.workLocation?.city ?? analysed?.company?.location?.city ?? "",
                lines: result.lines?.length ?? 0
            };
            await fetch("/api/admin/jobboard-samples", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url, board: result.board, html: SampleCollector.clean(result.html, lines), text: SampleCollector.textLines(lines), recognized })
            });
            console.info(`[Import] Beispielseite für den Adminbereich gespeichert (${result.board}).`);
        } catch (error) {
            console.warn("[Import] Beispielseite nicht gespeichert:", error.message);
        }
    }
}
