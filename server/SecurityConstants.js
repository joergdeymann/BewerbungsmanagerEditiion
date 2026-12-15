// server/SecurityConstants.js
/**
 * Grenzen und Freigaben für den Betrieb auf einem Server (Abruf fremder Seiten, Auslieferung von Dateien).
 */
export class SecurityConstants {
    // ---------- /api/fetch-url ----------
    static FETCH_TIMEOUT_MS = 10000;
    static FETCH_MAX_BYTES = 5 * 1024 * 1024;
    static FETCH_MAX_REDIRECTS = 5;
    static FETCH_ALLOWED_PORTS = ["", "80", "443"];
    static FETCH_ALLOWED_TYPES = ["text/html", "application/xhtml+xml", "text/plain", "text/xml", "application/xml"];

    // Anfragen je Nutzer (IP) und Zeitfenster
    static RATE_LIMIT_COUNT = 60;
    static RATE_LIMIT_WINDOW_MS = 60 * 1000;

    // Gesperrte Adressbereiche (lokal, privat, reserviert): [Adresse, Präfix, "ipv4" | "ipv6"]
    static BLOCKED_SUBNETS = [
        ["0.0.0.0", 8, "ipv4"],
        ["10.0.0.0", 8, "ipv4"],
        ["100.64.0.0", 10, "ipv4"],
        ["127.0.0.0", 8, "ipv4"],
        ["169.254.0.0", 16, "ipv4"],
        ["172.16.0.0", 12, "ipv4"],
        ["192.0.0.0", 24, "ipv4"],
        ["192.0.2.0", 24, "ipv4"],
        ["192.168.0.0", 16, "ipv4"],
        ["198.18.0.0", 15, "ipv4"],
        ["198.51.100.0", 24, "ipv4"],
        ["203.0.113.0", 24, "ipv4"],
        ["224.0.0.0", 4, "ipv4"],
        ["240.0.0.0", 4, "ipv4"],
        ["::", 128, "ipv6"],
        ["::1", 128, "ipv6"],
        ["100::", 64, "ipv6"],
        ["2001:db8::", 32, "ipv6"],
        ["fc00::", 7, "ipv6"],
        ["fe80::", 10, "ipv6"],
        ["ff00::", 8, "ipv6"]
    ];

    // ---------- Auslieferung von Dateien ----------
    // Öffentlich: nur was die App braucht. Alles andere (AI/, dok/, testdata/, patch/, admin/, server/, ...)
    // nur für den Admin.
    static PUBLIC_FILES = ["index.html", "bewerbungsmanager-icon.svg", "admin/login.html", "admin/login.js", "admin/admin.css"];
    static PUBLIC_DIRS = ["css/", "js/", "shared/", "assets/", "payment/client/"];
    // documents/: nur der Besitzer der Datei (Benutzer-Ordner documents/<Benutzer-Id>/), siehe UserStore
    // Niemals ausliefern, auch nicht an den Admin
    static NEVER_DIRS = ["node_modules/", "data/"];
    static NEVER_FILES = ["error.log"];

    // ---------- Benutzer ohne Anmeldung ----------
    // Kennung als Cookie auf dem Rechner des Nutzers; gilt 30 Tage, jede Nutzung verlängert sie.
    static USER_COOKIE = "bm_user";
    static USER_MAX_AGE_DAYS = 30;
    // Cookie und Zeitstempel höchstens so oft erneuern
    static USER_REFRESH_MS = 60 * 60 * 1000;
    // Aufräumen: Ordner unbenutzter Benutzer löschen (beim Start und in diesem Abstand)
    static USER_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

    // Speicher je Benutzer (Dateien in documents/<Benutzer-Id>/)
    static USER_MAX_FILES = 50;
    static USER_MAX_BYTES = 100 * 1024 * 1024;
    // Uploads je Zeitfenster: je Benutzer und je IP (damit ein neues Cookie die Grenze nicht aufhebt)
    static UPLOAD_LIMIT_USER = 30;
    static UPLOAD_LIMIT_IP = 100;
    static UPLOAD_LIMIT_WINDOW_MS = 60 * 60 * 1000;
    // Ersetzen eigener Textdateien (gespeicherte KI-Texte des Anschreibens): je Benutzer und Stunde
    static REPLACE_LIMIT_USER = 300;
    // Nur diese Endungen dürfen ersetzt werden (keine Bewerbungsunterlagen)
    static REPLACE_EXTENSIONS = [".txt"];

    // Header, die ein vorgeschalteter Webserver (Apache, nginx) setzt
    static FORWARDED_HEADERS = ["x-forwarded-for", "x-forwarded-host", "x-real-ip", "forwarded"];
}
