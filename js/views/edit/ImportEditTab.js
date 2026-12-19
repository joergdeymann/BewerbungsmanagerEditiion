import { AiApi } from "../../api/AiApi.js";
import { AiFieldFill } from "../../ui/edit/AiFieldFill.js";
import { ProfileStore } from "../../store/ProfileStore.js";
import { ImportSource } from "../../utils/ImportSource.js";
import { BaseEditTab } from "./BaseEditTab.js";
import { ImportEditTemplate } from "../../templates/edit/ImportEditTemplate.js";
import { ImportedTextModel } from "../../models/ImportedTextModel.js";
import { Toast } from "../windows/Toast.js";
import { UrlPrompt } from "../windows/UrlPrompt.js";
import { UrlImporter } from "../../api/UrlImporter.js";
import { Analyzer } from "../../analysis/Analyzer.js";
import { ImportInbox } from "../../io/ImportInbox.js";
import { ImportStatus } from "../../ui/edit/ImportStatus.js";
import { CompanySubpages } from "../../io/CompanySubpages.js";
import { ContactImageMatcher } from "../../io/ContactImageMatcher.js";
import { ReferenceModel } from "../../models/ReferenceModel.js";
import { ImportConstants } from "../../constants/ImportConstants.js";
import { BrowserConstants } from "../../../shared/BrowserConstants.js";
import { JobBoardConstants } from "../../../shared/JobBoardConstants.js";
import { SampleCollector } from "../../io/SampleCollector.js";

export class ImportEditTab extends BaseEditTab {
    static outdatedShown = false;


    render() {
        return new ImportEditTemplate().render();
    }

    init(application, applyAnalysisToAllTabs) {
        this.application = application;
        this.applyAnalysisToAllTabs = applyAnalysisToAllTabs;
        this.analyzer = new Analyzer();
        this.urlPrompt = new UrlPrompt();
        this.urlImporter = new UrlImporter();

        this.selectedId = null;
        this.lastCommittedText = "";
        this.loading = new Set();
        this.status = new ImportStatus();
        this.sideWait = null;

        const input = this.root.querySelector("#originalText");

        this.root.querySelector("#clearOriginalText").onclick = () => {
            this.set("originalText", "");
            this.selectedId = null;
            this.lastCommittedText = "";
            this.renderHistory();
        };

        input.onblur = () => this.commitIfChanged();
        this.root.querySelector("#fetchUrl").onclick = () => this.fetchFromUrl();
        this.root.querySelector("#openLinkedIn").onclick = () => this.openLinkedIn();
        this.initAiFill();

        const search = this.root.querySelector("#importHistorySearch");
        if (search) search.oninput = () => {
            this.searchTerm = search.value;
            this.expandedHits = new Set();
            this.renderHistory();
        };

        this.renderHistory();
        ImportInbox.subscribe(payload => this.importFromPayload(payload), () => this.root.isConnected);
    }

    commitIfChanged() {
        const text = this.get("originalText").trim();
        if (!text || text === this.lastCommittedText) return;

        if (this.selectedId) {
            const entry = this.application.importedRawData.find(item => item.id === this.selectedId);
            if (entry) entry.content = text;

            this.lastCommittedText = text;
            this.renderHistory();
            this.runCombinedAnalysis();
            Toast.show('Änderung automatisch übernommen (siehe "Übernommene Texte" unten).', "success");
            return;
        }

        this.addHistoryEntry(text);
        this.set("originalText", "");
        this.lastCommittedText = "";

        Toast.show(
            `Text automatisch übernommen (${this.entryCountLabel()} insgesamt im Bereich "Übernommene Texte" unten).`,
            "success"
        );
    }

    async fetchFromUrl() {
        const url = await this.urlPrompt.show();
        if (!url) return;

        await this.importPage(url, () => this.urlImporter.fetch(url), false, true, "dialog");
    }

    /**
     * Übernimmt eine Seite vom Bookmarklet (mit HTML) oder, ohne HTML,
     * per Abruf der URL über den Server.
     * @param {{url: string, html: string|null, optional?: boolean, aboutExpected?: boolean, source?: string}} payload
     *        optional = Info-Seite der Firma vom Bookmarklet (html null: über den Server holen);
     *        aboutExpected = das Bookmarklet liefert die Info-Seite, ein Abruf über den Server entfällt;
     *        source = bookmarklet oder fallback (automatischer Abruf, weil nichts vom Lesezeichen ankam).
     */
    async importFromPayload({ url, html, optional = false, aboutExpected = false, source = "bookmarklet", outdated = false }) {
        console.info(`[Import] ${ImportConstants.SOURCE_LABELS[source] ?? source}: ${url}${html ? " (mit HTML)" : " (Abruf über den Server)"}`);
        document.querySelector('[data-section="import"]')?.click();

        if (outdated && !ImportEditTab.outdatedShown) {
            ImportEditTab.outdatedShown = true;
            Toast.show(
                'Das Lesezeichen "Stelle importieren" ist veraltet. Ziehe den Link aus diesem Reiter neu in die Lesezeichen-Leiste und lösche das alte: Das neue nutzt immer denselben Tab.',
                "info", BrowserConstants.HINT_DURATION_MS
            );
        }

        // Eine schon übernommene Seite wird nie ein zweites Mal abgerufen.
        if (!optional && this.hasEntry(url)) {
            console.info(`[Import] Übersprungen, Seite ist bereits übernommen: ${url}`);
            Toast.show("Diese Seite ist bereits unter \"Übernommene Texte\" vorhanden.", "info");
            return;
        }

        if (optional) {
            await this.importCompanyPayload(url, html);
            return;
        }

        const load = () => this.urlImporter.load(url, html);
        const reason = await this.importPage(url, load, false, !aboutExpected, source);

        // Das Lesezeichen liest die Info-Seite noch im LinkedIn-Tab: bis sie ankommt, ist das die Nebenseite im Laden.
        if (aboutExpected && !reason && !this.hasAboutEntry()) this.expectSide();
    }

