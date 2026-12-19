# Vollständige Verzeichnisstruktur (Token-Optimiert)

## 1. Projekt-Übersicht (Hauptverzeichnis)
- **Wurzelverzeichnis:** Enthält Core-Konfigurationen (`package.json`, `server.js`, `index.html`), die Projekt-README (`README.md`, `README.html`), die KI-Kontextdatei `CLAUDE.md` sowie Automatisierungs-Skripte (`push.psl`).
- **Serverseitig:** `server/` enthält die Node-Module des `server.js` (`StaticFileHandler.js`, `DocumentHandler.js`, `ProxyHandler.js`, `MimeTypes.js`, `Logger.js`). LinkedIn und die übrigen Jobbörsen ruft der Server nicht ab - nur das Lesezeichen (der frühere Abruf über ein ferngesteuertes Chrome ist seit Server 1.00.0013 entfernt). Absicherung für den Server-Betrieb: `SecurityConstants.js` (Grenzen, gesperrte Adressbereiche, öffentliche Pfade), `AddressGuard.js` (nur öffentliche Zieladressen), `SafeFetch.js` (abgesicherter Abruf für `/api/fetch-url`), `RateLimiter.js` (Anfragen je Nutzer), `AccessControl.js` (Admin = direkt über localhost, IP des Nutzers hinter Apache/nginx), `UserSession.js` (Benutzer ohne Anmeldung: Kennung als Cookie `bm_user`), `UserStore.js` (Dateien je Benutzer in `documents/<Benutzer-Id>/`, Grenzen, Löschen nach 30 Tagen ohne Nutzung; Konto-Ordner mit `.account` bleiben), `FileCrypto.js` (hochgeladene Dateien verschlüsselt, AES-256-GCM, eigener Schlüssel je Benutzer, Hauptschlüssel `data/documents-key.txt` oder `DOCUMENTS_KEY`), `Cookies.js`. Anmeldung in `server/account/`: `AccountHandler.js` (Routen `/api/account/...` und `/api/sync`), `AccountStore.js` (Konten), `SessionStore.js` (Sitzungen), `SyncStore.js` (Abgleich), `WebAuthn.js` + `Cbor.js` (Passkeys), `Totp.js` (Code-App), `Mailer.js` (SMTP, ohne SMTP in `data/mail/`), `JsonFileStore.js`, `AccountConstants.js`. `LegalHandler.js` liefert Impressum, Datenschutzerklärung, AGB und Widerrufsbelehrung (`/api/legal/<name>`) aus `legal/impressum.html`, `legal/datenschutz.html`, `legal/agb.html`, `legal/widerruf.html` (AGB und Widerruf: MUSTER, vom Betreiber anzupassen) mit den Angaben aus `LEGAL_*`/`PAYMENT_*`, dazu `text(name)` als Mail-Anhang. Konten, Sitzungen und abgeglichene Daten liegen in `data/` (nicht im Git, nie ausgeliefert). Uploads liegen in `documents/` (nicht im Git); Bezahlbaustein (eigenständig, wiederverwendbar): `payment/` mit `server/` (PaymentModule.js als einzige Schnittstelle, PaymentStore.js, providers/ PayPal, Stripe, Überweisung) und `client/` (PaymentWidget.js mit "Zahlungspflichtig bestellen", WithdrawalForm.js = Widerrufsfunktion, PaymentAdmin.js, payment.css; öffentlich ausgeliefert), Anleitung `payment/README.md`; Zahlungen in `data/payments.json`. Rechnungen: `payment/server/InvoiceService.js` + `InvoicePdf.js` + `EInvoiceXml.js` (E-Rechnung EN 16931/XRechnung, UBL), Ablage `invoices/<Jahr>/RE-<Jahr>-00001.pdf` und `.xml` (nicht im Git, nur Admin); Widerrufe in `data/withdrawals.json`. Adminbereich `admin/` (nur Admin): `index.html` mit Reitern Einrichtung/Konten/Zahlungen & Rechnungen/Werkzeuge, `SetupGuide.js` (Anleitung Schritt für Schritt mit Formularen), `SetupSteps.js` (Inhalt der Anleitung), `admin.js`, `admin.css`; Server `server/admin/` (`SettingsDefinitions.js`, `SettingsStore.js` -> `data/settings.json`, `AdminHandler.js` -> `/api/admin/...`). Manuelle Einrichtung zum Ausdrucken: `dok/TODO-Einrichtung.md`. Seitenaufbau: `.page-scroll` (Kopfzeile + Inhalt, scrollt) und darunter der feste Footer mit Firmendaten (`/api/legal/footer`). Dienst für netcup: `dok/bewerbungsmanager.service` mit `dok/bewerbungsmanager.env.example`. Vorlagen für einen Webserver davor: `dok/nginx-bewerbungsmanager.conf` (eigener PC ohne HTTPS und Server mit HTTPS), `dok/apache-bewerbungsmanager.conf`.
- **Geteilte Konstanten:** `shared/FileConstants.js` und `shared/BrowserConstants.js` (Beschriftungen für Cookie-Zustimmung und "mehr", Anzeigedauer von Hinweisen) werden von Server und Client genutzt. `shared/JobBoardConstants.js`: bekannte Jobbörsen und Karriereseiten-Systeme, ob der Server sie abrufen darf (Jobbörsen nur über das Lesezeichen, Arbeitsagentur über `server/JobBoardHandler.js`). Strukturierte Stellendaten: `js/io/JobPostingData.js`; Beispielseiten echter Portale für die Tests: `testdata/jobboards/<portal>/*.html`. `shared/AiFieldConstants.js`: Felder, die die KI beim Import ergänzen darf (App `js/ui/edit/AiFieldFill.js`, Server `server/ai/AiHandler.js` fillFields, Beispiele ohne Konto `server/ai/AiFillSamples.js`).
- **Testdaten & Tests:** `testdata/` (siehe unten).
- **Wichtige Alt-Dateien:** Bereinigte oder veraltete Skripte im Root nicht für neue Workflows nutzen (`old-server.js`, `js.zip`).

