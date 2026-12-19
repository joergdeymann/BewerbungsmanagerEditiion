# Datenstruktur

Diese Datei beschreibt die aktuell vorgesehenen Models, Datenstrukturen und deren Beziehungen.

Alle Models stellen ihre Daten über `get data` / `set data` bereit. Die flache Form von
`data` entspricht der JSON-Struktur aus `/AI/structure/AppRecord.json`.

## Models

- `AppModel` – Klammer um einen Datensatz (vormals `JobModel`), entspricht dem
  JSON-Wrapper `app`: `id`, `createDate`, `status`, `updatedAt`, `job`, `company`,
  `contacts`, `qualifications`, `benefits`, `application`, `references`,
  `actionHistory`, `importedRawData`.
- `JobModel` – Stellendaten (vormals `JobDetailModel`, entspricht JSON-Schlüssel
  `job`): `companyId`, `contactId`, `title`, `workLocation` (`AddressModel`),
  `url` (Link zur Stellenanzeige, wird beim ersten Import gesetzt und danach nicht mehr
  überschrieben), `workModel` (`WorkModel`), `wage` (`WageModel`), `referenceNumber`,
  `tasks`, `tags`. `contactId` verweist auf den Primärkontakt der Liste
  `app.contacts` (siehe `AppModel.primaryContact`).
- `WorkModel` – Arbeitsmodell der Stelle (Schlüssel `job.workModel`, ersetzt
  `job.employmentType` und die frühere Liste `job.workModel`): `type` (Art der
  Anstellung als Liste, z. B. Vollzeit, Teilzeit, Werkstudent), `workTime`
  (Arbeitszeit als Liste, z. B. Gleitzeit, Schichtarbeit, Nachtschicht),
  `workDays` (Liste von `WorkDayModel`), `notes` (Liste kurzer Hinweise im
  Originalwortlaut, höchstens 20 Wörter je Hinweis). Altdaten werden beim Laden
  übernommen: eine Liste wie `["Hybrid"]` wird zu `workDays`, `job.employmentType`
  zu `type`.
- `WorkDayModel` – Arbeitstage pro Woche je Typ: `type` (Vor Ort, Hybrid,
  Homeoffice, Remote), `days` (Standard 5), `onSite` (Tage vor Ort), `remote`
  (Tage zuhause); `null` = unbekannt. Standard: Vor Ort 5/0, Homeoffice und
  Remote 0/5, Hybrid unbekannt.
- `WageModel` – Gehaltsangaben: `yearly` (`{ min, max }` in Jahr, `null` wenn keine
  Angabe), `monthly`, `gross` (`true` = brutto, `false` = netto; **Vorgabe ist
  brutto**, weil Stellenanzeigen ohne Angabe in der Regel Bruttobeträge nennen),
  `currency` (z. B. `EUR`), `holiday` (Urlaubsgeld) und `christmas`
  (Weihnachtsgeld) als Zahl oder `null`. Nennt die Anzeige keinen Betrag, sondern
  einen Anteil („mit einem halben Gehalt Urlaubsgeld im Gepäck“), wird das
  Urlaubsgeld aus dem Monatsgehalt bzw. dem Mindest-Jahresbetrag / 12 berechnet
  (`ParserConstants.MONEY_FRACTIONS`, `MONEY_FRACTION_VALUES`). `holidayText` hält
  den Originaltext der Anzeige („mit einem halben Gehalt Urlaubsgeld im Gepäck“),
  `holidayFraction` den erkannten Anteil (`0.5`, `1/3`, `2/3` oder `null`).
  `holidayIsFraction` und `holidayNote` sind abgeleitete Getter: `holidayNote`
  liefert den Hinweistext für die Anzeige, z. B. „Das Urlaubsgeld ist ein halber
  Monatsgehalt. Der angezeigte Betrag ist das Minimum auf Basis des Minimum der
  Gehaltsspanne.“ Die Editor-Felder
  „Gehalt (von/bis)“, „Währung“, „Gehaltsart“, „Urlaubsgeld“, „Urlaub (Originaltext
  der Anzeige)“ und „Weihnachtsgeld“ werden in `JobEditTab.init()` / `save()`
  genau auf diese Felder abgebildet. Die
  früheren Felder `salary`, `vacationPay` und `christmasPay` sind ersetzt.