    /**
     * Öffnet LinkedIn in einem benannten Tab, der mit der App verbunden bleibt. Das Lesezeichen
     * findet dadurch die App wieder, auch wenn sie von Hand geöffnet wurde. Ist dieser Tab schon
     * offen, wird er nur nach vorn geholt (die Seite bleibt, wie sie ist).
     */
    openLinkedIn() {
        const tab = window.open("", ImportConstants.LINKEDIN_WINDOW_NAME);
        if (!tab) {
            Toast.show("Der Browser hat das neue Fenster blockiert. Erlaube Pop-ups für diese Seite.", "error");
            return;
        }

        let existing = true;
        try { existing = tab.location.href !== "about:blank"; } catch { existing = true; }

        if (existing) {
            try { tab.focus(); } catch { /* der Browser darf den Fokus verweigern */ }
            return;
        }
        tab.location.href = ImportConstants.LINKEDIN_URL;
    }

    /** @returns {boolean} true, wenn schon ein Eintrag mit dieser Adresse vorhanden ist. */
    hasEntry(url) {
        return !!url && this.application.importedRawData.some(entry => entry.url === url);
    }

    /**
     * Info-Seite der Firma vom Bookmarklet: mit HTML (aus dem Browser des Benutzers) wird sie
     * direkt übernommen; ohne HTML oder wenn sie nichts liefert, ruft die App sie über den Server ab.
     * @param {string} url Adresse der Info-Seite.
     * @param {string|null} html HTML aus dem Rahmen des Bookmarklets.
     */
    async importCompanyPayload(url, html) {
        try {
            if (this.hasEntry(url)) return;

            const imported = html ? !await this.importPage(url, async () => this.urlImporter.fromHtml(html, url), true) : false;

            if (!imported) {
                const home = url.endsWith(ImportConstants.COMPANY_ABOUT_SUFFIX)
                    ? url.slice(0, -ImportConstants.COMPANY_ABOUT_SUFFIX.length) + ImportConstants.COMPANY_HOME_SUFFIX
                    : "";
                await this.loadCompanyPage(url, home);
            }
        } finally {
            this.releaseSide(true);
        }

        await this.loadWebsite();
    }

    /**
     * Wartet die App auf die Info-Seite vom Lesezeichen, zeigt der Kopfbereich "Nebenseite wird geladen".
     * Kommt sie nicht an (Tab geschlossen), endet die Anzeige nach der Wartezeit des Lesezeichens.
     */
    expectSide() {
        if (this.sideWait) return;

        this.status.begin("side");
        this.sideWait = setTimeout(
            () => this.releaseSide(false),
            ImportConstants.FRAME_TIMEOUT_MS + ImportConstants.SIDE_WAIT_EXTRA_MS
        );
        this.sideWait.unref?.();
    }

    /**
     * Beendet das Warten auf die Info-Seite.
     * @param {boolean} ok false, wenn sie nicht angekommen ist.
     */
    releaseSide(ok) {
        if (!this.sideWait) return;

        clearTimeout(this.sideWait);
        this.sideWait = null;
        this.status.end("side", ok);
    }

    /** @returns {boolean} true, wenn schon eine Info-Seite der Firma übernommen ist. */
    hasAboutEntry() {
        return this.application.importedRawData.some(entry => entry.url?.endsWith(ImportConstants.COMPANY_ABOUT_SUFFIX));
    }

