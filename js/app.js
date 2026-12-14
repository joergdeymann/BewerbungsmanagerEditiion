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
import { AccountView } from "./views/account/AccountView.js";
import { LegalView } from "./views/legal/LegalView.js";
import { WithdrawView } from "./views/legal/WithdrawView.js";
import { LegalController } from "./controllers/legal/LegalController.js";
import { AccountController } from "./controllers/account/AccountController.js";
import { SyncService } from "./store/SyncService.js";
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

// Konto: angemeldet -> Daten mit dem Server abgleichen (ohne Anmeldung bleibt alles nur in diesem Browser)
const sync = new SyncService(appcache, skillCache);
function updateAccountNav(me) {
    const button = document.querySelector("#accountNavButton");
    if (!button) return;
    button.textContent = me?.loggedIn ? "Konto" : "Anmelden";
    button.title = me?.loggedIn ? `Angemeldet als ${me.email}` : "Anmelden, Daten auf allen Geräten";
}
const accountController = new AccountController(sync, updateAccountNav);
try {
    const me = await AccountApi.me();
    updateAccountNav(me);
    if (me.loggedIn) {
        sync.enable();
        await sync.syncNow();
    }
} catch {
    // Server nicht erreichbar: ohne Konto weiterarbeiten
}

const router = new Router(root, {
    "/": () => new OverviewView(appcache),
    "/new": () => new EditView(appcache, null),
    "/edit/:id": (params) => new EditView(appcache, params.id),
    "/detail/:id": (params) => new DetailView(appcache, params.id, skillCache),
    "/skills": () => new SkillsView(skillCache),
    "/data": () => new DataView(appcache, skillCache),
    "/kalender": () => new CalendarView(appcache),
    "/konto": () => new AccountView(accountController),
    "/konto/link/:token": (params) => new AccountView(accountController, params.token),
    "/impressum": () => new LegalView("impressum"),
    "/datenschutz": () => new LegalView("datenschutz"),
    "/agb": () => new LegalView("agb"),
    "/widerruf": () => new LegalView("widerruf"),
    "/widerrufen": () => new WithdrawView()
});

document.addEventListener("click", event => {
    const button = event.target.closest("[data-route]");
    if (!button) return;
    location.hash = button.dataset.route;
});

function updateSkillsNavButton() {
    const button = document.querySelector("#skillsNavButton");
    if (!button) return;

    const onSkillsPage = location.hash.startsWith("#/skills");

    if (onSkillsPage && NavigationState.lastDetail) {
        button.textContent = `← ${NavigationState.lastDetail.companyName}`;
        button.dataset.route = `#/detail/${encodeURIComponent(NavigationState.lastDetail.id)}`;
    } else {
        button.textContent = "Kenntnisse";
        button.dataset.route = "#/skills";
    }
}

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
    const area = hash === "#/" || hash.startsWith("#/detail") || hash.startsWith("#/edit") ? "#/"
        : hash.startsWith("#/skills") ? "#/skills"
        : hash.startsWith("#/data") ? "#/data"
        : hash.startsWith("#/kalender") ? "#/kalender"
        : hash.startsWith("#/konto") ? "#/konto"
        : hash.startsWith("#/new") ? "#/new"
        : null;
    document.querySelectorAll(".app-header > nav > button[data-route]").forEach(button => {
        const route = button.id === "skillsNavButton" ? "#/skills" : button.dataset.route;
        const current = route === area;
        button.classList.toggle("nav-current", current);
        if (current) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });
}

router.start();
window.addEventListener("hashchange", () => { updateSkillsNavButton(); updateActiveNav(); });
updateSkillsNavButton();
updateActiveNav();