- `CompanyModel` – Firmendaten: `id`, `name`, `legalForm`, `ownership`, `relationship`, `industry`,
  `size`, `founded`, `website`, `email`, `phone`, `address`, `verifiedAt`, `description`, `specialties`,
  `images`, `branches` (`BranchModel`). `ownership` ist die Eigentumsform ("Privatunternehmen",
  "Öffentliches Unternehmen", LinkedIn: "Typ") und bleibt getrennt von `legalForm` (GmbH, AG).
  `relationship` unterscheidet Hauptsitz, Filiale und Arbeitsort. Aktuell hält `AppModel` genau eine `CompanyModel`-Instanz (keine Liste).
  `industry` ist der Branchentext der Anzeige; die Zuordnung zu Branchen und Stichwörtern
  steht in `IndustryConstants`. `size` ist der Bereich ("51-200") oder eine Zahl mit "+" ("40+").
- `BranchModel` – Standorte des Unternehmens: `locations` (Liste von Texten, z. B.
  "Kohake Center – Berenbosteler Str. 76 B, Garbsen, Deutschland 30823") und `count`
  (Anzahl der Standorte; mindestens die Länge der Liste, größer wenn die Anzeige mehr
  Standorte nennt als Adressen angegeben sind, z. B. "an drei Standorten").