    /**
     * Übernimmt eine Seite als Eintrag. Enthält sie einen Firmenlink, wird danach die Info-Seite
     * der Firma über den Server abgerufen und als weiterer Eintrag übernommen.
     * @param {string} url Adresse der Seite.
     * @param {() => Promise<object>} load Liefert das Ergebnis des UrlImporter.
     * @param {boolean} [optional] true für die Info-Seite der Firma: Fehler sind nur ein Hinweis.
     * @param {boolean} [fetchCompany] false, wenn die Info-Seite anders geliefert wird (Bookmarklet).
     * @param {string} [source] Woher der Abruf stammt (ImportConstants.SOURCE_LABELS), für die Fehlermeldung.
     * @param {"main"|"side"|"company"} [kind] Seitenart (ImportConstants.PAGE): Hauptseite, Nebenseite
     *        (z. B. Info-Seite) oder Firmenseite; bestimmt Anzeige im Kopfbereich und Meldungen.
     * @param {string} [detail] Unterseite der Firmenseite, z. B. "Kontakt" (nur Anzeige und Meldungen).
     * @returns {Promise<string>} "" bei Erfolg, sonst der Grund, warum die Seite nicht übernommen wurde.
     */
    async importPage(url, load, optional = false, fetchCompany = true, source = "", kind = optional ? "side" : "main", detail = "") {
        if (this.loading.has(url)) {
            console.info(`[Import] Seite wird bereits geladen, doppelter Abruf übersprungen: ${url}`);
            return "Die Seite wird bereits geladen";
        }
        this.loading.add(url);
        this.notifyBusy();

        const button = this.root.querySelector("#fetchUrl");
        button.disabled = true;
        // Der Link der Stellenanzeige steht von Anfang an fest: die erste Hauptseite, nie überschrieben.
        if (kind === "main" && !this.application.job.url) this.application.job.url = url;

        button.textContent = detail ? `Firmenseite (${detail}) wird abgerufen...` : ImportConstants.PAGE[kind].busy;

        try {
            const result = await this.loadWithStatus(kind, load, detail);
            this.logImport(result);

            const reason = this.rejectReason(result, optional, kind === "company");
            if (reason) {
                if (!optional) Toast.show(`Seite nicht übernommen: ${reason}.`, "error");
                return reason;
            }

            this.addHistoryEntry(result.text, url, kind === "company", result.facts ?? null);
            // Admin: Anzeige einer Jobbörse als Beispielseite sammeln (Adminbereich → Verbesserungen), im Hintergrund
            if (kind === "main") SampleCollector.collect(url, result);
            // Anzeige verlinkt ein Bewerbermanagement-System ("Bewerben" auf der Firmenseite): Karriereportal
            if (kind === "main") this.noteCareerPortal((result.links ?? []).filter(link => JobBoardConstants.find(link.href)?.kind === "ats"), url);
            // Karriereseite (z.B. Personio) ohne Link zur Firma: gefundene Website übernehmen, Portal merken
            if (kind === "main") this.noteCompanyWebsite(result, url);
            Toast.show(detail ? `Firmenseite (${detail}) übernommen (weiterer Eintrag unter "Übernommene Texte").` : ImportConstants.PAGE[kind].done, "success");

            // Reihenfolge: Hauptseite, Nebenseite(n) auf LinkedIn, zuletzt die Firmenseite (nacheinander).
            if (!optional && fetchCompany) {
                await this.loadCompanyPage(result.companyAboutUrl, result.companyUrl);
                await this.loadWebsite();
            }
            if (kind === "main") await this.fillMissingZip();
            return "";
        } catch (error) {
            console.error(error);
            if (!optional) {
                const origin = source ? ` (${ImportConstants.SOURCE_LABELS[source] ?? source})` : "";
                Toast.show(`Fehler beim Abrufen der URL${origin}: ${error.message}`, "error");
            }
            return error.message;
        } finally {
            this.loading.delete(url);
            this.notifyBusy();
            button.disabled = false;
            button.textContent = "Webadresse der Stellenanzeige";
        }
    }

    /**
     * Knopf "Fehlende Felder mit KI ergänzen": sichtbar, wenn der Betreiber die KI-Ergänzung eingerichtet hat und
     * der Benutzer angemeldet ist (AiApi.status: fillAvailable, loggedIn).
     */
    async initAiFill() {
        const button = this.root.querySelector("#aiFillFields");
        const note = this.root.querySelector("#aiFillNote");
        if (!button) return;
        let status = null;
        try {
            status = await AiApi.status();
        } catch {
            return;
        }
        if (!status?.fillAvailable) return;
        this.aiFillStatus = status;
        if (status.fillBlocked) {
            // Gesperrt (Adminbereich → KI): Knopf nicht anbieten, kurzer Hinweis
            if (note) {
                note.hidden = false;
                note.textContent = `KI-Ergänzung: Für dein Konto ist sie gesperrt. ${status.fillBlockedReason ?? ""} Bei Fragen bitte an den Betreiber wenden.`.replace(/\s+/g, " ");
            }
            return;
        }
        button.hidden = false;
        button.onclick = () => this.aiFill(button);
        this.updateAiFill();
    }

    /** Knopf und Hinweis nach Stand: schon ergänzt (je Bewerbung einmal, außer Admin), frei heute, angemeldet. */
    updateAiFill() {
        const status = this.aiFillStatus;
        const button = this.root.querySelector("#aiFillFields");
        const note = this.root.querySelector("#aiFillNote");
        if (!status || !button) return;
        const done = Boolean(this.application.aiFilledAt) && !status.fillAdmin;
        // Ohne freie Ergänzungen heute nicht erneut anbieten (wiederholte Ablehnungen sperren sonst das Konto)
        const empty = !status.fillAdmin && status.loggedIn && status.fillLeft === 0;
        button.disabled = done || empty || Boolean(status.fillBlocked);
        button.title = done ? "Diese Bewerbung wurde schon einmal mit KI ergänzt - je Bewerbung geht das nur einmal." : "Felder, die die Erkennung nicht gefunden hat, aus den übernommenen Texten ergänzen";
        if (!note) return;
        note.hidden = false;
        if (!status.loggedIn) {
            note.textContent = "KI-Ergänzung: Bitte anmelden, um fehlende Felder mit KI zu ergänzen.";
            return;
        }
        const left = status.fillAdmin ? "Als Admin ohne Grenze." : `Je Bewerbung einmal, heute noch ${status.fillLeft} frei.`;
        if (status.fillBlocked) {
            note.textContent = `KI-Ergänzung: Für dein Konto ist sie gesperrt. ${status.fillBlockedReason ?? ""}`.trim();
            return;
        }
        note.textContent = done
            ? "KI-Ergänzung: Diese Bewerbung wurde schon mit KI ergänzt (je Bewerbung einmal)."
            : empty ? "KI-Ergänzung: Für heute sind deine Ergänzungen aufgebraucht - morgen geht es wieder."
            : `KI-Ergänzung: ${status.fillProvider} liest die übernommenen Texte (ohne deine eigenen Angaben) und füllt nur leere Felder - bitte prüfen. ${left} Die Anzeige wird ohne Bezug zu dir zur Verbesserung der Erkennung gespeichert (abschaltbar unter Einstellungen → KI & Anschreiben).`;
    }

