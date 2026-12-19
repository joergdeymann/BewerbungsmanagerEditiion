import { MailTestMode } from "./store/MailTestMode.js";
import { ZipAssist } from "./ui/ZipAssist.js";
import { VerifyPrompt } from "./views/windows/VerifyPrompt.js";
import { Router } from "./core/Router.js";
import { NavigationState } from "./core/NavigationState.js";
import { AppCache } from "./store/AppCache.js";
import { SkillCache } from "./store/SkillCache.js";
import { OverviewView } from "./views/overview/OverviewView.js";
import { DetailView } from "./views/detail/DetailView.js";
import { EditView } from "./views/edit/EditView.js";
import { SkillsView } from "./views/skills/SkillsView.js";
import { DataView } from "./views/data/DataView.js";
import { CalendarView } from "./views/calendar/CalendarView.js";
import { TrashView } from "./views/overview/TrashView.js";
import { AccountView } from "./views/account/AccountView.js";
import { AiSettingsView } from "./views/settings/AiSettingsView.js";
import { SettingsShellView } from "./views/settings/SettingsShellView.js";
import { LegalView } from "./views/legal/LegalView.js";
import { WithdrawView } from "./views/legal/WithdrawView.js";
import { UnsubscribeView } from "./views/legal/UnsubscribeView.js";
import { LegalController } from "./controllers/legal/LegalController.js";
import { AccountController } from "./controllers/account/AccountController.js";
import { SyncService } from "./store/SyncService.js";
import { ModerationView } from "./views/support/ModerationView.js";
import { OnceNotice } from "./ui/OnceNotice.js";
import { SupportBell } from "./ui/support/SupportBell.js";
import { ServiceNotice } from "./ui/ServiceNotice.js";
import { AccountApi } from "./api/AccountApi.js";
import { ImportInbox } from "./io/ImportInbox.js";
import { ImportConstants } from "./constants/ImportConstants.js";

// Das Bookmarklet (siehe BookmarkletBuilder.js) schickt das HTML der Stellenanzeige per
// postMessage. Das App-Fenster trägt einen festen Namen, damit das Bookmarklet bei jedem
// Import dasselbe Fenster nutzt; ImportInbox schreibt die Seite in den offenen Editor.
// Wird die App neu vom Bookmarklet geöffnet (?importUrl=...) und kommt nichts an,
// wird die URL über den Server abgerufen.
window.name = ImportConstants.WINDOW_NAME;
ImportInbox.listen();

const importToken = new URLSearchParams(location.search).get("importToken");
if (importToken) {
    // Neues Fenster vom Lesezeichen: die Seite liegt kurz auf dem Server (server/ImportInboxHandler.js)
    history.replaceState(null, "", location.pathname);
    location.hash = "#/new";
    ImportInbox.fromServer(importToken);
}

const importUrlParam = new URLSearchParams(location.search).get("importUrl");
if (importUrlParam) {
    history.replaceState(null, "", location.pathname);
    location.hash = "#/new";
    ImportInbox.expectBookmarklet(importUrlParam);
}

const root = document.querySelector("#app");
const skillCache = new SkillCache();
await skillCache.load();

const appcache = new AppCache(skillCache);
await appcache.load();
// Papierkorb: was länger als 30 Tage dort liegt, endgültig löschen
appcache.purgeTrash().catch(() => {});

// Konto: angemeldet -> Daten mit dem Server abgleichen (ohne Anmeldung bleibt alles nur in diesem Browser)
const sync = new SyncService(appcache, skillCache);
// Konto-Knopf in den Einstellungen: "Konto" bzw. "Anmelden"
let loggedIn = false;
function updateAccountNav(me) {
    loggedIn = Boolean(me?.loggedIn);
    MailTestMode.update(me?.loggedIn ? me.mailTest : null);
    const button = document.querySelector('.settings-header [data-route="#/konto"]');
    if (button) button.textContent = loggedIn ? "Konto" : "Anmelden";
}
const accountController = new AccountController(sync, updateAccountNav);
try {
    const me = await AccountApi.me();
    updateAccountNav(me);
    if (me.loggedIn) {
        sync.enable();
        // Import vom Lesezeichen: App sofort zeigen, Abgleich im Hintergrund (Änderungen zeichnen die Übersicht neu)
        if (importToken || importUrlParam) sync.syncNow().catch(() => {});
        else await sync.syncNow();
    }
} catch {
    // Server nicht erreichbar: ohne Konto weiterarbeiten
}