## 2. Strukturbaum (Nach Bereichen gruppiert)

### 📂 AI & Dokumentation (Regeln, Logs, Sprints)
```text
AI/
├── README.md              # Zentrale KI-Regeln (Strict Staccato) - immer zuerst lesen
├── dok/                   # Kurzanweisungen (Befehle.md, MusterWorkflow.md)
├── log/
│   └── log.md             # System-Log (Flags, deutsch, Format siehe AI/README.md)
├── readme/                # Detailregeln (AllgemeineRegeln, CSS-, HTML-, JS-Regeln, Notstopp, …)
├── structure/
│   ├── AppRecord.json    # App-Metadaten
│   ├── Datenstruktur.md  # Daten-Schemata
│   └── Verzeichnisstruktur.md (Diese Datei)
└── workflow/
    ├── AI_README.md       # Arbeitsregeln für /AI/workflow - immer zuerst lesen
    ├── WORKFLOW.md        # Aktueller Sprint-Ablauf
    ├── todo.md            # Offene Tasks & Status
    ├── OpenFeatures.md    # Größere offene Funktionen und Ideen (noch nicht beschlossen)
    ├── workflow01.md      # Weitere Arbeitsanweisung (bei Bedarf)
    └── NewFiles/          # Import-Verzeichnis für extern bereitgestellte Skripte
```

### 📂 Frontend-Ressourcen (Styles & Assets)
```text
├── assets/               # Globale SVGs und Icons (icon.svg)
└── css/                  # Modulare Stylesheets
    ├── base/             # default.css, style.css
    ├── components/       # UI-Elemente (buttons, checkbox, input, status, windows)
    ├── content/          # Inhalte & Sektionen (badges, benefits, cards, communication,
    │                     #   contact-list, content-frame, dynamic-fields, history-entries,
    │                     #   image-gallery, import-history, important-badges, list-row,
    │                     #   page-frame, section-header, sources, subsections, work-days, import-status,
    │                     #   documents, data, account, legal)
    ├── layout/           # Grundgerüst (body, footer, header)
    └── pages/            # Seiten-Styles (editor, overview, skills)
```