    async aiFill(button) {
        if (!this.aiFillStatus?.loggedIn) {
            Toast.show("Bitte zuerst anmelden (Einstellungen → Konto).", "info");
            return;
        }
        if (this.loading.size) {
            Toast.show("Bitte warten, bis die Seiten geladen sind.", "info");
            return;
        }
        const missing = AiFieldFill.missing(this.application);
        if (!missing.length) {
            Toast.show("Es fehlen keine Felder, die die KI ergänzen könnte.", "info");
            return;
        }
        let profile = {};
        try {
            profile = (await new ProfileStore().get())?.data ?? {};
        } catch {
            // ohne eigene Angaben: nichts zu entfernen
        }
        const text = AiFieldFill.text(this.application, profile);
        if (!text.trim()) {
            Toast.show("Erst eine Anzeige übernehmen - die KI liest die übernommenen Texte.", "info");
            return;
        }
        if (this.application.aiFilledAt && !this.aiFillStatus?.fillAdmin) {
            Toast.show("Diese Bewerbung wurde schon einmal mit KI ergänzt - je Bewerbung geht das nur einmal.", "info");
            return;
        }
        if (!this.application.aiFillKey) this.application.aiFillKey = crypto.randomUUID();
        const label = button.textContent;
        button.disabled = true;
        button.textContent = "KI liest die Anzeige ...";
        try {
            const main = (this.application.importedRawData ?? []).find(entry => !entry.supplement && entry.url) ?? null;
            const result = await AiApi.fillFields({
                text,
                fields: missing,
                url: main?.url ?? "",
                board: main?.url ? (JobBoardConstants.find(main.url)?.id ?? "") : "",
                share: profile.aiShareSamples !== false,
                appId: this.application.aiFillKey
            });
            this.application.aiFilledAt = new Date().toISOString();
            const filled = AiFieldFill.apply(this.application, result.values);
            if (this.aiFillStatus && result.left !== null && result.left !== undefined) this.aiFillStatus.fillLeft = result.left;
            if (!filled.length) {
                Toast.show("Die KI hat in den Texten keine weiteren Angaben gefunden.", "info");
                return;
            }
            this.applyAnalysisToAllTabs?.(null, "refresh");
            Toast.show(`Von der KI ergänzt (bitte prüfen): ${filled.join(", ")}`, "success", 8000);
        } catch (error) {
            // Stand übernehmen, damit nicht erneut geklickt wird: schon ergänzt / Grenze / gesperrt
            if (error.status === 409) this.application.aiFilledAt = this.application.aiFilledAt || new Date().toISOString();
            if (error.status === 429 && this.aiFillStatus) this.aiFillStatus.fillLeft = 0;
            if (error.status === 403 && this.aiFillStatus) {
                this.aiFillStatus.fillBlocked = true;
                this.aiFillStatus.fillBlockedReason = "";
            }
            Toast.show(error.message || "Die KI-Ergänzung hat nicht geklappt.", "error", 10000);
        } finally {
            button.disabled = false;
            button.textContent = label;
            this.updateAiFill();
        }
    }

    /**
     * Während eine Seite geladen wird, sind Speichern, Abbrechen und "Text löschen" gesperrt (EditView hört auf
     * das Ereignis "bm-import-busy").
     */
    notifyBusy() {
        const busy = this.loading.size > 0;
        const clear = this.root?.querySelector?.("#clearOriginalText");
        if (clear) clear.disabled = busy;
        if (typeof document !== "undefined" && typeof document.dispatchEvent === "function" && typeof CustomEvent === "function") {
            document.dispatchEvent(new CustomEvent("bm-import-busy", { detail: { busy } }));
        }
    }

    /**
     * Grund, eine abgerufene Seite nicht zu übernehmen: Cookie-Abfrage/Anmeldung statt Inhalt,
     * bei der Info-Seite außerdem zu wenig Text.
     * @param {{blocked: boolean, text: string}} result Ergebnis des UrlImporter.
     * @param {boolean} optional true für die Info-Seite der Firma.
     * @param {boolean} [company] Seite der Firmen-Website (darf kürzer sein, z. B. Kontakt, Impressum).
     * @returns {string} Grund oder "".
     */
    rejectReason(result, optional, company = false) {
        if (result.blocked) return "Die Seite zeigt eine Cookie-Abfrage oder Anmeldung statt des Inhalts";

        const minimum = company ? ImportConstants.MIN_COMPANY_PAGE_CHARS : ImportConstants.MIN_OPTIONAL_CHARS;
        if (optional && result.text.length < minimum) return "Die Seite lieferte kaum Text";

        return "";
    }

