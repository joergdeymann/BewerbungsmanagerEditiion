import { ImportConstants } from "../constants/ImportConstants.js";
import { snapshotPage } from "../../shared/PageSnapshot.js";

/**
 * Läuft als Bookmarklet im Tab der Stellenanzeige (darf keine Imports oder Klassen der App verwenden).
 * Bestätigt Cookie-Abfragen, klappt gekürzte Texte ("… mehr") auf, öffnet die App (oder nutzt das schon offene App-Fenster) und schickt das HTML der Seite dorthin.
 * Die Info-Seite der Firma lädt es danach in einem unsichtbaren Rahmen (mit der Anmeldung des Benutzers) und schickt sie als zweite Seite.
 * Wird als Quelltext in den Lesezeichen-Link eingebettet.
 * @param {{app: string, origin: string, type: string, ready: string, accept: string[]}} cfg
 */
async function bookmarkletMain(cfg, snapshot) {
    const clickLabels = (root, labels) => {
        root.querySelectorAll("button, a, summary, [role='button'], span[tabindex]").forEach(el => {
            const href = el.tagName === "A" ? (el.getAttribute("href") || "") : "";
            if (href && !/^(#|javascript:)/i.test(href)) return;

            const text = (el.innerText || el.textContent || el.getAttribute("aria-label") || "")
                .replace(/[….]+/g, "").replace(/\s+/g, " ").trim().toLowerCase();
            if (labels.includes(text)) el.click();
        });
    };

    clickLabels(document, cfg.accept);
    clickLabels(document, cfg.expand);

    // Info-Seite der Firma: Der Firmenname steht im Link der Anzeige. Die Seite liegt auf derselben
    // Domain wie die Anzeige und wird in einem unsichtbaren Rahmen mit der Anmeldung des Benutzers
    // geladen (keine Zugangsdaten nötig). Sie ist selbst keine Firmenseite? Dann gibt es eine.
    const slugRegex = new RegExp(cfg.companySlug, "i");
    const slugMatch = Array.from(document.querySelectorAll("a[href]")).map(a => a.href.match(slugRegex)).find(Boolean);
    const wantAbout = !!slugMatch && !slugRegex.test(location.href);
    const frameUrl = wantAbout ? location.origin + "/company/" + slugMatch[1] + cfg.aboutSuffix : "";
    const entryUrl = wantAbout ? cfg.companyBase + slugMatch[1] + cfg.aboutSuffix : "";

    const readFrame = () => new Promise(resolve => {
        const frame = document.createElement("iframe");
        frame.style.cssText = "position:fixed;left:-9999px;top:0;width:1200px;height:900px;border:0;";

        const done = html => { clearTimeout(timer); frame.remove(); resolve(html); };
        const timer = setTimeout(() => done(null), cfg.frameTimeout);

        // Nicht fest warten: sobald die Seite ihre Angaben zeigt (Website, Branche ...), aufklappen und lesen.
        // Spätestens nach frameWait wird gelesen, was da ist.
        frame.onload = () => {
            const started = Date.now();
            const check = () => {
                let doc = null;
                try { doc = frame.contentDocument; } catch (e) { done(null); return; }
                const text = ((doc && doc.body && (doc.body.innerText || doc.body.textContent)) || "").toLowerCase();
                const ready = cfg.aboutMarkers.some(marker => text.includes(marker));
                if (!ready && Date.now() - started < cfg.frameWait) { setTimeout(check, cfg.frameStep); return; }
                try {
                    clickLabels(doc, cfg.accept);
                    clickLabels(doc, cfg.expand);
                } catch (e) { /* Seite nicht bedienbar */ }
                setTimeout(() => {
                    try { done(snapshot(doc, { structure: true }).html); } catch (e) { done(null); }
                }, cfg.frameSettle);
            };
            check();
        };

        frame.src = frameUrl;
        document.body.appendChild(frame);
    });

    // Die App finden, damit alles in einem Tab bleibt. Reihenfolge:
    // 1. Das Fenster, das diese Seite geöffnet hat (window.opener), falls es die App ist (ping/pong).
    //    So bleibt es auch bei einem von Hand geöffneten App-Tab im selben Tab, wenn LinkedIn
    //    aus der App heraus geöffnet wurde.
    // 2. Ein Fenster mit dem festen Namen: window.open("", name) liefert ein vorhandenes Fenster
    //    zurück, ohne es neu zu laden. Ein neu angelegtes Fenster ist leer (about:blank, lesbar),
    //    ein vorhandenes App-Fenster gehört einer anderen Domain (Zugriff löst einen Fehler aus).
    // 3. Sonst öffnet sich ein neuer Tab mit der App.
    const ping = candidate => new Promise(resolve => {
        if (!candidate || candidate.closed) { resolve(false); return; }

        const onPong = event => {
            if (event.source !== candidate || event.origin !== cfg.origin) return;
            if (!event.data || event.data.type !== cfg.pong) return;
            finish(true);
        };
        const finish = answered => {
            clearTimeout(timer);
            window.removeEventListener("message", onPong);
            resolve(answered);
        };
        const timer = setTimeout(() => finish(false), cfg.pingWait);

        window.addEventListener("message", onPong);
        try { candidate.postMessage({ type: cfg.ping }, cfg.origin); } catch (e) { finish(false); }
    });

    let target = null;
    let existing = true;

    if (window.opener && await ping(window.opener)) {
        target = window.opener;
    } else {
        target = window.open("", cfg.windowName);
        if (!target) return;

        try { existing = target.location.href !== "about:blank"; } catch (e) { existing = true; }
    }

    const post = () => {
        clickLabels(document, cfg.expand);
        setTimeout(() => {
            target.postMessage(
                { type: cfg.type, version: cfg.version, url: location.href, html: snapshot(document, { structure: false }).html, aboutExpected: wantAbout },
                cfg.origin
            );

            // html null = Rahmen nicht lesbar: Die App holt die Seite dann über den Server.
            if (wantAbout) {
                readFrame().then(html => target.postMessage({ type: cfg.type, version: cfg.version, url: entryUrl, html, optional: true }, cfg.origin));
            }
        }, cfg.wait);
    };

    if (existing) {
        try { target.focus(); } catch (e) { /* Fokus kann der Browser verweigern */ }
        post();
        return;
    }

    // Altes Verfahren (Rückfall): App öffnen und auf "bereit" warten, dann die Seite per Nachricht schicken.
    const openAndWait = () => {
        const onReady = event => {
            if (event.source !== target || event.origin !== cfg.origin) return;
            if (!event.data || event.data.type !== cfg.ready) return;

            window.removeEventListener("message", onReady);
            post();
        };
        window.addEventListener("message", onReady);
        target.location.href = cfg.app + "?importUrl=" + encodeURIComponent(location.href);
    };

    // Neues App-Fenster: Manche Seiten (z. B. LinkedIn) trennen die Verbindung zu Fenstern, die sie öffnen -
    // eine Nachricht käme dann nie an. Deshalb die Seite (und die Info-Seite der Firma) als Formular direkt in
    // das neue Fenster schicken; der Server reicht sie an die App weiter (/api/import-inbox).
    try {
        target.document.title = "Bewerbungsmanager";
        target.document.body.innerHTML = '<p style="font:16px Arial,sans-serif;margin:40px;color:#1e293b">Die Stellenanzeige wird an den Bewerbungsmanager übergeben ...</p>';
    } catch (e) { /* Fenster nicht beschreibbar */ }

    // Info-Seite gleichzeitig laden, während die Anzeige aufgeklappt wird
    const aboutPromise = wantAbout ? readFrame() : Promise.resolve(null);
    clickLabels(document, cfg.expand);
    await new Promise(resolve => setTimeout(resolve, cfg.wait));
    const mainHtml = snapshot(document, { structure: false }).html;
    if (wantAbout) {
        try { target.document.body.innerHTML = '<p style="font:16px Arial,sans-serif;margin:40px;color:#1e293b">Die Stellenanzeige wird an den Bewerbungsmanager übergeben ...<br><small style="color:#64748b">Firmenangaben (Info-Seite) werden noch gelesen.</small></p>'; } catch (e) { /* Fenster nicht beschreibbar */ }
    }
    const aboutHtml = await aboutPromise;

    const form = document.createElement("form");
    form.method = "POST";
    form.action = cfg.origin + cfg.inboxPath;
    form.target = cfg.windowName;
    form.enctype = "application/x-www-form-urlencoded";
    form.style.display = "none";
    const field = (name, value) => {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.appendChild(input);
    };
    field("url", location.href);
    field("html", mainHtml);
    field("version", String(cfg.version));
    if (wantAbout && aboutHtml) {
        field("aboutUrl", entryUrl);
        field("aboutHtml", aboutHtml);
    }
    document.body.appendChild(form);
    try { form.submit(); } catch (e) { /* von der Seite gesperrt: Rückfall unten */ }
    form.remove();

    // Lässt die Seite das Formular nicht zu (Content-Security-Policy), bleibt das Fenster leer: altes Verfahren.
    setTimeout(() => {
        let blank = false;
        try { blank = target.location.href === "about:blank"; } catch (e) { blank = false; }
        if (blank) openAndWait();
    }, cfg.submitCheck);
}

export class BookmarkletBuilder {

    /** @returns {string} javascript:-Link für die Lesezeichen-Leiste. */
    href() {
        const config = {
            app: location.origin + location.pathname,
            origin: location.origin,
            type: ImportConstants.MESSAGE_TYPE,
            ready: ImportConstants.MESSAGE_READY,
            ping: ImportConstants.MESSAGE_PING,
            pong: ImportConstants.MESSAGE_PONG,
            pingWait: ImportConstants.PING_WAIT_MS,
            version: ImportConstants.BOOKMARKLET_VERSION,
            accept: ImportConstants.COOKIE_ACCEPT_LABELS,
            expand: ImportConstants.EXPAND_LABELS,
            wait: ImportConstants.EXPAND_WAIT_MS,
            windowName: ImportConstants.WINDOW_NAME,
            companySlug: ImportConstants.COMPANY_SLUG_REGEX.source,
            companyBase: ImportConstants.COMPANY_URL_BASE,
            aboutSuffix: ImportConstants.COMPANY_ABOUT_SUFFIX,
            frameWait: ImportConstants.FRAME_WAIT_MS,
            frameStep: ImportConstants.FRAME_STEP_MS,
            frameSettle: ImportConstants.FRAME_SETTLE_MS,
            aboutMarkers: ImportConstants.ABOUT_READY_MARKERS,
            frameTimeout: ImportConstants.FRAME_TIMEOUT_MS,
            inboxPath: ImportConstants.INBOX_PATH,
            submitCheck: ImportConstants.SUBMIT_CHECK_MS
        };
        // Die Seite wird vor dem Senden gesäubert (ohne versteckte Daten, Skripte, Navigation), siehe shared/PageSnapshot.js.
        const code = `(${bookmarkletMain.toString()})(${JSON.stringify(config)},${snapshotPage.toString()});void 0;`;
        return "javascript:" + encodeURIComponent(code);
    }
}
