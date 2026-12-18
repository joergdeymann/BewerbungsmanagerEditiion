# Einrichtung auf Webhosting mit Plesk (z.B. netcup Webhosting 4000)

Kurzfassung zum Ausdrucken. Ausführlich mit Reitern: Adminbereich → `/admin/netcup-einstellungen.html`
(Knopf "netcup-Anleitung") bzw. Reiter "Einrichtung" → Schritt "Webhosting mit Plesk". Menünamen können je nach Plesk-Version leicht abweichen.

Beispiel: Subdomain `bewerbungsmanager.dd-office.de`.

1. **Subdomain** anlegen (Plesk → Websites & Domains → Subdomain hinzufügen), übergeordnete Domain `dd-office.de`
   (nicht `hosting202580.ae91b.netcup.net`), Dokumentstamm: `bewerbungsmanager.dd-office.de/public` (nicht `httpdocs`).
2. **SSL/TLS**: Let's-Encrypt-Zertifikat für die Subdomain, "HTTP auf HTTPS umleiten" an.
3. **Programm** nach `/bewerbungsmanager.dd-office.de` bringen (Plesk → Git, Repository
   `https://github.com/joergdeymann/BewerbungsmanagerEditiion.git`, Zweig `claude/URL-Importer`; oder SSH/Dateimanager).
   `server.js` liegt direkt in diesem Ordner, `public/` ist der (leere) Unterordner.
4. **Node.js** bei der Subdomain:
   - Version: neueste angebotene (mindestens 20, besser 22)
   - Anwendungsmodus: production
   - Anwendungsstamm: `/bewerbungsmanager.dd-office.de`
   - Dokumentstamm: `/bewerbungsmanager.dd-office.de/public`
   - Anwendungsstartdatei: `plesk-start.cjs`
   - Umgebungsvariablen: `HOSTING_MODE=plesk`, `APP_URL=https://bewerbungsmanager.dd-office.de`
   - "NPM install" nicht nötig. Dann aktivieren / "App neu starten".
5. **Admin-Schlüssel**: Plesk-Dateimanager → `/bewerbungsmanager.dd-office.de/data/admin-key.txt` öffnen,
   Schlüssel kopieren, `https://bewerbungsmanager.dd-office.de/admin/` öffnen und anmelden.
6. Im Adminbereich die übrigen Schritte abarbeiten (Mail: Server `mxe91d.netcup.net`, Port 465, Postfach und
   Kennwort aus Plesk → E-Mail).
7. **Werkzeuge** → "Server und regelmäßige Aufgaben": Betriebsart Webhosting, HTTPS ja, eigene IP richtig?
8. **Geplante Aufgabe** in Plesk: "URL abrufen", stündlich, Adresse aus Werkzeuge ("Adresse für Plesk").
9. Prüfen: `https://bewerbungsmanager.dd-office.de/data/settings.json` muss 404 zeigen.
10. **Datensicherung**: Plesk → Sichern und Wiederherstellen (enthält `data/`, `documents/`, `invoices/`).

Updates: Git → Pull/Bereitstellen. Bereitstellungsaktion in Plesk (Git → Zusätzliche Bereitstellungsaktionen):
`touch tmp/deployed.txt` - was danach passiert (sofort neu starten, mit Hinweis nach X Minuten, gar nicht), steht im
Adminbereich unter Version → "Nach einem Push". Ohne diese Aktion: im Adminbereich unter Version neu starten oder
Node.js → "App neu starten".
Nicht verfügbar: Chrome auf dem Server (LinkedIn) – Bookmarklet nutzen.

Optional - **Testdaten-Repository** (gesammelte Beispielseiten der Jobbörsen automatisch ins private Repository
`joergdeymann/BewerbungsmanagerTestdata`): GitHub → Profilbild → Settings → Developer settings → Fine-grained tokens,
nur dieses Repository, "Contents: Read and write", mit Ablaufdatum. In Plesk bei Node.js als Umgebungsvariable
`TESTDATA_GITHUB_TOKEN` eintragen (GitHub-"Secrets" sieht der Server nicht), optional `TESTDATA_GITHUB_REPO`
(Standard `joergdeymann/BewerbungsmanagerTestdata`) und `TESTDATA_GITHUB_BRANCH` (Standard `main`), App neu starten.
Ausführlich mit Prüfknopf: Adminbereich → Einrichtung → "Testdaten-Repository".