### 📂 Applikations-Logik (JavaScript MVC Architektur)
```text
└── js/
    ├── app.js            # Haupteinstiegspunkt (Frontend)
    ├── analysis/         # Parser & Data-Extractor (Regex, Text-Cleaning)
    │   ├── Analyzer.js   # Orchestrierung der Extraktoren
    │   ├── extractors/   # Benefit-, Branch-, Company-, Contact-, Email-, Industry-, Job-, Location-,
    │   │                 #   Money-, Phone-, PostBox-, Qualification-, Street-, TaskExtractor, WorkLocationResolver, WorkModelExtractor
    │   └── parser/       # LineParser, ParseText, RequirementSplitter, SectionParser, SectionPart, TextCleaner
    ├── api/              # Netzwerk-Schnittstellen (UrlImporter.js, DocumentApi.js: Upload/Download eigener Dateien,
    │                     #   AccountApi.js: Anmeldung und Abgleich, PasskeyClient.js: Passkeys im Browser)
    ├── constants/        # Systemweite Konstanten (Address, Benefit, Branch, Company, Contact, Industry, Job,
    │                     #   Import, Location, Parser, PostBox, Skill, SkillAlias, Web, WorkModel)
    ├── controllers/      # Ablaufsteuerung: Repository-Zugriff, Verarbeitung, Speichern
    │   ├── CommunicationController.js
    │   ├── account/      # AccountController.js (Anmelden, Einrichten, Konto verwalten)
    │   ├── legal/        # LegalController.js (Impressum, Datenschutz laden)
    │   ├── data/         # DataController.js (Sichern, Wiederherstellen)
    │   ├── detail/       # Communication-, Contact-, Documents-, NotesSectionController.js
    │   ├── edit/         # EditController.js, AnalysisController.js (Model-Befuellung)
    │   ├── overview/     # OverviewListController.js
    │   └── skills/       # SkillsController.js
    ├── core/             # App-Steuerung (Router.js, NavigationState.js, PageLeave.js: Speichern vor dem Verlassen der Seite)
    ├── events/           # Reines EventListener-Binding, ruft die zugehörigen Controller
    │   ├── account/      # AccountEvent.js
    │   ├── data/         # DataEvent.js
    │   ├── detail/       # Communication-, Contact-, DetailNavigation-, Documents-, Notes-, SourcesSectionEvent
    │   ├── edit/         # EditNavigationEvent.js
    │   ├── overview/     # OverviewEvent.js, OverviewFilterEvent.js, OverviewListEvent.js
    │   └── skills/       # SkillsEvent.js
    ├── store/             # Caching und IndexedDB-Wrapper (AppDB, AppCache, LocalDB, SkillDB, SkillCache), MailTestMode (Testmodus Bewerbungs-Mails),
    │                      #   StoreEvents.js (Änderungen melden, gelöschte Ids merken), SyncService.js (Abgleich)
    ├── io/               # Seitenimport: ImportJobPage.js (Anzeigenbereich, Rohzeilen, Links), ImportInbox.js (Übergabe Bookmarklet -> Import-Reiter), CompanySubpages.js (Links zu Kontakt, Team, Karriere, Impressum auf der Firmenseite), ImageCollector.js (Bilder einer Seite), ContactImageMatcher.js (Bilder den Ansprechpartnern zuordnen), BookmarkletBuilder.js (Lesezeichen-Link), BackupFile.js (Format der Datensicherung)
    ├── models/           # Datenmodelle (Application-, App-, Branch-, Company-, Contact-, Skill-, Wage-, WorkModel, WorkDayModel …)
    ├── templates/        # HTML-Strukturen der Views
    │   ├── EditorView.html
    │   ├── account/      # AccountTemplate.js
    │   ├── legal/        # LegalTemplate.js
    │   ├── data/         # DataTemplate.js
    │   ├── detail/       # Application-, Benefits-, Communication-, Company-, Contact-, Job-,
    │   │                 #   Requirements-, Sources-, DetailBase/Header/NavigationTemplate
    │   ├── edit/         # Benefits-, Company-, Contact-, Import-, Job-, Requirements-EditTemplate,
    │   │                 #   EditHeader-/EditNavigationTemplate
    │   ├── overview/     # ApplicationCardTemplate.js, OverviewTemplate.js
    │   ├── skills/       # SkillsTemplate.js
    │   └── windows/      # Call-, Contact-, Info-, Input-, Url-, VerifyPromptTemplate
    ├── ui/               # Datenfluss zwischen Models und Views; ZipAssist.js (PLZ -> Ort, Prüfung Straße/Ort)
    │   ├── detail/       # UiCompany.js, UiContact.js, UiJob.js
    │   ├── edit/         # CompanyImageList.js, ImportStatus.js
    │   ├── overview/     # OverviewFilter.js
    │   ├── windows/      # reserviert (leer)
    │   └── work/         # reserviert (nur README.md)
    ├── utils/            # Hilfsfunktionen (FormatUtils, GlobalUtils, HtmlUtils, TextBlockFormatter, TextMerge,
    │                     #   QrCode.js: QR-Code-Erzeuger für die Code-App)
    └── views/            # Orchestrierung: Template rendern, Events verdrahten
        ├── account/      # AccountView.js (Seite "Konto", Routen #/konto und #/konto/link/<token>)
        ├── legal/        # LegalView.js (Routen #/impressum, #/datenschutz, #/agb, #/widerruf), WithdrawView.js (#/widerrufen = "Vertrag widerrufen"; Links in der Fußzeile)
        ├── data/         # DataView.js (Seite "Daten", Route #/data)
        ├── detail/       # DetailView.js
        ├── edit/         # EditView.js + BaseEditTab und die *EditTab.js (Benefits, Company,
        │                 #   Contact, Import, Job, Requirements)
        ├── overview/     # OverviewView.js
        ├── skills/       # SkillsView.js
        ├── windows/      # CallPrompt, ContactPrompt, InfoPrompt, InputPrompt, Toast,
        │                 #   UrlPrompt, VerifyPrompt
        └── work/         # reserviert (leer)
```

