// admin/SetupSteps.js
/**
 * Inhalt der Einrichtungsanleitung im Adminbereich (Reiter "Einrichtung"): je Schritt Titel, kurze Einleitung,
 * Anleitung Schritt für Schritt, dazugehörige Einstellungen (group, siehe server/admin/SettingsDefinitions.js)
 * und Prüfknöpfe. Texte hier anpassen; {{APP_URL}} wird durch die eingestellte Adresse ersetzt.
 *
 * Bausteine in den Texten: <pre data-copy>Befehl</pre> bekommt einen Knopf "Kopieren".
 */
export const SETUP_STEPS = [
    {
        id: "overview",
        title: "Überblick",
        intro: "Diese Anleitung führt dich einmal durch alles, was das Programm nicht selbst einstellen kann. Arbeite die Schritte der Reihe nach ab und hake jeden ab, wenn er erledigt ist. Einstellungen trägst du direkt hier ein - sie gelten sofort, ein Neustart ist nicht nötig.",
        steps: [
            "<strong>Zwei Wege:</strong> Webhosting mit Plesk (z.B. netcup Webhosting 4000) &rarr; Schritt \"Webhosting mit Plesk\", die Schritte \"Eigener Server\" und \"nginx und HTTPS\" überspringen. Eigener Server (VPS) &rarr; umgekehrt.",
            "Die Server-Schritte machst du einmal (in Plesk bzw. per SSH), alles danach hier im Adminbereich.",
            "Grüner Punkt = alle Pflichtangaben eines Schritts sind eingetragen; Haken = von dir als erledigt markiert.",
            "Hier gespeicherte Werte haben Vorrang vor der Einstellungsdatei <code>/etc/bewerbungsmanager.env</code>. Mit \"Entfernen\" gilt wieder der Wert aus der Datei.",
            "Kennwörter und Schlüssel werden nie angezeigt (nur die letzten 4 Zeichen). Leeres Feld beim Speichern = unverändert.",
            "Die gleiche Liste gibt es zum Ausdrucken in <code>dok/TODO-Einrichtung.md</code>."
        ]
    },
    {
        id: "hosting",
        title: "Webhosting mit Plesk",
        intro: "Für Webhosting mit Node.js (netcup Webhosting 4000 oder größer). Plesk startet das Programm selbst (Passenger) und sorgt für HTTPS - ein eigenes nginx und ein Dienst sind nicht nötig. Die Bezeichnungen der Menüs können je nach Plesk-Version leicht abweichen.",
        steps: [
            "<strong>Ausführliche Anleitung mit deinen netcup-Werten:</strong> Knopf \"netcup-Anleitung öffnen\" unten (Seite <code>/admin/netcup-einstellungen.html</code>).",
            "<strong>Subdomain anlegen:</strong> Plesk &rarr; Websites &amp; Domains &rarr; \"Subdomain hinzufügen\", übergeordnete Domain <code>dd-office.de</code> (nicht die netcup-Adresse), z.B. <code>bewerbungsmanager.dd-office.de</code>. Als Dokumentstamm <code>bewerbungsmanager.dd-office.de/public</code> eintragen - nicht <code>httpdocs</code>.",
            "<strong>HTTPS:</strong> bei der Subdomain \"SSL/TLS-Zertifikate\" &rarr; kostenloses Let's-Encrypt-Zertifikat holen und \"HTTP auf HTTPS umleiten\" einschalten.",
            "<strong>Programm hochladen</strong> in den Ordner <code>/bewerbungsmanager.dd-office.de</code> (nicht in public!): in Plesk unter \"Git\" das Repository <code>https://github.com/joergdeymann/BewerbungsmanagerEditiion.git</code> mit dem Zweig <code>claude/URL-Importer</code> und diesem Zielordner eintragen - oder per SSH/Dateimanager. Danach liegt <code>server.js</code> direkt in diesem Ordner und <code>public/</code> ist ein Unterordner.",
            "<strong>Node.js einschalten:</strong> bei der Subdomain &rarr; \"Node.js\". Node.js-Version: die neueste angebotene (mindestens 20, besser 22). Anwendungsmodus: production. Anwendungsstamm: <code>/bewerbungsmanager.dd-office.de</code>. Dokumentstamm: <code>/bewerbungsmanager.dd-office.de/public</code>. Anwendungsstartdatei: <code>plesk-start.cjs</code>. \"NPM install\" ist nicht nötig (keine Zusatzpakete).",
            "<strong>Umgebungsvariablen</strong> (bei Node.js &rarr; \"Benutzerdefinierte Umgebungsvariablen\"):<pre data-copy>HOSTING_MODE=plesk\nAPP_URL=https://bewerbungsmanager.dd-office.de</pre>Danach \"Node.js aktivieren\" bzw. \"App neu starten\". Alles Weitere trägst du hier im Adminbereich ein.",
            "<strong>Admin-Schlüssel:</strong> Beim ersten Start legt das Programm <code>data/admin-key.txt</code> an. Im Plesk-Dateimanager <code>/bewerbungsmanager.dd-office.de/data/admin-key.txt</code> öffnen, den Schlüssel kopieren und unter <code>https://bewerbungsmanager.dd-office.de/admin/</code> anmelden. Den Schlüssel wie ein Kennwort behandeln; erneuern unter Werkzeuge.",
            "<strong>Prüfen</strong> unter Werkzeuge &rarr; \"Server und regelmäßige Aufgaben\": Betriebsart \"Webhosting\", HTTPS ja, \"Deine IP laut Server\" ist deine echte IP (z.B. mit einer IP-Anzeige-Seite vergleichen). Steht dort eine interne Adresse (127.0.0.1, 10.x), bitte melden - dann gelten die Begrenzungen für alle Besucher gemeinsam.",
            "<strong>Geschützte Ordner prüfen:</strong> <code>https://bewerbungsmanager.dd-office.de/data/settings.json</code> muss \"404\" zeigen. Die Ordner <code>data/</code>, <code>documents/</code> und <code>invoices/</code> liegen außerhalb von public und werden nur über das Programm (mit Prüfung) ausgeliefert.",
            "<strong>Regelmäßige Aufgaben</strong> (Erinnerungen, Löschfristen): Plesk &rarr; Websites &amp; Domains &rarr; \"Geplante Aufgaben\" &rarr; \"Aufgabe hinzufügen\" &rarr; \"URL abrufen\", stündlich. Die Adresse steht unter Werkzeuge (\"Adresse für Plesk\"); was dabei passiert, erklärt dort \"Was passiert beim stündlichen Aufräumen?\".",
            "<strong>Updates:</strong> neue Version per Git in Plesk abrufen (\"Pull\"/\"Bereitstellen\") bzw. hochladen, dann bei Node.js \"App neu starten\". Die Ordner <code>data/</code>, <code>documents/</code>, <code>invoices/</code> bleiben dabei erhalten.",
            "<strong>Datensicherung:</strong> Plesk &rarr; \"Sichern und Wiederherstellen\" (sichert die Dateien der Subdomain mit <code>data/</code>, <code>documents/</code>, <code>invoices/</code>), zusätzlich ab und zu herunterladen.",
            "<strong>Nicht möglich auf Webhosting:</strong> Chrome auf dem Server (LinkedIn-Abruf) - der Abruf über das Bookmarklet funktioniert weiter."
        ],
        actions: ["netcup-guide"]
    },
    {
        id: "server",
        title: "Eigener Server (nur VPS)",
        intro: "Nur für einen eigenen Server (VPS oder Root-Server). Bei Webhosting mit Plesk diesen Schritt und \"nginx und HTTPS\" überspringen.",
        steps: [
            "<strong>Server buchen:</strong> netcup Kundencenter (CCP) &rarr; Produkte &rarr; VPS oder Root-Server, Betriebssystem Debian 12 oder Ubuntu 24.04.",
            "<strong>Vertrag zur Auftragsverarbeitung (AVV)</strong> abschließen: CCP &rarr; Stammdaten &rarr; Auftragsverarbeitung. Pflicht nach DSGVO.",
            "<strong>Domain</strong> auf den Server zeigen lassen: CCP &rarr; Domains &rarr; DNS, A-Eintrag (und AAAA für IPv6) mit der IP des Servers.",
            "Per SSH anmelden und <strong>Node.js 22</strong> installieren:<pre data-copy>curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -\nsudo apt install -y nodejs git\nnode -v</pre>",
            "<strong>Programm einrichten:</strong><pre data-copy>sudo useradd --system --home /opt/bewerbungsmanager --shell /usr/sbin/nologin bewerbung\nsudo git clone https://github.com/joergdeymann/BewerbungsmanagerEditiion.git /opt/bewerbungsmanager\ncd /opt/bewerbungsmanager && sudo mkdir -p documents data invoices && sudo touch error.log\nsudo chown -R bewerbung:bewerbung /opt/bewerbungsmanager</pre>",
            "<strong>Einstellungsdatei</strong> anlegen (mindestens APP_URL; den Rest kannst du hier im Adminbereich pflegen):<pre data-copy>sudo cp dok/bewerbungsmanager.env.example /etc/bewerbungsmanager.env\nsudo chmod 600 /etc/bewerbungsmanager.env\nsudo nano /etc/bewerbungsmanager.env</pre>",
            "<strong>Dienst</strong> einrichten und starten:<pre data-copy>sudo cp dok/bewerbungsmanager.service /etc/systemd/system/\nsudo systemctl daemon-reload\nsudo systemctl enable --now bewerbungsmanager\nsystemctl status bewerbungsmanager</pre>",
            "<strong>Firewall:</strong> nur SSH, 80 und 443 offen - Port 3000 nicht:<pre data-copy>sudo ufw allow OpenSSH\nsudo ufw allow 80,443/tcp\nsudo ufw enable</pre>",
            "<strong>Datensicherung</strong> einrichten: täglich <code>data/</code> (Konten, Zahlungen, Einstellungen), <code>documents/</code> (Dateien) und <code>invoices/</code> (Rechnungen) sichern, z.B. netcup-Snapshots oder <code>restic</code> auf ein anderes Ziel."
        ]
    },
    {
        id: "webserver",
        title: "nginx und HTTPS (nur VPS)",
        intro: "Nur für einen eigenen Server: nginx nimmt die Anfragen an, sorgt für HTTPS und leitet an das Programm weiter. Beim Webhosting macht das Plesk.",
        steps: [
            "Installieren:<pre data-copy>sudo apt install -y nginx certbot python3-certbot-nginx</pre>",
            "Vorlage kopieren und <strong>Variante B</strong> verwenden (Variante A auskommentieren, Domain eintragen):<pre data-copy>sudo cp /opt/bewerbungsmanager/dok/nginx-bewerbungsmanager.conf /etc/nginx/sites-available/bewerbungsmanager\nsudo nano /etc/nginx/sites-available/bewerbungsmanager\nsudo ln -s /etc/nginx/sites-available/bewerbungsmanager /etc/nginx/sites-enabled/\nsudo nginx -t && sudo systemctl reload nginx</pre>",
            "Prüfen, dass die Zeile <code>proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;</code> drin ist - ohne sie wäre jeder Besucher Admin.",
            "<strong>Zertifikat</strong> holen (erneuert sich danach von selbst):<pre data-copy>sudo certbot --nginx -d bewerbung.example.de</pre>",
            "<strong>Protokolle</strong> nach 14 Tagen löschen (so steht es in der Datenschutzerklärung): in <code>/etc/logrotate.d/nginx</code> muss <code>rotate 14</code> bei <code>daily</code> stehen.",
            "Im Browser <code>https://bewerbung.example.de</code> öffnen - die App erscheint."
        ]
    },
    {
        id: "basis",
        group: "basis",
        title: "Adresse der App",
        intro: "Die öffentliche Adresse wird für Links in E-Mails, für Passkeys und für die Rückkehr von PayPal und Stripe gebraucht.",
        steps: [
            "Adresse genau so eintragen, wie sie im Browser steht, mit <code>https://</code> und ohne / am Ende.",
            "Passkeys gelten für diese Adresse. Wird sie später geändert, müssen alle Nutzer ihren Passkey neu einrichten - also gleich die endgültige Domain nehmen.",
            "Port und Adresse, auf denen Node lauscht (HOST/PORT), stehen in der Einstellungsdatei und brauchen einen Neustart: <code>sudo systemctl restart bewerbungsmanager</code>. Beim Webhosting mit Plesk spielen sie keine Rolle; dort steht APP_URL bei den Umgebungsvariablen von Node.js."
        ],
        runtime: true
    },
    {
        id: "mail",
        group: "mail",
        title: "E-Mail-Versand",
        intro: "Für Anmeldelinks, Erinnerungen, Bankdaten bei Überweisung und Rechnungen.",
        steps: [
            "Postfach anlegen, z.B. <code>bewerbung@example.de</code>: netcup CCP &rarr; Produkte &rarr; dein Webhosting/Mail-Paket &rarr; E-Mail.",
            "Den <strong>Mailserver</strong> ablesen (steht beim Postfach, z.B. <code>mxf9a1.netcup.net</code>) und unten eintragen, dazu Postfach und Kennwort.",
            "Speichern, dann <strong>Testmail</strong> an dich selbst schicken.",
            "Als <strong>Absender</strong> die Adresse des Postfachs mit einem Namen eintragen, z.B. <code>Bewerbungsmanager - Jörg Deymann &lt;info@dd-office.de&gt;</code>. Die <strong>Unterschrift</strong> (\"Ihr Bewerbungsmanager-Team\" ...) kommt automatisch aus Name/Firma und Adresse der App, oder aus dem Feld \"Unterschrift der Mails\".",
            "<strong>Damit Mails nicht im Spam landen</strong> (WEB.DE verlangt DKIM): netcup CCP &rarr; Domains &rarr; Lupe bei der Domain &rarr; DNS. Dort anlegen bzw. prüfen:<br><code>@ TXT v=spf1 mx a include:_spf.webhosting.systems ~all</code><br><code>key1._domainkey CNAME key1._domainkey.webhosting.systems</code><br><code>key2._domainkey CNAME key2._domainkey.webhosting.systems</code><br><code>_dmarc TXT v=DMARC1; p=none; rua=mailto:dmarc@deine-domain.de</code> (Adresse frei wählbar, muss existieren; an sie gehen die DMARC-Berichte - ohne <code>rua=...</code> geht es auch)<br>In Plesk zusätzlich: E-Mail &rarr; Mail-Einstellungen &rarr; \"DKIM zum Signieren ausgehender E-Mails verwenden\" (falls angeboten). Danach mit \"Spam-Schutz prüfen\" kontrollieren (DNS-Änderungen brauchen bis zu einigen Stunden).",
            "<strong>Fehler \"Dem Zertifikat wird nicht vertraut\" / \"self-signed certificate\" am eigenen PC:</strong> Meist prüft ein Virenscanner (Avast, AVG, Kaspersky, ESET, Bitdefender ...) verschlüsselte Mails und schiebt ein eigenes Zertifikat dazwischen. Lösungen: im Virenscanner das Prüfen von Mails (SMTP/\"E-Mail-Schutz\") abschalten, oder Node ab Version 22.15 verwenden (vertraut dann dem Windows-Zertifikatspeicher), oder das Zertifikat des Virenscanners als PEM exportieren und unten bei \"Zertifikat (PEM-Datei)\" den Pfad eintragen. Auf dem netcup-Server tritt das nicht auf - dort das Feld leer lassen."
        ],
        actions: ["test-mail", "mail-dns"]
    },
    {
        id: "legal",
        group: "legal",
        title: "Impressum und Datenschutz",
        intro: "Diese Angaben erscheinen im Impressum, in der Datenschutzerklärung, einzeilig im Footer und auf jeder Rechnung.",
        steps: [
            "Name bzw. Firma, Anschrift und E-Mail eintragen.",
            "Die Seiten ansehen: keine gelb markierten Stellen mehr. <a href=\"/#/impressum\" target=\"_blank\">Impressum</a> · <a href=\"/#/datenschutz\" target=\"_blank\">Datenschutz</a>",
            "Texte bei Bedarf anpassen: <code>legal/impressum.html</code>, <code>legal/datenschutz.html</code>.",
            "Das <strong>Telefon</strong> ist für E-Rechnungen im Format XRechnung Pflicht (siehe Schritt \"Steuer und Rechnungen\").",
            "<strong>Rechtlich prüfen lassen</strong> (Anwalt, IHK oder Händlerbund), besonders vor dem Verkauf - zusammen mit AGB und Widerrufsbelehrung (nächster Schritt)."
        ],
        actions: ["legal-pages"]
    },
    {
        id: "terms",
        title: "AGB und Widerruf",
        intro: "Für den Verkauf der Laufzeit gibt es eine einfache AGB, eine Widerrufsbelehrung mit Muster-Widerrufsformular und die vorgeschriebene Schaltfläche \"Vertrag widerrufen\". Die Texte sind ein MUSTER als Ausgangspunkt.",
        warning: "<strong>Muss angepasst werden:</strong> AGB und Widerrufsbelehrung sind einfache Muster und keine Rechtsberatung. Vor der ersten echten Zahlung an deine Situation anpassen und rechtlich prüfen lassen (Anwalt, IHK, Händlerbund oder ein Rechtstexte-Dienst). Erst danach diesen Schritt abhaken.",
        steps: [
            "<strong>AGB lesen und anpassen:</strong> Datei <code>legal/agb.html</code>. Name, Anschrift, Preis, Steuerhinweis und Laufzeiten werden automatisch aus den Einstellungen eingesetzt. Zu prüfen sind z.B. Leistungsbeschreibung, Verfügbarkeit, Löschfristen und Haftung.",
            "<strong>Widerrufsbelehrung anpassen:</strong> Datei <code>legal/widerruf.html</code> - folgt dem gesetzlichen Muster für Dienstleistungen mit dem seit 19.06.2026 nötigen Hinweis auf die Online-Widerrufsfunktion (§ 356a BGB).",
            "Nach jeder Änderung das <strong>Stand-Datum</strong> anpassen (Schritt \"Impressum und Datenschutz\", Feld \"Stand\").",
            "<strong>Bestellablauf</strong> (schon eingebaut): Vor dem Bezahlen bestätigt der Kunde die AGB und - getrennt davon - dass die Leistung sofort beginnen soll und er bei einem Widerruf anteilig zahlt (Wertersatz). Der Knopf heißt \"Zahlungspflichtig bestellen\" (§ 312j BGB). Laufzeit, Gesamtpreis und Steuer stehen direkt darüber.",
            "<strong>Bestellbestätigung</strong> (schon eingebaut): Der Kunde bekommt per Mail den Vertragstext mit AGB und Widerrufsbelehrung als Anhang - bei Überweisung sofort, bei PayPal/Karte mit der Zahlungsbestätigung.",
            "<strong>Widerrufsfunktion</strong> (schon eingebaut): Unten auf jeder Seite steht \"Vertrag widerrufen\" - auch ohne Anmeldung. Der Kunde gibt Name, Vertrag und E-Mail an und klickt \"Widerruf bestätigen\"; er bekommt sofort eine Eingangsbestätigung mit Datum und Uhrzeit, du eine Kopie.",
            "<strong>Kündigen im Konto</strong> (schon eingebaut): Der Kunde kündigt auf der Konto-Seite. Innerhalb von 14 Tagen nach der Bestellung = Widerruf, voller Betrag zurück, Nutzung endet sofort. Danach: angefangener Monat bleibt nutzbar, je voller Restmonat halber Monatspreis zurück. PayPal und Karte (Stripe) werden automatisch erstattet; Überweisungen zahlst du selbst zurück: Der Kunde muss dafür Kontoinhaber und IBAN angeben (ohne Kontoangaben weist ihn ein Hinweis darauf hin, dass dann keine Rückzahlung möglich ist und die gesetzliche Pflicht dazu nicht erfüllt werden kann). Unter \"Zahlungen &amp; Rechnungen\" stehen je Erstattung die Daten zum Kopieren und ein GiroCode - mit der App Sparkasse scannen, mit pushTAN freigeben, dann \"Überwiesen\". Zu jeder Erstattung entsteht eine Rechnungskorrektur RK-… (PDF + E-Rechnung) für den Kunden und als Kopie für dich. Die Daten bleiben nach dem Ende 60 Tage erhalten, das Konto kann in der Zeit wieder verlängert werden.",
            "<strong>Widerruf bearbeiten:</strong> Reiter \"Zahlungen &amp; Rechnungen\" &rarr; \"Widerrufe\". Innerhalb von 14 Tagen erstatten (über dieselbe Zahlungsart, z.B. im PayPal-Konto \"Rückzahlung\"), dabei darf der Anteil für die schon genutzte Zeit einbehalten werden. Dann als erledigt markieren. Eine Gutschrift/Stornorechnung erstellst du bei Bedarf selbst.",
            "Bezahlt wird nur mit Konto, die Kunden sind meist Verbraucher. Geschäftskunden (B2B) haben kein Widerrufsrecht - die Funktion steht trotzdem für alle bereit."
        ],
        actions: ["terms-pages"]
    },
    {
        id: "tax",
        group: "tax",
        title: "Steuer und Rechnungen",
        intro: "Zu jeder bezahlten Laufzeit erstellt das Programm automatisch eine Rechnung als PDF und als E-Rechnung (XML), schickt beides dem Kunden, eine Kopie an dich und legt eine Ausfertigung in invoices/ ab (nur für dich erreichbar).",
        steps: [
            "<strong>Umsatzsteuer wählen:</strong> Regelbesteuert &rarr; 19 %. Mit Kleinunternehmerregelung (§ 19 UStG) &rarr; 0 % - dann steht auf der Rechnung \"Kein Ausweis der Umsatzsteuer gemäß § 19 UStG\". Wer als Kleinunternehmer trotzdem 19 % ausweist, schuldet die Steuer trotzdem (§ 14c UStG). Im Zweifel Steuerberater oder Finanzamt fragen.",
            "Der Preis (Schritt \"Preise\") ist der <strong>Endpreis inkl. Umsatzsteuer</strong>; Netto und Steuer werden auf der Rechnung herausgerechnet.",
            "Steuernummer bzw. USt-IdNr. eintragen.",
            "Mit <strong>\"Musterrechnung ansehen\"</strong> prüfen, ob alle Angaben stimmen.",
            "Rechnungen liegen unter <code>invoices/&lt;Jahr&gt;/RE-&lt;Jahr&gt;-00001.pdf</code>, fortlaufend nummeriert. Sie bleiben auch erhalten, wenn ein Konto gelöscht wird - gesetzliche Aufbewahrungspflicht. Den Ordner in die Datensicherung aufnehmen.",
            "<strong>Anschrift des Kunden:</strong> Bis 250 € brutto genügt eine Kleinbetragsrechnung (§ 33 UStDV) - ohne Anschrift des Kunden. Bei 2 € je Monat und höchstens 24 Monaten ist das immer der Fall. Wer mehr bestellt, muss die Rechnungsadresse angeben (prüft das Programm). Freiwillig kann jeder Kunde eine Rechnungsadresse angeben, z.B. für seine Steuererklärung.",
            "<strong>E-Rechnung:</strong> Jede Rechnung gibt es zusätzlich als XML nach EN 16931 (UBL). Pflicht ist das nur zwischen Unternehmen und erst ab 2027/2028 - an Privatkunden und als Kleinbetragsrechnung bis 250 € nicht. Kleinunternehmer müssen keine E-Rechnungen ausstellen.",
            "Sind alle Angaben da, ist die E-Rechnung eine <strong>XRechnung 3.0</strong>. Dafür braucht es zusätzlich dein Telefon, PLZ und Ort im Format \"12345 Musterstadt\" und vom Kunden PLZ und Ort (Rechnungsadresse). Fehlt etwas, bleibt es eine E-Rechnung nach EN 16931 ohne die deutschen Zusatzregeln. Was fehlt, zeigt \"E-Rechnung prüfen\".",
            "<strong>Kopie an dich:</strong> Jede Rechnung (PDF und XML) geht zusätzlich an die Adresse \"Rechnungskopie an\" - z.B. das Postfach für deine Buchhaltung. Die XML kannst du mit einem E-Rechnungs-Prüfprogramm (z.B. dem KoSIT-Validator) kontrollieren.",
            "Die E-Rechnungen liegen neben den PDFs: <code>invoices/&lt;Jahr&gt;/RE-&lt;Jahr&gt;-00001.xml</code>."
        ],
        actions: ["invoice-preview", "einvoice-check"]
    },
    {
        id: "price",
        group: "price",
        title: "Preise und Laufzeit",
        intro: "Der Kunde wählt die Monate, der Betrag ergibt sich aus Monate × Preis je Monat.",
        steps: [
            "Preis in Cent eintragen (200 = 2,00 €, Endpreis inkl. Umsatzsteuer).",
            "Gebühren je Zahlung bedenken: PayPal 2,99 % + 0,39 €, Stripe 1,5 % + 0,25 € (Standardkarten aus dem EWR). Bei 1 Monat für 2 € bleiben bei PayPal rund 1,55 €. Eine Mindestlaufzeit von z.B. 3 Monaten lohnt sich.",
            "Erinnerungen bei abgelaufener Zahlung gehen an Tag 20, 40 und 58 raus, an Tag 60 wird das Konto gelöscht. Zusatztext für diese Mails optional."
        ]
    },
    {
        id: "paypal",
        group: "paypal",
        title: "PayPal",
        intro: "PayPal deckt das PayPal-Konto und - ohne Stripe - auch die Kreditkarte als Gastzahlung ab.",
        steps: [
            "<strong>PayPal-Geschäftskonto</strong> anlegen (kostenlos) oder Privatkonto umwandeln: <a href=\"https://www.paypal.com/de/business\" target=\"_blank\" rel=\"noopener\">paypal.com/de/business</a>.",
            "Im Entwicklerbereich anmelden: <a href=\"https://developer.paypal.com/dashboard/applications\" target=\"_blank\" rel=\"noopener\">developer.paypal.com &rarr; Apps &amp; Credentials</a>. Oben zwischen <strong>Sandbox</strong> (Test) und <strong>Live</strong> umschalten - erst Sandbox.",
            "<strong>\"Create App\"</strong> klicken, Namen vergeben (z.B. Bewerbungsmanager), Typ \"Merchant\". <strong>Client ID</strong> und <strong>Secret</strong> unten bei <strong>\"Sandbox: ...\"</strong> eintragen, Modus \"Sandbox\", speichern, \"Verbindung prüfen\".",
            "In der App &rarr; <strong>Webhooks &rarr; Add Webhook</strong>: URL <code>{{APP_URL}}/api/payment/webhook/paypal</code>, Ereignisse <code>Checkout order approved</code> und <code>Payment capture completed</code>. Die angezeigte <strong>Webhook ID</strong> unten eintragen.",
            "<strong>Testkauf:</strong> developer.paypal.com &rarr; Testing Tools &rarr; Sandbox Accounts, mit dem Personal-Konto in der App unter \"Konto\" eine Laufzeit kaufen.",
            "<strong>Live-Daten:</strong> im Entwicklerbereich oben auf Live umschalten, dort ebenfalls eine App und einen Webhook anlegen, die Daten bei <strong>\"Live: ...\"</strong> eintragen. Beide Sätze bleiben gespeichert - der <strong>Modus</strong> schaltet jederzeit zwischen Test (Spielgeld) und echten Zahlungen um. Im Testbetrieb sehen Kunden einen Hinweis, Rechnungen heißen TEST-... und zählen nicht zu den echten Nummern."
        ],
        actions: ["check-paypal"]
    },
    {
        id: "stripe",
        group: "stripe",
        title: "Stripe (optional)",
        intro: "Stripe ist ein Zahlungsdienstleister für Kreditkarten (und Apple Pay, Google Pay ...), ohne Kundenkonto. Ohne Stripe läuft \"Mit Kreditkarte bezahlen\" über PayPal.",
        steps: [
            "Konto anlegen: <a href=\"https://dashboard.stripe.com/register\" target=\"_blank\" rel=\"noopener\">dashboard.stripe.com</a> - Angaben zur Person/Firma, Bankkonto für Auszahlungen, Identitätsprüfung.",
            "Entwickler &rarr; <strong>API-Schlüssel</strong>: im Testmodus den geheimen Schlüssel <code>sk_test_...</code> bei <strong>\"Test: ...\"</strong> eintragen, im Live-Modus <code>sk_live_...</code> bei <strong>\"Live: ...\"</strong>. Der <strong>Modus</strong> wählt, welcher gilt. Speichern, \"Verbindung prüfen\".",
            "Entwickler &rarr; <strong>Webhooks</strong> &rarr; Endpunkt hinzufügen: URL <code>{{APP_URL}}/api/payment/webhook/stripe</code>, Ereignisse <code>checkout.session.completed</code> und <code>checkout.session.async_payment_succeeded</code>. Das <strong>Signatur-Geheimnis</strong> (<code>whsec_...</code>) unten eintragen.",
            "Einstellungen &rarr; Zahlungsmethoden: gewünschte Arten einschalten (Karte, ggf. Apple/Google Pay).",
            "Testkauf mit der Testkarte <code>4242 4242 4242 4242</code>, beliebiges Datum in der Zukunft, beliebige Prüfziffer.",
            "Für Live und Test je einen Webhook anlegen (gleiche URL) und die Signatur beim passenden Satz eintragen. Umschalten jederzeit über den Modus."
        ],
        actions: ["check-stripe"]
    },
    {
        id: "bank",
        group: "bank",
        title: "Überweisung",
        intro: "Der Kunde bekommt Bankdaten, Betrag und Verwendungszweck (mit Kennung BM-XXXXXX) angezeigt und per Mail, dazu einen GiroCode für die Banking-App.",
        steps: [
            "Kontoinhaber und IBAN eintragen (die IBAN wird geprüft), BIC und Bank optional.",
            "<strong>Im Alltag:</strong> Kontoauszug ansehen &rarr; Verwendungszweck enthält die Kennung <code>BM-XXXXXX</code> &rarr; Reiter <strong>Zahlungen</strong> &rarr; \"Eingang bestätigen\". Dann wird freigeschaltet, die Rechnung erstellt und der Kunde bekommt eine Mail.",
            "Kam nichts an: \"Ablehnen\" - der Kunde bekommt eine Mail."
        ]
    },
    {
        id: "ai",
        group: "ai",
        title: "KI für Anschreiben (optional)",
        intro: "Unter \"Bewerbung & Ausgabe\" erstellt die App Anschreiben mit KI. Ohne Einstellung geht das kostenlos über einen KI-Chat (kopieren und einfügen) oder mit einem eigenen Schlüssel des Benutzers. Mit deinem Schlüssel bekommen angemeldete Kunden die KI direkt in der App und bezahlen sie aus einem KI-Guthaben (aufladen mit 5, 10 oder 20 € über PayPal, Karte oder Überweisung, mit Rechnung).",
        steps: [
            "Konto bei Mistral (Frankreich, EU) anlegen: <a href=\"https://console.mistral.ai\" target=\"_blank\" rel=\"noopener\">console.mistral.ai</a>. Alle Einstellungen liegen im <strong>Admin</strong>-Bereich (<a href=\"https://admin.mistral.ai\" target=\"_blank\" rel=\"noopener\">admin.mistral.ai</a>, Menü links). Den früheren Tarif \"Scale\" gibt es nicht mehr - bezahlt wird mit <strong>Pay-as-you-go</strong> aus vorab gekauften Credits.",
            "<strong>Abrechnung &rarr; Abrechnung:</strong> Zahlungsart und Rechnungsangaben (Firma, USt-IdNr.) hinterlegen und Credits kaufen, z.B. 10 € - reicht für mehrere tausend Anschreiben.",
            "<strong>Abrechnung &rarr; Abonnement:</strong> unter \"Pay-as-you-go &amp; Ausgabenlimit\" muss <strong>API Pay-as-you-go</strong> auf \"Aktiv\" stehen. \"Pay-as-you-go für Vibe\" bleibt aus (Vibe ist der Chat von Mistral, nicht nötig). <strong>Monatliches Ausgabenlimit</strong> einschalten, Betrag eintragen (z.B. 10 EUR) und \"Limit aktualisieren\" klicken.",
            "<strong>API &rarr; Datenschutz:</strong> die Nutzung der Daten zum Training der Modelle ausschalten - wichtig, weil Auszüge aus Lebensläufen deiner Kunden an Mistral gehen. Unter Vibe &rarr; Datenschutz ist dafür nichts nötig.",
            "<strong>API &rarr; API-Schlüssel &rarr; \"Neuer Schlüssel\":</strong> Name z.B. \"Bewerbungsmanager\", Ablaufdatum frei lassen (sonst hört die KI an dem Tag auf). Den Schlüssel sofort kopieren - Mistral zeigt ihn nur einmal.",
            "Schlüssel unten bei \"Mistral: API-Schlüssel\" eintragen und <strong>Speichern</strong>. Erst dann sehen die Kunden den Reiter \"KI-Guthaben\" und die Option \"KI des Bewerbungsmanagers\". Kontrolle bei Mistral: <strong>API &rarr; Nutzung</strong> zeigt die Kosten, <strong>Abrechnung &rarr; Limits</strong> bzw. <strong>API &rarr; Anfragebegrenzungen</strong> die Grenzen.",
            "Kosten: mistral-small-latest kostet je Anschreiben grob 0,1 bis 0,3 Cent. Was dir nach Umsatzsteuer, Gebühr (bei 5 € über PayPal 0,54 €) und Mistral je Aufladung bleibt, zeigt der Rechner unter \"Preis je Anschreiben\" - er rechnet beim Tippen mit. Ein Ausgabenlimit kannst du bei Mistral unter Billing setzen.",
            "<strong>Claude für \"Fehlende Felder mit KI ergänzen\" (optional, beim Import):</strong> eigenes Konto in der Claude Console anlegen: <a href=\"https://console.anthropic.com\" target=\"_blank\" rel=\"noopener\">console.anthropic.com</a>. Wichtig: ein Abo Claude Pro (z.B. über Apple) enthält <strong>keine</strong> API - die API wird dort getrennt im Voraus bezahlt (Plans &amp; Billing &rarr; Credits kaufen, z.B. 5 $; Ausgabenlimit unter Limits setzen).",
            "In der Console <strong>API Keys &rarr; Create Key</strong>, Name z.B. \"Bewerbungsmanager\", Schlüssel sofort kopieren und unten bei <strong>\"Claude: API-Schlüssel\"</strong> eintragen und speichern. Den Schlüssel nie in einen Chat kopieren. Ein Auslesen kostet mit claude-haiku grob 0,1 bis 0,5 Cent; Grenzen und Sperren stellst du im Adminbereich &rarr; KI ein.",
            "<strong>Widerruf / Restguthaben:</strong> Will ein Kunde Guthaben zurück, braucht es seine Freigabe \"KI-Guthaben\". Dann unter Konten den neuen Stand eintragen und das Geld selbst per PayPal bzw. Überweisung zurückzahlen.",
            "Datenschutzerklärung: Die App nennt Mistral als Empfänger, sobald ein Schlüssel eingetragen ist (Abschnitt KI). Einen Vertrag zur Auftragsverarbeitung (DPA) bietet Mistral in den Bedingungen an."
        ]
    },
    {
        id: "testdata",
        title: "Testdaten-Repository (optional)",
        intro: "Damit die Erkennung der Jobbörsen besser wird, sammelt der Adminbereich die Anzeigen, die du selbst importierst (Verbesserungen &rarr; Gesammelte Beispielseiten). Mit dieser Einrichtung landen sie zusätzlich automatisch in einem eigenen, <strong>privaten</strong> GitHub-Repository - dort kann Claude sie lesen. Übertragen wird nur die bereinigte Anzeige (ohne Navigation, Bilder und Hinweise zu deinem Profil) und was die App erkannt hat.",
        steps: [
            "<strong>Privates Repository anlegen</strong> (einmalig, ist bereits erledigt): <code>joergdeymann/BewerbungsmanagerTestdata</code>, Sichtbarkeit <strong>Private</strong>, mit einem ersten Commit (z.B. README) - ohne Commit gibt es noch keinen Branch <code>main</code>.",
            "<strong>Schlüssel bei GitHub erstellen:</strong> oben rechts Profilbild &rarr; <strong>Settings</strong> (die des Kontos, nicht die des Repositorys) &rarr; links ganz unten <strong>Developer settings</strong> &rarr; <strong>Personal access tokens &rarr; Fine-grained tokens &rarr; Generate new token</strong>. Direkt: <a href=\"https://github.com/settings/personal-access-tokens/new\" target=\"_blank\" rel=\"noopener\">github.com/settings/personal-access-tokens/new</a>",
            "<strong>Token name:</strong> z.B. <code>BewerbungsmanagerTestdata</code>. <strong>Expiration:</strong> ein Datum (z.B. 1 Jahr) - danach hier wieder einen neuen eintragen. <strong>Repository access:</strong> \"Only select repositories\" &rarr; nur <code>BewerbungsmanagerTestdata</code> (nie das App-Repository). <strong>Permissions &rarr; Repository permissions &rarr; Contents: Read and write</strong> - sonst nichts (Metadata \"Read\" setzt GitHub selbst). <strong>Generate token</strong> und den Schlüssel sofort kopieren - GitHub zeigt ihn nur einmal.",
            "<strong>Wichtig:</strong> \"Secrets\" bei GitHub (Repository &rarr; Settings &rarr; Secrets and variables) gelten nur für GitHub Actions - der Server in Plesk sieht sie nicht. Dort darf der Schlüssel zusätzlich liegen, nötig ist aber der Eintrag in Plesk.",
            "<strong>In Plesk eintragen:</strong> Websites &amp; Domains &rarr; Subdomain &rarr; <strong>Node.js</strong> &rarr; \"Benutzerdefinierte Umgebungsvariablen\" &rarr; hinzufügen:<pre data-copy>TESTDATA_GITHUB_TOKEN</pre>als Name, als Wert den kopierten Schlüssel (<code>github_pat_...</code>). Den Schlüssel nirgends sonst einfügen (nicht in Chats, Mails oder Dateien im App-Repository).",
            "<strong>Optional</strong> (nur nötig, wenn es anders heißen soll als die Standardwerte):<br><code>TESTDATA_GITHUB_REPO</code> = Besitzer/Name des Repositorys, Standard <code>joergdeymann/BewerbungsmanagerTestdata</code><br><code>TESTDATA_GITHUB_BRANCH</code> = Branch, in den geschrieben wird, Standard <code>main</code> (z.B. <code>testdata</code>, wenn <code>main</code> frei bleiben soll - der Branch muss im Repository schon existieren)<pre data-copy>TESTDATA_GITHUB_REPO=joergdeymann/BewerbungsmanagerTestdata\nTESTDATA_GITHUB_BRANCH=main</pre>",
            "<strong>App neu starten</strong> (Node.js &rarr; \"App neu starten\" oder Version &rarr; Neustart) - Umgebungsvariablen gelten erst nach einem Neustart. Dann unten <strong>\"Verbindung zum Testdaten-Repository prüfen\"</strong>: es wird nur gelesen, nichts geschrieben.",
            "<strong>Bereits gesammelte Seiten übertragen:</strong> Verbesserungen &rarr; Gesammelte Beispielseiten &rarr; \"Noch nicht übertragene jetzt übertragen\". Der Knopf erscheint nur, solange Seiten warten - fehlt er, ist schon alles übertragen. Neue Seiten gehen danach von selbst hinüber; je Seite steht dort \"↑ übertragen\", \"↑ wartet\" oder \"↑ Fehler\" (mit Grund). Mit dem Haken dort lässt sich das Übertragen jederzeit aus- und einschalten.",
            "<strong>Kontrolle bei GitHub:</strong> im Repository <code>BewerbungsmanagerTestdata</code> liegt je Seite eine <code>.html</code> (die bereinigte Anzeige) und eine <code>.json</code> (Adresse, was die App erkannt hat, und die gelesenen Zeilen unter <code>text</code>). Lokal mit <code>git pull</code> im geklonten Testdaten-Repository.",
            "<strong>Seiten löschen:</strong> \"Löschen\" bei Verbesserungen löscht die Seite auf dem Server <strong>und</strong> im Testdaten-Repository. Wird dieselbe Anzeige erneut importiert (auch über eine andere Suche), ersetzt die neue Fassung die alte - auch im Repository. Fallen Seiten wegen der Höchstzahl (30 je Portal) auf dem Server weg, bleiben sie im Repository.",
            "<strong>Claude Lesezugriff geben</strong> (einmalig, damit Claude die Seiten holen und die Erkennung verbessern kann - getrennt vom Schlüssel in Plesk, der nur dem Server das Hochladen erlaubt): <a href=\"https://claude.ai/customize/connectors/integration-github\" target=\"_blank\" rel=\"noopener\">claude.ai/customize/connectors/integration-github</a> &rarr; <strong>Verbinden</strong>. GitHub fragt dann, wo die App \"Claude\" installiert wird: Konto <code>joergdeymann</code> &rarr; <strong>\"Only select repositories\"</strong> &rarr; <code>BewerbungsmanagerTestdata</code> (das App-Repository ist öffentlich und braucht das nicht) &rarr; <strong>Install</strong>. Weitere Repositories später freigeben oder den Zugriff entziehen: GitHub &rarr; Profilbild &rarr; Settings &rarr; <strong>Applications</strong> &rarr; Installed GitHub Apps &rarr; Claude &rarr; Configure.",
            "<strong>Danach im Chat mit Claude:</strong> Bescheid geben (\"Es wurden Anzeigen geladen\") - Claude holt die neuen Seiten, prüft die Erkennung (Titel, Firma, Ort, Abschnitte, Tags) und liefert die Verbesserungen als ZIP.",
            "<strong>Ablage im Repository:</strong> <code>jobboards/&lt;portal&gt;/&lt;datum&gt;-&lt;name&gt;.html</code> und <code>.json</code>, je Seite zwei Commits. Läuft der Schlüssel ab, steht bei den Seiten \"GitHub lehnt den Schlüssel ab\" - dann einen neuen erstellen, in Plesk ersetzen, neu starten und die wartenden Seiten übertragen."
        ],
        actions: ["check-testdata"]
    },
    {
        id: "security",
        title: "Sicherheit und Admin-Zugang",
        intro: "Der Adminbereich ist nur direkt am Server erreichbar - von außen über nginx gibt es ihn nicht.",
        steps: [
            "Von zu Hause über einen SSH-Tunnel:<pre data-copy>ssh -L 3000:127.0.0.1:3000 benutzer@bewerbung.example.de</pre>dann am PC <code>http://127.0.0.1:3000/admin/</code> öffnen.",
            "SSH nur mit Schlüssel erlauben: in <code>/etc/ssh/sshd_config</code> <code>PasswordAuthentication no</code>, dann <code>sudo systemctl restart ssh</code> (vorher den eigenen Schlüssel hinterlegen!).",
            "Updates einspielen: <code>sudo apt update && sudo apt upgrade</code>; Programm aktualisieren:<pre data-copy>cd /opt/bewerbungsmanager && sudo -u bewerbung git pull && sudo systemctl restart bewerbungsmanager</pre>",
            "Ausgabe des Programms ansehen: <code>journalctl -u bewerbungsmanager -f</code>.",
            "Lesezeichen \"Stelle importieren\" auf der neuen Adresse neu anlegen (Reiter Import in der App) - das alte zeigt auf localhost.",
            "<strong>Hochgeladene Dateien sind verschlüsselt</strong> (AES-256-GCM) - mit einem eigenen Schlüssel je Benutzer (<code>documents/&lt;Benutzer&gt;/.key</code>, wird mit dem Ordner gelöscht). Diese Schlüssel sind mit dem Hauptschlüssel geschützt: <code>data/documents-key.txt</code> (oder Umgebungsvariable <code>DOCUMENTS_KEY</code>). Eine Kopie getrennt von der Datensicherung aufbewahren, z.B. im Passwort-Manager - ohne Schlüssel sind die Dateien verloren. Nie löschen oder austauschen. Das stündliche Aufräumen löscht Dateien, die sich nicht mehr entschlüsseln lassen; passt der Hauptschlüssel nicht (Prüfwert <code>data/documents-key.check</code>), löscht es nichts und warnt unter Werkzeuge.",
            "<strong>Schlüssel und Kennwörter aus dem Adminbereich sind verschlüsselt</strong> (AES-256-GCM): API-Schlüssel, Kennwort des Postfachs, Zugangsdaten der Zahlungsanbieter und Tokens liegen in <code>data/settings.json</code> nur verschlüsselt, ebenso das Geheimnis der Code-App an den Konten. Schlüssel: <code>data/secrets-key.txt</code> (beim ersten Start erzeugt, oder Umgebungsvariable <code>SECRETS_KEY</code>). Wie den Dateischlüssel getrennt sichern, nie löschen oder austauschen - ohne ihn müssen alle Schlüssel neu eingetragen werden und Benutzer mit Code-App sich mit einem Wiederherstellungscode anmelden. Schützt eine kopierte oder geteilte Datei; wer den ganzen Server samt Schlüssel hat, kann die Werte lesen."
        ]
    },
    {
        id: "final",
        title: "Abschluss-Test",
        intro: "Einmal alles durchspielen, bevor echte Kunden kommen.",
        steps: [
            "App über https öffnen: Footer zeigt die Firmendaten.",
            "Konto anlegen (Mail kommt an), Passkey einrichten, abmelden, wieder anmelden.",
            "Laufzeit kaufen: PayPal-Sandbox, Stripe-Testkarte, Überweisung + \"Eingang bestätigen\" - \"Bezahlt bis\" stimmt, Rechnung kommt per Mail und liegt in invoices/.",
            "Zweites Gerät: mit Passkey anmelden, Bewerbungen sind da.",
            "Von außen gesperrt (müssen 404 liefern): <code>{{APP_URL}}/admin/</code>, <code>{{APP_URL}}/AI/README.md</code>, <code>{{APP_URL}}/invoices/</code>.",
            "PayPal und Stripe auf Live umstellen."
        ]
    }
];