    /**
     * Ruft die Info-Seite der Firma über den Server ab (wie curl) und übernimmt sie als weiteren
     * Eintrag. Ist sie gesperrt, wird die Hauptseite der Firma versucht. Ist eine der Seiten schon
     * vorhanden, passiert nichts.
     * @param {string} aboutUrl Adresse der Info-Seite ("" ohne Firmenlink).
     * @param {string} companyUrl Adresse der Hauptseite der Firma.
     */
    async loadCompanyPage(aboutUrl, companyUrl) {
        // Seiten von Jobbörsen (LinkedIn-Info-Seite) holt nur das Lesezeichen, nicht der Server
        const urls = [aboutUrl, companyUrl].filter(Boolean).filter(url => JobBoardConstants.serverFetchAllowed(url));
        if (!urls.length) return;
        if (urls.some(url => this.hasEntry(url))) return;

        const reasons = [];
        for (const url of urls) {
            const reason = await this.importPage(url, () => this.urlImporter.fetch(url), true, false, "company");
            if (!reason) return;

            reasons.push(reason);
        }

        this.showCompanyPageHint(urls[0], reasons[0]);
    }

    /**
     * Führt einen Abruf aus und zeigt im Kopfbereich, welche Seite gerade geladen wird.
     * @param {"main"|"side"|"company"} kind Seitenart (ImportConstants.PAGE).
     * @param {() => Promise<object>} load Liefert das Ergebnis des UrlImporter.
     * @param {string} [detail] Unterseite der Firmenseite, z. B. "Kontakt".
     * @returns {Promise<object>} Ergebnis von load.
     */
    async loadWithStatus(kind, load, detail = "") {
        let ok = false;
        this.status.begin(kind, detail);

        try {
            const result = await load();
            ok = true;
            return result;
        } finally {
            this.status.end(kind, ok, detail);
        }
    }