### 📂 Daten, Tests, Dokumente & System (Ausgeblendet/Ignoriert)
- `admin/` — Lokale Administrations-Oberfläche (`admin/index.html`, `admin/admin.js`).
- `testdata/` — Testdaten und Testläufe: `Jobsinput.json` (Eingabedatensätze),
  `run-analysis-test.mjs` (`npm run test:analysis`), `run-workmodel-test.mjs` (`npm run test:workmodel`), `run-importflow-test.mjs` (`npm run test:importflow`), `run-subpages-test.mjs` (`npm run test:subpages`), `run-contactimages-test.mjs` (`npm run test:contactimages`), `run-contacts-test.mjs` (`npm run test:contacts`), `run-notes-test.mjs` (`npm run test:notes`), `run-workflow-test.mjs` (`npm run test:workflow`;
  Import-Teil nur mit `npm install --no-save jsdom`), `run-tests.mjs`, `seed-browser.js`,
  `readme.md`.
- `documents/` — Hochgeladene Nutzerdateien (PDFs, JPGs).
- `dok/` — Unstrukturierte Textnotizen, Entwürfe und Git-Hilfen (kein Code).
- `old/` — Reserviert, derzeit ohne Dateien.
- `.vs/` & `.vscode/` — IDE-Konfigurationen (Für KI-Logik ignorieren).
- `node_modules/` — Externe Abhängigkeiten (`fake-indexeddb` etc. - **Nicht einlesen!**).