const router = new Router(root, {
    "/": () => new OverviewView(appcache),
    "/new": () => new EditView(appcache, null),
    "/edit/:id": (params) => new EditView(appcache, params.id),
    "/detail/:id": (params) => new DetailView(appcache, params.id, skillCache),
    "/kalender": () => new CalendarView(appcache),
    "/papierkorb": () => new TrashView(appcache),
    // Moderatoren beantworten Support-Anfragen (nur eingeladene Konten)
    "/moderation": () => new ModerationView(),
    // Einstellungen: gemeinsame Menüzeile (SettingsShellView), Seiten behalten ihre Adressen
    "/einstellungen": () => ({ render: () => { location.replace(SettingsShellView.last()); } }),
    "/skills": () => new SettingsShellView("#/skills", new SkillsView(skillCache), { loggedIn }),
    // Klick auf eine Kenntnis (Badge) in einer Bewerbung: diese Kenntnis gleich ausgewählt
    "/skills/:name": (params) => new SettingsShellView("#/skills", new SkillsView(skillCache, params.name), { loggedIn }),
    "/ki": () => new SettingsShellView("#/ki", new AiSettingsView(), { loggedIn }),
    "/data": () => new SettingsShellView("#/data", new DataView(appcache, skillCache), { loggedIn }),
    "/konto": () => new SettingsShellView("#/konto", new AccountView(accountController), { loggedIn }),
    "/konto/link/:token": (params) => new SettingsShellView("#/konto", new AccountView(accountController, params.token), { loggedIn }),
    "/impressum": () => new LegalView("impressum"),
    "/datenschutz": () => new LegalView("datenschutz"),
    "/agb": () => new LegalView("agb"),
    "/widerruf": () => new LegalView("widerruf"),
    "/widerrufen": () => new WithdrawView(),
    // Link am Ende abbestellbarer E-Mails (ohne Anmeldung)
    "/abbestellen/:topic/:key": (params) => new UnsubscribeView(params.topic, params.key)
});

// Postleitzahl: Ort automatisch, Warnung bei unpassendem Ort/Straße (alle Adressformulare)
ZipAssist.install();

// Link "Einstellungen → Konto → E-Mails" im Hinweis und beim Anschreiben
MailTestMode.bindSettingsLink();

// Testmodus für Bewerbungs-Mails: jeder Mail-Link an Firma/Ansprechpartner geht an die Test-Adresse - mit Hinweis
document.addEventListener("click", event => {
    const link = event.target.closest?.('a[href^="mailto:" i]');
    if (!link || !MailTestMode.active || !MailTestMode.isApplicationLink(link)) return;
    event.preventDefault();
    event.stopPropagation();
    const { href, real } = MailTestMode.rewrite(link.getAttribute("href"));
    MailTestMode.confirm(real, (text, title) => new VerifyPrompt().show(text, title, {
        cancel: { class: "secondary", value: "Abbrechen" },
        confirm: { class: "primary", value: "An Test-Adresse senden" }
    })).then(go => { if (go) location.href = href; });
}, true);

document.addEventListener("click", event => {
    const button = event.target.closest("[data-route]");
    if (!button) return;
    location.hash = button.dataset.route;
});

// Abgleich im Hintergrund hat etwas geändert: Übersicht neu zeichnen (andere Seiten nicht, dort wird evtl. gerade bearbeitet)
sync.onChange(({ changed }) => {
    if (changed && (location.hash === "" || location.hash === "#/")) router.render();
});

// Footer: Firmendaten (eine Zeile) aus den Einstellungen des Servers
new LegalController().footerLine().then(line => {
    const element = document.querySelector("#footerCompany");
    if (element) {
        element.textContent = line;
        element.title = line;
    }
});

/**
 * Hauptnavigation: den Knopf des aktuellen Bereichs hervorheben (aria-current). Unterseiten zählen zum Bereich:
 * Detail/Bearbeiten -> Übersicht, Konto-Links -> Konto. Rechtliche Seiten haben keinen Knopf.
 */
function updateActiveNav() {
    const hash = location.hash || "#/";
    const area = hash === "#/" || hash.startsWith("#/detail") || hash.startsWith("#/papierkorb") || hash.startsWith("#/edit") ? "#/"
        : ["#/skills", "#/ki", "#/data", "#/konto", "#/einstellungen"].some(route => hash.startsWith(route)) ? "#/einstellungen"
        : hash.startsWith("#/kalender") ? "#/kalender"
        : hash.startsWith("#/new") ? "#/new"
        : null;
    document.querySelectorAll(".app-header.main-header > nav > button[data-route]").forEach(button => {
        const route = button.dataset.route;
        const current = route === area;
        button.classList.toggle("nav-current", current);
        if (current) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });
}

router.start();
// Hinweise des Betreibers (z.B. geplanter Neustart) für alle, die die App offen haben
ServiceNotice.start();
// Support: Knopf im Footer, Glocke im Kopf bei Anfragen/Antworten
SupportBell.start();
// Hinweis im Kopf, bis er weggeklickt wird: Eingaben werden sofort gespeichert, nur der Import braucht "Speichern"
OnceNotice.showInHeader("autosave", {
    icon: "💾",
    text: "Die App ist so aufgebaut, dass alle Eingaben sofort gespeichert werden. Nur beim Import musst du nach der Kontrolle auf \"Speichern\" drücken."
});
window.addEventListener("hashchange", () => { updateActiveNav(); updateAccountNav({ loggedIn }); });
updateActiveNav();