- `ContactModel` – Ansprechpartner: `id`, `role`, `name` (`NameModel`), `img`, `email`, `phone`.
- `NameModel` – Personenname: `salutation` (Anrede, z. B. Herr/Frau), `title`
  (akademischer Titel), `firstname`, `lastname`. `full` liefert die
  zusammengesetzte Anzeige inkl. Anrede und Titel (z. B. "Herr Dr. Max
  Mustermann"). Aktuell von `ContactModel` genutzt, für weitere Personen
  (z. B. Bewerber) vorgesehen.
- `AddressModel` – Anschrift aus `StreetModel`, `CityModel` und `postBox`.
  `lines(company, contact)` setzt die vollständige Postanschrift zusammen und holt
  Firmenname und Ansprechpartner aus den übergebenen Models.
- `StreetModel` – `name`, `houseNumber`.
- `CityModel` – `zipCountry`, `zip`, `city`, `country`.
- `QualificationModel` – drei Bereiche `required`, `preferred`, `personal`,
  jeweils mit `tags` und `content`.
- `CapturedContentModel` – Basisklasse für erfassten Text mit Quelle: `id`, `url`,
  `capturedAt`, `content`. Wird von `ReferenceModel` und `ImportedTextModel` geerbt,
  damit beide unabhängig voneinander eigene Zusatzfelder bekommen können.
- `ReferenceModel` (erbt `CapturedContentModel`) – Quelle einer Erfassung: `id`, `url`,
  `capturedAt`, `content`, zusätzlich `name`. Wird als Liste (`references`) direkt von
  `AppModel` geführt; erscheint in der Detail-Ansicht unter "Quellen". Beim Import der
  Firmenseiten werden zugeordnete Fotos der Ansprechpartner (`ContactModel.img`) hier als
  "Bild Ansprechpartner: <Name>" mit der Bildadresse abgelegt.
- `ImportedTextModel` (erbt `CapturedContentModel`) – ein roher, importierter Textblock
  für die Analyse-Pipeline im Editor: `id`, `url`, `capturedAt`, `content`, zusätzlich
  `supplement` (true bei Seiten der Firmen-Website: Firmenseite, Kontakt, Karriere,
  Impressum; sie werden getrennt von der Anzeige ausgewertet und füllen nur leere Felder
  oder ergänzen Neues, ohne doppelte Information). Wird als Liste
  (`importedRawData`) direkt von `AppModel` geführt. Erscheint einseitig zusätzlich in der
  Detail-"Quellen"-Liste (Anzeige-Ebene only), nie umgekehrt - `references` bleibt von
  `importedRawData` komplett unabhängig.
- `BenefitsModel` – Benefits als `tags` + `content`, gleiches Format wie ein Bereich
  von `QualificationModel`.
- `ApplicationModel` – die eigentliche Bewerbung: `status`, `appliedAt`, `channel`
  (`portal` | `email` | `phone` | `personal`), `coverLetter`, `resume`,
  `emailCoverLetter`, `signature`, `notes` (freie Notizen zur Bewerbung, Detailansicht
  Abschnitt Bewerbung), `coverLetterDraft` (Anschreiben mit KI, siehe unten), `statusHistory` (Liste
  `ApplicationStatusHistoryModel`), `history` (Liste `ApplicationHistoryModel`).
  `addStatus(status, reason)` hängt einen neuen Statuseintrag an und setzt `status`.
- `UploadFileModel` – hochgeladene Datei (`coverLetter`, `resume`, `emailCoverLetter`): `id`,
  `originalName`, `name` (selbst vergebener Name, Detailansicht Abschnitt Bewerbung; leer =
  Originalname ohne Endung), `link`. Anzeige über `displayName`, Download über `downloadName`
  (Name plus Endung des Originals), Ändern über `rename(value)`.
- `ApplicationStatusHistoryModel` – Statusänderung: `date`, `status`, `reason`.
- `ApplicationHistoryModel` – ein Kontaktereignis: `channel` plus `entry`, das je nach
  `channel` eine Instanz von `ApplicationPortalModel`, `ApplicationEmailModel`,
  `ApplicationPhoneModel` oder `ApplicationPersonalModel` enthält.
- `ApplicationPortalModel` – `date`, `portalName`, `website`, `username`, `password`
  (nur der verschlüsselte Wert), `information`.
- `ApplicationEmailModel` – `date`, `emailTo`, `emailFrom`, `subject`, `content`,
  `attachments` (Liste von Links).
- `ApplicationPhoneModel` – `date`, `phoneTo`, `phoneFrom`, `content`.
- `ApplicationPersonalModel` – `date`, `address`, `content`.

## Beziehungen

```text
AppModel
 ├─ JobModel ─ WorkModel ─ WorkDayModel (Liste)
 ├─ CompanyModel ─ AddressModel ─ StreetModel
 │              │              └ CityModel
 │              └ BranchModel
 ├─ ContactModel (Liste) ─ NameModel
 ├─ QualificationModel
 ├─ BenefitsModel
 ├─ ReferenceModel (Liste) ─ erbt CapturedContentModel
 ├─ ImportedTextModel (Liste, importedRawData) ─ erbt CapturedContentModel
 └─ ApplicationModel
     ├─ ApplicationStatusHistoryModel (Liste)
     └─ ApplicationHistoryModel (Liste)
         └─ entry: ApplicationPortalModel | ApplicationEmailModel |
                    ApplicationPhoneModel | ApplicationPersonalModel
```

## Regeln

- Änderungen an der Datenstruktur müssen hier nachgezogen werden.
- Wird eine hier dokumentierte Struktur für eine vereinbarte Änderung benötigt, aber noch nicht angelegt, muss sie entsprechend dieser Dokumentation angelegt werden.
## Server-Daten (Anmeldung, Ordner `data/`, nicht im Git, nie ausgeliefert)

- `data/accounts/index.json` – `{ emails: { <E-Mail>: <Konto-Id> }, credentials: { <Passkey-Id>: <Konto-Id> } }`
- `data/accounts/<Konto-Id>/account.json` – `{ id, email, createdAt, verifiedAt, lastLoginAt, lastSeenAt,
  documentsId, userHandle, passkeys: [{ id, publicKey (JWK), alg, counter, createdAt, lastUsedAt, name }],
  totp: { secret, enabledAt, lastStep } | null, recoveryCodes: [SHA-256-Hash],
  accessRecovery: { requestedAt, readyAt } | null, paidUntil: ISO-Zeitpunkt | null,
  paymentNotice: { paidUntil, sent } | null }` – `lastSeenAt` (höchstens stündlich) entscheidet nur bei angefangenen
  Konten (ohne zweiten Faktor) über das Löschen nach 30 Tagen; `accessRecovery` = angeforderte Wiederherstellung
  (wirksam ab `readyAt`); `paidUntil` = bezahlt bis (Admin-Seite), danach Erinnerungen (`paymentNotice.sent` =
  zuletzt verschickte: 0 = Tag 20, 1 = Tag 40, 2 = Tag 58) und Löschung 60 Tage nach Ablauf
- `data/accounts/<Konto-Id>/records.json` – abgeglichene Daten `{ records: { <id>: Datensatz wie in der
  IndexedDB }, deleted: { <id>: Zeitpunkt ms } }`
- `data/sessions.json` – `{ <SHA-256 des Cookies bm_session>: { accountId, createdAt, lastSeen, expiresAt } }`
- `data/links.json` – Links aus der E-Mail `{ <SHA-256 des Tokens>: { email, expires } }`
- `data/mail/` – Mails, wenn kein SMTP eingestellt ist (Entwicklung)
- `data/payments.json` – Bezahlbaustein: `{ <Zahlungs-Id>: { id, reference (BM-XXXXXX), customerId (Konto-Id),
  customerName, customerEmail, months, amountCents, currency, method (paypal|card|bank), provider
  (paypal|stripe|bank), purpose, description, status (created|redirected|pending|paid|cancelled|rejected),
  createdAt, paidAt, providerRef (PayPal-Order-Id / Stripe-Session-Id), message, details,
  invoice: { number, path (Jahr/Nummer.pdf), net, tax, rate } } }`
- `data/settings.json` – im Adminbereich gepflegte Einstellungen `{ values: { <Umgebungsvariable>: Wert },
  checklist: { <Schritt-Id>: Zeitpunkt } }` (Rechte 600; Werte haben Vorrang vor /etc/bewerbungsmanager.env)
- `invoices/counter.json` – letzte Rechnungsnummer je Jahr `{ "2026": 12 }`; `invoices/<Jahr>/RE-<Jahr>-00001.pdf`
- Dateien des Kontos: `documents/<documentsId>/` (mit Kennzeichen `.account`, wird nicht nach 30 Tagen gelöscht)
- Hochgeladene Dateien liegen verschlüsselt (`server/FileCrypto.js`, AES-256-GCM) mit eigenem Schlüssel je Benutzer: `documents/<Id>/.key` = `BMKEY1` | IV | Schlüssel | Tag (Hauptschlüssel, AAD `bm-user-key:<Id>`); Dateien `BMENC2` | IV (12) | Daten | Tag (16), AAD `<Id>/<Dateiname>`. Hauptschlüssel `DOCUMENTS_KEY` oder `data/documents-key.txt`; älteres `BMENC1` (nur Hauptschlüssel) wird noch gelesen. Ältere unverschlüsselte Dateien werden beim Aufräumen nachträglich verschlüsselt.

Im Browser: Jeder gespeicherte Datensatz bekommt `updatedAt` (AppDB.save, SkillDB.save); gelöschte Ids
stehen bis zum nächsten Abgleich in `localStorage.bmSyncDeleted`.

## Bestellung, E-Rechnung und Widerruf (Stand 2026-12-10)

- `data/payments.json`, je Zahlung zusätzlich: `billing` (freiwillige Rechnungsadresse `{name, company, street, zip,
  city, country, vatId}` oder null; Pflicht über 250 €), `consent` (`{terms: true, earlyStart: true, at}` - Nachweis
  der Zustimmungen bei der Bestellung), `invoice.xmlPath` (`<Jahr>/<Nummer>.xml`), `invoice.xrechnung` (true, wenn
  alle XRechnung-Angaben vorhanden waren), `withdrawal` (`{id, at}`, wenn ein Widerruf mit passender E-Mail kam).
- `data/withdrawals.json`: `{ <id>: { id, name, contract, email, reference, paymentId, emailMatches, createdAt,
  done, doneAt } }` - Widerrufe über die Widerrufsfunktion (§ 356a BGB), ohne Grund.
- `invoices/<Jahr>/<Nummer>.xml`: E-Rechnung nach EN 16931 (UBL 2.1), neben der PDF.

## Betrieb mit mehreren Prozessen / Webhosting (Stand 2026-12-11)

- `data/admin-key.txt`: Admin-Schlüssel (43 Zeichen, mode 600). `data/admin-sessions.json`: { sha256(Token): { createdAt, expires, ip } }.
- `data/cron-key.txt`: Schlüssel für /api/cron. `data/cron.json`: { lastRun, source, error, result }.
- `data/login-state.json`: { "p:<id>": angefangene Anmeldung {accountId, stage, attempts, expires, registerChallenge?, totpSecret?},
  "c:<id>": Passkey-Challenge {challenge, pending, expires}, "s:<hash>": Einrichtung bei bestehender Sitzung }.
- `<Datei>.lock/`: kurzzeitige Sperrordner (FileLock), verwaist nach 15 s.

## Kündigung und Erstattung (Stand 2026-12-12)

- `data/payments.json`, je Zahlung zusätzlich: `period` ({start, end} der freigeschalteten Zeit), `refund`
  ({id, type: "withdrawal"|"cancel", months, amountCents, status: "none"|"processing"|"open"|"failed"|"done", at,
  doneAt?, iban?, holder?, providerRefundId?, error?, manual?, correction?: {number, path, xmlPath}}).
- Konto (`data/accounts/...`): `cancelled` ({at, accessUntil, deleteData, withdrawal}) - gilt, solange
  `cancelled.accessUntil === paidUntil`; eine neue Laufzeit setzt es auf null.
- `invoices/<Jahr>/RK-<Jahr>-00001.pdf|.xml`: Rechnungskorrekturen; Zähler in counter.json unter "RK-<Jahr>".

## Anschreiben mit KI (Stand 2026-12-14)

- `application.coverLetterDraft` (je Bewerbung, null bis zum ersten Öffnen): { companyTexts: [{id, title, text, on,
  auto (Vorschlag aus Anzeige/Anforderungen/Aufgaben/Firma)}], documentIds (gewählte Unterlagen aus dem Profil, null = alle),
  subject, html (nur p/ul/li/strong/em/br), recipient (Zeilen der Anschrift), attachments, wish, withEmail (bool),
  email: {subject, text} | null (E-Mail-Anschreiben ohne Gruß/Name), createdAt, updatedAt,
  confirmedAt (PDF erzeugt und als `coverLetter` gespeichert) }.
- Datensatz `my-profile` (ProfileModel, gleicher Object Store wie die Bewerbungen, wird abgeglichen und gesichert, zählt
  nicht als Bewerbung): { firstname, lastname, street, zip, city, phone, email, signatureImage (JPEG data-URL),
  templates: [{id, name, rules (eine Regel je Zeile), layout: "din"|"modern"|"compact", fontSize: 10|11|12, closing,
  accent: "blue"|"green"|"red"|"purple"|"gray"}], activeTemplateId, documentTexts: [{id, title, text, source}],
  aiMode: "chat"|"openrouter"|"own"|"service", updatedAt }. Ältere Profile mit `rules` werden zur ersten Vorlage.
- Eigene KI-Schlüssel nur in localStorage `bm-ai-own-key` (Mistral) und `bm-ai-openrouter-key`, Modell
  `bm-ai-openrouter-model` (nicht im Profil, nicht im Abgleich).
- Konto (`data/accounts/...`): `aiCredit` { balanceCents, history: [{at, type: "topup"|"use"|"return"|"admin", cents,
  balanceCents, ref}] (letzte 200) } - KI-Guthaben (server/ai/AiCredit.js). Preis je Anschreiben AI_PRICE_CENTS (Standard 5).
- `data/payments.json`: Guthaben-Zahlungen mit `product: "credit"`, `label`, `months: 0`.

## Anschreiben: Quellen und Einstellungen (Stand 1.00.0062)

- Navigation: oben Suche & Übersicht, Kalender, + Neue Bewerbung, ⚙ Einstellungen (#/einstellungen → zuletzt
  genutzter Bereich). Einstellungen = SettingsShellView mit Menüzeile Kenntnisse (#/skills), KI & Anschreiben (#/ki,
  AiSettingsView, auch ohne Anmeldung), Daten (#/data), Konto (#/konto).
- `application.coverLetterDraft.sources`: [{ id, kind: "company"|"user", type: "company"|"job"|"requirements"|
  "benefits"|"upload"|"manual", title, generated (aufbereitet, ohne persönliche Angaben), edited (string|null),
  on, fileId?, error? }] - ersetzt `companyTexts`/`documentIds` (selbst eingefügte Firmentexte werden übernommen).
  Text für die KI = edited ?? generated (js/ui/coverletter/CoverLetterSources.js, PersonalDataFilter.js).
- Uploads: nur `application.resume[]` (PDF) als Unterlagen; gelesen beim Öffnen von "Bewerbung & Ausgabe".
- Profil `my-profile`: `aiSources` { company, job, requirements, benefits, documents } (Standard alle true).
  `documentTexts` wird nicht mehr verwendet (bleibt für ältere Daten erhalten).
- Anrede: die KI schreibt keine; die App setzt `CoverLetterPrompt.salutation(contact)` als ersten Absatz in
  Brief und E-Mail ein.
- Ab 1.00.0063: beim Lesen eines Lebenslaufs (Dateiname oder Überschrift) füllt `ProfileFromText` leere Felder in
  `my-profile` (Vor-/Nachname nur gemeinsam, PLZ/Ort nur gemeinsam, nur Kopfbereich des Textes) - vor dem Filtern.
  `ProfileModel.incomplete()` = missing() + Telefon, E-Mail, Unterschrift.
- Ab 1.00.0064: Namenserkennung mit Punkten (Kopf, Beschriftung inkl. Kontoinhaber/Unterschrift, E-Mail-Adresse,
  Häufigkeit im ganzen Text, Zeile unter "Ort, Datum"; mindestens 3 Punkte). sessionStorage `bm-profile-scanned`:
  Datei-IDs, die in dieser Sitzung schon für die Absenderangaben gelesen wurden.
- Ab 1.00.0066: Quelle `data-skills` (kind "user", type "skills", aus der Kenntnisliste `global-skills`, nur bewertete
  Stufen EXPERT/ADVANCED/BASIC); `aiSources.skills` (Standard true). Upload-Quellen tragen zusätzlich `link`
  (Zuordnung, falls sich die Datei-ID ändert). AppDB.getAll liefert `global-skills` nicht mehr als Bewerbung.
- Ab 1.00.0067: `coverLetterDraft.recipientAuto` (JSON der zuletzt von der App erzeugten Anschrift; stimmt die
  gespeicherte Anschrift damit überein, wird sie bei geänderten Firmendaten neu erzeugt). Inland: "PLZ Ort" ohne
  Länderkürzel und ohne Land (DIN 5008).
- Ab 1.00.0068: Upload-Quellen tragen `fileTitle` (zuletzt übernommener Dateiname); ist `title` gleich `fileTitle`,
  folgt die Bezeichnung dem umbenannten Dateinamen (CoverLetterSources.updateTitles).
- Ab 1.00.0069: KI-Texte in eigener Datei: `coverLetterDraft.sourcesFile` { link, originalName "ki-texte.txt" } -
  Inhalt `{ version: 1, sources: [...] }`, verschlüsselt unter documents/<Benutzer>/<GUID>.txt (SourcesStorage).
  Im Datensatz ist `sources` dann leer; nur wenn die Datei nicht geschrieben werden konnte, stehen die Texte im
  Datensatz und `sourcesPending: true`. Neue Route PUT /api/document?link=... ersetzt den Inhalt einer eigenen
  .txt-Datei (DocumentHandler.handleReplaceDocument, eigenes Limit 300/Stunde). Datensicherung/Relink nehmen die
  Datei mit (BackupFile).
- Ab 1.00.0071: Datei-Inhalt Version 2 = { version, sources, subject, html, email, wish, attachments }
  (SourcesStorage.CONTENT_KEYS); im Datensatz stehen diese Felder leer, solange die Datei aktuell ist. Version-1-
  Dateien (nur sources) werden beim nächsten Speichern ergänzt.
- Ab 1.00.0073: `job.field` (Berufsfeld, Schlüssel aus js/constants/ProfessionConstants.js FIELDS, beim Import
  aus Stellenbezeichnung und Kenntnissen erkannt; "" = unbekannt). ProfessionConstants: je Berufsfeld titles
  (Wortstämme) und skills (Kenntnisse, Gruppen in ParserConstants.TAGS). Server-Version: server/ServerVersion.js,
  im Adminbereich über /api/admin/system (version).
- Ab App 1.00.0081 / Server 1.00.0003: data/ai-usage.json { entries: [{ at, account (8 Zeichen), model, inputTokens,
  outputTokens, costCents, chargedCents }], topups: [{ id, date, amountCents, note, createdAt }] } (server/ai/AiUsageLog.js,
  nur Anfragen mit AI_API_KEY, höchstens 20000 Einträge). Einstellungen AI_COST_INPUT / AI_COST_OUTPUT (€ je 1 Mio. Tokens).
- Ab App 1.00.0082 / Server 1.00.0004: data/ai-prices.json { model, usd {key,input,output}, rate {usdPerEur,date},
  eur {input,output}, converted, source, updatedAt, checkedAt, error, history[] } (server/ai/AiPrices.js, monatlich).
- Ab Server 1.00.0006: topups[].link (optional, nur https) in data/ai-usage.json.
- Ab App 1.00.0085 / Server 1.00.0007: data/restart-plan.json { plan: { id, at, warn, leadMinutes, message, mail
  { requested, sent, failed, done }, news[], createdAt } | null, lastAnnouncedVersion, lastRestartAt }.
  localStorage `bm-notice-dismissed` = id des weggeklickten Hinweises (js/ui/ServiceNotice.js).
- Ab App 1.00.0086 / Server 1.00.0008: Konto (data/accounts/<id>) bekommt `mailOptOut: string[]` (abbestellte
  E-Mail-Arten, AccountConstants.MAIL_TOPICS, z.B. "service"; fehlt = alles an) und `mailKey` (Zufallswert für den
  Abbestell-Link "<id>.<mailKey>", beim ersten Versand angelegt). restart-plan.json: leadMinutes bis 43200 (30 Tage).
- Ab App 1.00.0088 / Server 1.00.0009: restart-plan.json zusätzlich `deploy: { mode: "now"|"warn"|"off", leadMinutes }`
  (fehlt = sofort, 10 Min.), `lastDeployAt` (Änderungszeit von tmp/deployed.txt, zuletzt verarbeitet), plan.source
  ("admin" | "deploy"). tmp/deployed.txt wird von der Plesk-Bereitstellungsaktion berührt.
- Ab App 1.00.0091 / Server 1.00.0012: data/jobboard-status.json (Arbeitsagentur-Schnittstelle): { calls, lastSuccessAt,
  fields: [Feldnamen der letzten Antwort], missing: [fehlende Felder title|company|places|description], lastErrorAt,
  lastError, lastNotFoundAt } - keine Inhalte der Anzeigen. Beispielseiten der Jobbörsen: testdata/jobboards/<kennung>/*.html.
- Ab App 1.00.0093 / Server 1.00.0014: data/import-inbox/<token>.json { url, html, aboutUrl, aboutHtml, version, createdAt }
  - Übergabe vom Lesezeichen an ein neues App-Fenster, höchstens 10 Minuten, nach dem Abholen gelöscht.
- Ab App 1.00.0094 / Server 1.00.0015: data/jobboard-samples/settings.json { enabled } und
  data/jobboard-samples/<portal>/<JJJJMMTT-hhmmss>-<kurzname>.html + .json { url, savedAt, recognized: { title, company,
  city, lines } } - Beispielseiten aus den Importen des Admins, je Portal höchstens 30.
- Ab App 1.00.0095: übernommene Texte (importedRawData, ImportedTextModel) haben zusätzlich `facts`
  { company, street, houseNumber, zip, city, country } aus den Stellendaten der Seite (JobPosting/Arbeitsagentur) oder null.
  Punkte für Firmenname/Adresse: js/constants/ScoringConstants.js, js/analysis/scoring/CompanyScorer.js.
- Ab App 1.00.0098: job.intro (string[], A Jobvorstellung), job.other (string[], G Sonstiges: Vergütung,
  Bewerbungshinweise), job.wage.tariff (string, Tarif/Eingruppierung). Einsortieren: js/analysis/parser/SectionSorter.js,
  Regeln/Punkte: js/constants/SectionSortConstants.js (neue Überschriften-Abschnitte "intro" und "other").
- Ab App 1.00.0099: contacts[].addressForm ("du" oder "" = Sie) - Anrede im Anschreiben.
- Ab App 1.00.0101 / Server 1.00.0016: data/jobboard-samples/settings.json zusätzlich { uploadEnabled }; je Seite in der
  .json `upload: { at, path }` oder `{ error, triedAt }`. Testdaten-Repository (privat): joergdeymann/BewerbungsmanagerTestdata,
  Ablage jobboards/<portal>/<name>.html + .json. Umgebung: TESTDATA_GITHUB_TOKEN, TESTDATA_GITHUB_REPO, TESTDATA_GITHUB_BRANCH.
- Ab App 1.00.0104 / Server 1.00.0019: .json einer Beispielseite zusätzlich `text` (gelesene Zeilen ohne Profil-Hinweise,
  max. 600 Zeilen à 2000 Zeichen); GET /jobboard-samples liefert statt `text` nur `textLines` (Anzahl).
- Ab App 1.00.0105 / Server 1.00.0020: Konto (data/accounts) zusätzlich `mailTest: { enabled, email, pending?: { email, codeHash, expires, tries } }`
  (Testmodus für Bewerbungs-Mails); /api/account/me liefert `mailTest: { enabled, email, pendingEmail }`. Im Browser: js/store/MailTestMode.js.
- Ab App 1.00.0110: Firma (company) zusätzlich `careerUrl` (Karriereportal, beim Import gefunden) und `emailFromImprint`
  (E-Mail nur aus dem Impressum; wird beim Ändern der E-Mail von Hand false).
- Ab App 1.00.0112: Bewerbung zusätzlich `trashedAt` (ISO-Zeitpunkt; gesetzt = im Papierkorb, nach 30 Tagen endgültig
  gelöscht - AppCache.purgeTrash beim Start). Wird wie jede Änderung abgeglichen.
- Ab App 1.00.0114 / Server 1.00.0024: Meine Angaben zusätzlich `aiShareSamples` (true = Anzeigen bei KI-Ergänzung ohne Konto
  teilen). Konto zusätzlich `aiFill: { day, count }` (Tagesgrenze). Neu data/ai-fill-samples/<stamp>-<id>.json
  { at, url (ohne Such-/Sitzungsparameter), board, text, missing, values } - ohne Konto, 90 Tage; Testdaten-Repository ki/<portal>/.
  Felder: shared/AiFieldConstants.js. Umgebung: ANTHROPIC_API_KEY, ANTHROPIC_MODEL, AI_FILL_DAILY_LIMIT, ANTHROPIC_COST_INPUT/OUTPUT.
- Ab App 1.00.0115 / Server 1.00.0025: Bewerbung zusätzlich `aiFillKey` (Kennung für "je Bewerbung einmal") und `aiFilledAt`.
  Konto `aiFill.apps` (ergänzte Bewerbungen, höchstens 2000). Neu data/ai-fill-settings.json { enabled, dailyLimit, totalDailyLimit,
  blocked: [{ id, email, at, note }], usage: { day, total } }.
- Ab Server 1.00.0026: Einträge in ai-fill-settings.json `blocked` zusätzlich `auto` (true = vom Missbrauchsschutz gesperrt, Begründung in `note`).

## data/support.json (Server 1.00.0028, server/support/SupportStore.js)
`{ tickets: [{ id, owner: "a:<Konto-ID>"|"u:<Browser-ID>", email, subject, status: "open"|"answered"|"closed", label: "urgent"|"unanswered"|"open"|"done", createdAt, updatedAt, userUnread, adminUnread, appVersion, messages: [{ from: "user"|"admin", text, at }] }] }` - Löschung 12 Monate nach updatedAt.

## data/support-presence.json (Server 1.00.0029, server/support/SupportPresence.js)
`{ owners: { "<a:Konto-ID|u:Browser-ID>": { at, window } }, staff: { "<admin|Konto-ID>": { at, name, ticket } } }` (ab Server 1.00.0030 staff statt admin) - online = höchstens 45 s (Admin 30 s) her; Einträge nach 30 Tagen entfernt.

## Support ab Server 1.00.0030
- data/support.json: je Anfrage zusätzlich `mailKey` (Abbestell-Schlüssel ohne Konto, Link "<id>.<mailKey>"), `mailOff`; Nachrichten des Supports mit `by: { id: "admin"|<Konto-ID>, name }` (nur Admin/Moderatoren sehen es).
- data/support-moderators.json: `{ moderators: [{ accountId, email, name, invitedAt, acceptedAt, notify, answers, lastAnswerAt }] }`.
- Konto: Mail-Art "support" in `mailOptOut` möglich.

## Verschlüsselung (Server 1.00.0033, server/SecretBox.js)
- data/settings.json: Werte der Art "secret" als `enc:v1:<base64>` (AES-256-GCM, AAD "settings:<KEY>").
- Konto `totp.secret` als `enc:v1:...` (AAD "totp:<Konto-ID>"), ältere Klartext-Werte werden beim Anmelden ersetzt.
- Schlüssel: data/secrets-key.txt (32 Byte Base64) oder Umgebung SECRETS_KEY.