## 3. Architektur-Regeln für die KI
- **Regelreihenfolge:** `AI/README.md` → `AI/workflow/AI_README.md` → `AI/workflow/WORKFLOW.md`
  → bei Bedarf weitere Dateien in `AI/workflow/`. Fehlende Angaben werden nicht interpretiert,
  sondern nachgefragt.
- **Code-Ablage:** Neue Controller/Views werden direkt in die passenden Zielordner unter
  `js/` geschrieben (`controllers/`, `views/`, `templates/`). `AI/workflow/NewFiles/` ist
  ausschließlich ein Import-Verzeichnis für extern bereitgestellte Skripte und darf im
  Code nicht referenziert werden.
- **Synchronität:** Models, `AI/structure/AppRecord.json` und `AI/structure/Datenstruktur.md`
  sind gemeinsam zu halten. `AppRecord.json` nur auf Anweisung oder Nachfrage ändern.
- **Namenskonvention:** PascalCase für Klassen, Models, Views und Controller (z.B. `JobModel.js`). camelCase für Hilfsfunktionen und Instanzen.
- **Modularität:** CSS-Änderungen strikt in die passenden Unterordner (`components/`, `content/`, `pages/`) aufteilen. Keine monolithischen Stylesheets.

## Webhosting mit Plesk (Stand 2026-12-11)

- `plesk-start.cjs`: Startdatei für Passenger (lädt server.js nach, setzt HOSTING_MODE=plesk).
- `public/`: leerer Dokumentstamm für Plesk; alles andere liefert server.js mit Zugriffsprüfung.
- `server/admin/AdminAuth.js`: Admin-Anmeldung mit Schlüssel (data/admin-key.txt) oder Passkey (data/admin-passkeys.json), Sitzungen data/admin-sessions.json,
  Routen /api/admin/login|logout|whoami|new-key; Seite `admin/login.html` + `admin/login.js` (öffentlich).
- `server/CronHandler.js`: regelmäßige Aufgaben einmal für alle Prozesse (data/cron.json), Aufruf /api/cron?key=… (data/cron-key.txt).
- `server/account/LoginState.js`: Anmeldezustände (angefangene Anmeldungen, Challenges) in data/login-state.json statt im Speicher.
- `payment/server/FileLock.js`: Sperre über Prozessgrenzen (Ordner <Datei>.lock) + Änderungsstempel; genutzt von
  JsonFileStore, PaymentStore, InvoiceService (Rechnungsnummern), SettingsStore (refresh).
- `AccessControl.isHosted()`: HOSTING_MODE=plesk oder Passenger erkannt → localhost ist kein Admin, IP aus X-Real-IP.
- `dok/PLESK-Einrichtung.md`, Admin-Anleitung Schritt "Webhosting mit Plesk".

- server/support/ - Support-Anfragen (SupportHandler.js: Routen /api/support und /api/admin/support, SupportStore.js: data/support.json, SupportPresence.js: wer gerade online ist, SupportModerators.js: Moderatoren)
- js/ui/support/ - Support in der App (SupportBell.js: Glocke und Footer-Knopf, SupportWindow.js: Fenster, SupportThread.js: Verlauf, auch im Adminbereich), js/api/SupportApi.js
- admin/SupportAdmin.js - Glocke und Liste der Support-Anfragen im Adminbereich
- js/ui/support/SupportDesk.js - Liste der Support-Anfragen für Admin und Moderatoren; js/views/support/ModerationView.js - Seite #/moderation
- js/io/PersonioFeed.js - Personio-Karriereseiten: Firmenname/Standorte aus dem XML-Feed, Website der Firma suchen
- server/SecretBox.js - Verschlüsselung vertraulicher Werte (Einstellungen, Code-App)
- js/ui/AutoGrow.js - Textfelder mit Höhe nach Inhalt
- js/ui/OnceNotice.js - einmalige Hinweise zum Wegklicken
- js/analysis/RegionPreference.js - bevorzugtes Land bei mehreren Telefonnummern/E-Mails
- admin/SecretsPanel.js - Schlüssel sichern/wiederherstellen