    /**
     * Webadresse der Firma (die Firmenseite selbst, nicht LinkedIn) aus den erfassten Firmendaten.
     * @returns {string} Adresse mit https://, "" ohne Angabe oder für LinkedIn-Adressen.
     */
    websiteUrl() {
        const raw = String(this.application.company?.website ?? "").trim();
        if (!raw) return "";

        try {
            const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).href;
            // Eine Jobbörse (z. B. LinkedIn-Firmenseite) ist nicht die Website der Firma
            return JobBoardConstants.find(url)?.kind === "board" ? "" : url;
        } catch {
            return "";
        }
    }

    /**
     * Lädt immer die Firmenseite (Website der Firma) über den Server und übernimmt sie als weiteren
     * Eintrag, danach deren Unterseiten Kontakt, Karriere und zuletzt Impressum (soweit verlinkt).
     * Die Seiten ergänzen nur: leere Felder werden gefüllt, Neues angefügt (AnalysisController.supplement).
     * Ohne bekannte Webadresse oder bei bereits übernommener Seite passiert nichts; ein Fehler ist nur ein Hinweis.
     */
    async loadWebsite() {
        const url = this.websiteUrl();
        if (!url) {
            console.info("[Import] Firmenseite: keine Webadresse bekannt, übersprungen.");
            return;
        }
        if (this.hasEntry(url) || this.loading.has(url)) return;

        let page = null;
        const reason = await this.importPage(url, async () => (page = await this.urlImporter.fetch(url)), true, false, "website", "company");
        if (reason) {
            console.warn(`Firmenseite nicht übernommen (${url}): ${reason}`);
            Toast.show(`Firmenseite nicht übernommen: ${reason}.`, "info", BrowserConstants.HINT_DURATION_MS);
            return;
        }

        const images = [...(page?.images ?? [])];
        await this.loadSubpages(page, url, images);

        // Erst jetzt sind alle Ansprechpartner der Firmenseiten bekannt.
        this.assignContactImages(images);
    }

    /**
     * Lädt die Unterseiten der Firmenseite nacheinander (Reihenfolge: ImportConstants.SUBPAGES,
     * Impressum zuletzt). Nicht erreichbare Seiten werden in einem Hinweis zusammengefasst.
     * @param {{links?: object[], url?: string}} page Ergebnis der Firmenseite.
     * @param {string} fallbackUrl Adresse der Firmenseite, falls das Ergebnis keine nennt.
     * @param {object[]} [images] Sammelliste für die Bilder der übernommenen Unterseiten.
     */
    async loadSubpages(page, fallbackUrl, images = []) {
        const failed = [];
        this.noteCareerPortal(page?.links, page?.url || fallbackUrl);

        // Unterseiten auch aus Kopf und Fuß der Seite (Impressum steht meist im Fuß)
        const links = [...(page?.links ?? []), ...(page?.siteLinks ?? []).filter(link => !(page?.links ?? []).some(own => own.href === link.href))];
        for (const sub of CompanySubpages.find(links, page?.url || fallbackUrl)) {
            if (this.hasEntry(sub.url) || this.loading.has(sub.url)) continue;

            // E-Mail, die erst das Impressum liefert, ist nur ein letzter Ausweg (Hinweis: besser über das Portal)
            const emailBefore = String(this.application.company?.email ?? "");
            let loaded = null;
            const reason = await this.importPage(sub.url, async () => (loaded = await this.urlImporter.fetch(sub.url)), true, false, "website", "company", sub.label);
            if (!reason) images.push(...(loaded?.images ?? []));
            if (!reason && sub.key === "imprint" && !emailBefore && this.application.company?.email) {
                this.application.company.emailFromImprint = true;
            }
            if (!reason && sub.key === "career") this.noteCareerPortal(loaded?.links, sub.url);
            if (reason) {
                console.warn(`Firmenseite (${sub.label}) nicht übernommen (${sub.url}): ${reason}`);
                failed.push(`${sub.label} (${reason})`);
            }
        }

        if (failed.length) {
            Toast.show(`Nicht übernommen: ${failed.join(", ")}.`, "info", BrowserConstants.HINT_DURATION_MS);
        }
    }

    /**
     * Firma oder Arbeitsort mit Ort, aber ohne Postleitzahl (Deutschland): PLZ über die Schnittstelle OpenPLZ
     * (/api/geo/zip) nachschlagen - übernommen nur, wenn sie eindeutig ist (mit Straße genauer).
     */
    async fillMissingZip() {
        const targets = [[this.application.company?.address, "Firma"], [this.application.job?.workLocation, "Arbeitsort"]];
        const filled = [];
        for (const [address, label] of targets) {
            const data = address?.data;
            if (!data?.city || data.zip) continue;
            if (data.country && !/^(?:deutschland|germany|d|de)$/i.test(String(data.country).trim())) continue;
            const ask = async street => {
                const params = new URLSearchParams({ city: data.city });
                if (street) params.set("street", street);
                const response = await fetch(`/api/geo/zip?${params}`, { cache: "no-store" });
                return response.ok ? (await response.json()).zip ?? "" : "";
            };
            try {
                const zip = (data.street ? await ask(`${data.street} ${data.houseNumber ?? ""}`.trim()) : "") || await ask("");
                if (!zip) continue;
                address.data = { ...data, zip };
                filled.push(`${label}: ${zip} ${data.city}`);
            } catch {
                // ohne Verbindung bleibt die PLZ leer
            }
        }
        if (!filled.length) return;
        this.applyAnalysisToAllTabs?.(null, "refresh");
        Toast.show(`Postleitzahl ergänzt (OpenPLZ): ${filled.join(", ")}`, "info");
    }

    /**
     * Karriereportal der Firma merken (CompanySubpages.careerPortal): Link zu einem Bewerbermanagement-System oder die
     * Karriereseite. Ein schon eingetragenes Portal bleibt.
     * @param {object[]} [links] Links der Seite.
     * @param {string} pageUrl Adresse der Seite.
     */
    noteCareerPortal(links, pageUrl) {
        const company = this.application.company;
        if (!company || company.careerUrl) return;
        const portal = CompanySubpages.careerPortal(links ?? [], pageUrl);
        if (!portal) return;
        company.careerUrl = portal;
        console.info(`[Import] Karriereportal gefunden: ${portal}`);
        // Feld im Reiter Firma gleich mitsetzen (Speichern liest die Felder), ohne alle Reiter neu zu laden
        const field = this.root?.querySelector?.("#careerUrl");
        if (field && !field.value) field.value = portal;
    }

    /**
     * Website der Firma aus dem Import (PersonioFeed: www.<firma>.de, geprüft): ersetzt eine leere Website oder die
     * Adresse der Karriereseite (Bewerbermanagement-System ist nicht die Website der Firma). Die Karriereseite wird
     * als Karriereportal gemerkt. Danach lädt loadWebsite() dort Impressum, Kontakt und Karriere.
     */
    noteCompanyWebsite(result, url) {
        const company = this.application.company;
        if (!company) return;
        if (JobBoardConstants.find(url)?.kind === "ats" && !company.careerUrl) {
            try {
                company.careerUrl = new URL(url).origin;
            } catch {
                // keine gültige Adresse
            }
            const career = this.root?.querySelector?.("#careerUrl");
            if (career && !career.value) career.value = company.careerUrl;
        }
        if (!result?.companyWebsite) return;
        this.preferredWebsite = result.companyWebsite;
        this.keepCompanyWebsite();
    }

    /** Gefundene Website bleibt, auch wenn eine neue Auswertung die Adresse der Karriereseite einträgt. */
    keepCompanyWebsite() {
        const company = this.application.company;
        if (!company || !this.preferredWebsite) return;
        const current = String(company.website ?? "").trim();
        const currentIsPortal = current && JobBoardConstants.find(/^https?:\/\//i.test(current) ? current : `https://${current}`);
        if (current && !currentIsPortal) return;
        company.website = this.preferredWebsite;
        const field = this.root?.querySelector?.("#website");
        if (field) field.value = company.website;
        console.info(`[Import] Website der Firma: ${company.website}`);
    }

    /**
     * Sucht in den Bildern der Firmenseiten Fotos der Ansprechpartner. Gefundene Bilder werden nur
     * übernommen, wenn der Ansprechpartner noch kein Bild hat (ContactModel.img), und zusätzlich als Quelle
     * (references) abgelegt.
     * @param {{src: string, alt: string, title: string, context: string}[]} images Bilder der Seiten.
     */
    assignContactImages(images) {
        if (!images.length) return;

        const matches = ContactImageMatcher.match(this.application.contacts, images);
        if (!matches.length) return;

        const names = matches.map(({ contact, image }) => {
            contact.img = image.src;
            this.addImageReference(contact, image.src);
            return this.contactName(contact);
        });

        this.applyAnalysisToAllTabs(null, "refresh");
        Toast.show(`Foto gefunden für: ${names.join(", ")}.`, "success");
    }

    /**
     * Legt das Bild eines Ansprechpartners als Quelle ab (einmal je Adresse).
     * @param {object} contact Ansprechpartner.
     * @param {string} src Bildadresse.
     */
    addImageReference(contact, src) {
        if (this.application.references.some(reference => reference.url === src)) return;

        const reference = new ReferenceModel();
        reference.name = `Bild Ansprechpartner: ${this.contactName(contact)}`;
        reference.url = src;
        reference.capturedAt = new Date().toISOString();
        this.application.references.push(reference);
    }

    /** @returns {string} Vor- und Nachname des Ansprechpartners. */
    contactName(contact) {
        return [contact.name.firstname, contact.name.lastname].filter(Boolean).join(" ");
    }

    showCompanyPageHint(url, reason) {
        console.warn(`Info-Seite der Firma nicht übernommen (${url}): ${reason}`);
        Toast.show(
            `Info-Seite der Firma nicht übernommen: ${reason}. Öffne sie selbst und führe dort das Lesezeichen aus.`,
            "error",
            BrowserConstants.HINT_DURATION_MS
        );
    }

    /** Gibt Rohdaten (vollständig, zeilenweise) und Links zur Kontrolle in der Konsole aus. */
    logImport({ url, source, lines, text, links }) {
        console.group(`Import: ${url}`);
        console.log(`Bereich: ${source} | ${lines.length} Zeilen | ${text.length} Zeichen`);
        console.log("Rohdaten:\n" + text);
        console.log(`Links (${links.length}, intern: ${links.filter(l => l.type === "intern").length}):`);
        console.table(links);
        console.groupEnd();
    }

    /**
     * Legt einen Eintrag unter "Übernommene Texte" an und wertet alle Einträge neu aus.
     * @param {string} content Text der Seite.
     * @param {string} [url] Adresse der Seite.
     * @param {boolean} [supplement] true bei Seiten der Firmen-Website (ergänzen nur, siehe ImportedTextModel).
     */
    addHistoryEntry(content, url = "", supplement = false, facts = null) {
        const entry = new ImportedTextModel();
        entry.content = content;
        entry.url = url;
        entry.supplement = supplement;
        entry.facts = facts;
        entry.capturedAt = new Date().toISOString();

        this.application.importedRawData.push(entry);
        this.renderHistory();
        this.runCombinedAnalysis();
    }

    /**
     * Wertet die Einträge aus: Anzeige und LinkedIn-Seiten gemeinsam (überschreibt mit gefundenen Werten),
     * danach jede Seite der Firmen-Website einzeln und der Reihe nach (füllt nur Leeres, ergänzt Neues).
     * Bleiben nur Seiten der Firmen-Website übrig, werden sie wie die Anzeige behandelt.
     */
    runCombinedAnalysis() {
        const entries = this.application.importedRawData;
        if (!entries.length) return;

        const main = entries.filter(entry => !entry.supplement);
        const base = main.length ? main : entries;
        // Seiten der Firma nach Verlässlichkeit: Impressum zuerst (Adresse, Telefon), dann Karriereseite, dann der Rest
        const extras = (main.length ? entries.filter(entry => entry.supplement) : [])
            .map((entry, index) => ({ entry, index, rank: ImportEditTab.pageRank(entry.url) }))
            .sort((a, b) => a.rank - b.rank || a.index - b.index)
            .map(item => item.entry);
        // Was eine frühere Auswertung aus den Firmenseiten ergänzt hat, neu in dieser Reihenfolge füllen
        if (this.supplied) this.applyAnalysisToAllTabs(null, "undo-supplement", { record: this.supplied });
        this.supplied = { company: {}, address: {} };

        const combinedText = base.map(entry => entry.content).join("\n\n----\n\n");

        // Punktesystem für Firma und Adresse über alle Seiten (auch Firmen-Website mit Impressum) und die Stellendaten
        const evidence = {
            pages: entries.map(entry => ({ text: entry.content, url: entry.url, kind: entry.supplement ? "website" : "main" })),
            facts: entries.map(entry => entry.facts).filter(Boolean)
        };

        let result;
        try {
            result = this.analyzer.analyze(combinedText, evidence);
        } catch (error) {
            console.error("Fehler beim Einlesen des Textes:", error);
            Toast.show(`Die Analyse des Textes ist fehlgeschlagen: ${error.message}`, "error");
            return;
        }

        console.log("Analyse-Ergebnis:", {
            firma: result.company?.name,
            stelle: result.job?.title,
            arbeitsort: result.job?.workLocation?.city,
            kontakte: result.contacts?.length
        });

        this.applyAnalysisToAllTabs(result, "apply");
        this.keepCompanyWebsite();

        for (const entry of extras) this.supplementFrom(entry);
    }

    /**
     * Rang einer Firmenseite: 0 Impressum, 1 Karriereseite (karriere.firma.de, /karriere, Bewerbermanagement),
     * 2 übrige Seiten.
     * @param {string} url Adresse der Seite.
     */
    static pageRank(url) {
        let parsed;
        try {
            parsed = new URL(url);
        } catch {
            return 2;
        }
        if (/impressum|imprint|legal[-_]?notice/i.test(parsed.pathname)) return 0;
        if (/^(karriere|career|careers|jobs|job)\./i.test(parsed.hostname) || /\/(karriere|career|careers|jobs|stellenangebote)(\/|$)/i.test(parsed.pathname)
            || JobBoardConstants.find(url)?.kind === "ats") return 1;
        return 2;
    }

    /**
     * Ergänzt das Model um eine Seite der Firmen-Website.
     * @param {ImportedTextModel} entry Eintrag der Seite.
     */
    supplementFrom(entry) {
        try {
            this.applyAnalysisToAllTabs(this.analyzer.analyze(entry.content), "supplement", {
                kind: ImportEditTab.pageRank(entry.url) === 1 ? "career" : "website",
                record: this.supplied ?? { company: {}, address: {} }
            });
        } catch (error) {
            console.error(`Fehler beim Ergänzen aus ${entry.url}:`, error);
        }
    }

    editEntry(id) {
        const entry = this.application.importedRawData.find(item => item.id === id);
        if (!entry || typeof entry.content !== "string") return;

        this.selectedId = id;
        this.lastCommittedText = entry.content;
        this.set("originalText", entry.content);
        this.renderHistory();
        this.root.querySelector("#originalText").focus();
    }

    removeEntry(id) {
        this.application.importedRawData = this.application.importedRawData.filter(item => item.id !== id);

        if (this.selectedId === id) {
            this.selectedId = null;
            this.set("originalText", "");
            this.lastCommittedText = "";
        }
        this.renderHistory();
        this.runCombinedAnalysis();
    }

    renderHistory() {
        const list = this.root.querySelector("#importHistoryList");
        const empty = this.root.querySelector("#importHistoryEmpty");
        if (!list) return;

        const entries = this.application.importedRawData;
        const term = String(this.searchTerm ?? "").trim();
        const info = this.root.querySelector("#importHistorySearchInfo");

        empty.style.display = entries.length ? "none" : "";
        // Nur die Einträge neu aufbauen - die Suchleiste (erstes Element der Liste) bleibt mit ihrem Inhalt stehen
        list.querySelectorAll(".import-history-row").forEach(row => row.remove());
        const searchBox = this.root.querySelector("#importHistorySearchBox");
        if (searchBox) searchBox.hidden = !entries.length;

        // Wortsuche: nur Einträge mit Treffer, je Eintrag die Fundstellen mit Umgebung
        this.expandedHits ??= new Set();
        const hits = new Map(entries.map(entry => [entry.id, term ? ImportSource.find(entry.content, term, 60, this.expandedHits.has(entry.id) ? Infinity : 5) : null]));
        if (info) {
            const total = [...hits.values()].reduce((sum, hit) => sum + (hit?.count ?? 0), 0);
            const texts = [...hits.values()].filter(hit => hit?.count).length;
            info.textContent = term ? (total ? `${total} Treffer in ${texts} von ${entries.length} Texten` : "Kein Treffer") : "";
        }

        entries.forEach(entry => {
            const hit = hits.get(entry.id);
            if (term && !hit?.count) return;
            const preview = this.preview(entry.content);
            const row = document.createElement("div");
            row.className = "import-history-row" + (entry.id === this.selectedId ? " selected" : "");
            const snippets = hit?.count
                ? `<ul class="import-history-hits">${hit.snippets.map(snippet => `<li>${this.escapeAttribute(snippet.before)}<mark>${this.escapeAttribute(snippet.match)}</mark>${this.escapeAttribute(snippet.after)}</li>`).join("")}</ul>
                   ${hit.count > 5 ? `<p class="muted import-history-more" role="button" tabindex="0">${this.expandedHits.has(entry.id) ? "… weniger anzeigen" : `… und ${hit.count - hit.snippets.length} weitere Treffer`}</p>` : ""}`
                : "";
            row.innerHTML = `
              <div class="import-history-meta">
                <strong>${this.formatDate(entry.capturedAt)}</strong>
                <span class="import-history-source">${this.escapeAttribute(ImportSource.label(entry))}</span>
                ${hit?.count ? `<span class="import-history-count">${hit.count} Treffer</span>` : ""}
                ${entry.url ? `<a href="${this.escapeAttribute(entry.url)}" target="_blank" rel="noopener">Quelle öffnen ↗</a>` : ""}
              </div>
              ${snippets || (preview !== null
                ? `<p class="import-history-preview">${this.escapeAttribute(preview)}</p>`
                : `<p class="import-history-preview import-history-missing">⚠ Kein Text vorhanden – dieser Eintrag ist unvollständig.</p>`)}
              <div class="import-history-actions">
                <button type="button" class="secondary switch-entry" ${preview === null ? "disabled" : ""}>${entry.id === this.selectedId ? "Wird bearbeitet" : "Bearbeiten"}</button>
                <button type="button" class="icon-button danger remove-entry">×</button>
              </div>
            `;
            const more = row.querySelector(".import-history-more");
            if (more) {
                const toggle = () => {
                    if (this.expandedHits.has(entry.id)) this.expandedHits.delete(entry.id);
                    else this.expandedHits.add(entry.id);
                    this.renderHistory();
                };
                more.onclick = toggle;
                more.onkeydown = event => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggle();
                    }
                };
            }
            row.querySelector(".switch-entry").onclick = () => this.editEntry(entry.id);
            row.querySelector(".remove-entry").onclick = () => this.removeEntry(entry.id);
            list.appendChild(row);
        });
    }

    preview(text) {
        if (typeof text !== "string" || !text.trim()) return null;

        const flat = text.replace(/\s+/g, " ").trim();
        return flat.length > 140 ? flat.slice(0, 140) + "…" : flat;
    }

    formatDate(value) {
        if (!value) return "–";

        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) return "–";

        return parsed.toLocaleString("de-DE", {
            day: "2-digit", month: "2-digit", year: "numeric",
            hour: "2-digit", minute: "2-digit"
        });
    }

    entryCountLabel() {
        const count = this.application.importedRawData.length;
        return count === 1 ? "1 Eintrag" : `${count} Einträge`;
    }

    save() {
        // importedRawData wird direkt am Application-Objekt verändert (s.o.),
        // hier daher nichts weiter zu tun.
    }
}