// server/account/AccountConstants.js
/**
 * Einstellungen der Anmeldung (Konto, Sitzung, zweiter Faktor, Abgleich).
 */
export class AccountConstants {
    // Link aus der E-Mail und angefangene Anmeldung (nach dem Link, vor dem zweiten Faktor)
    static LINK_TTL_MS = 30 * 60 * 1000;
    static PENDING_TTL_MS = 15 * 60 * 1000;
    static CHALLENGE_TTL_MS = 5 * 60 * 1000;
    // Fehlversuche je angefangener Anmeldung (Code-App, Wiederherstellungscode)
    static MAX_CODE_ATTEMPTS = 5;

    // Sitzung (Cookie auf dem Rechner, verlängert sich bei Nutzung)
    static SESSION_COOKIE = "bm_session";
    static SESSION_DAYS = 30;
    static SESSION_REFRESH_MS = 60 * 60 * 1000;

    static RECOVERY_CODE_COUNT = 10;

    // Zugang verloren (kein Passkey, keine Code-App, keine Wiederherstellungscodes): Zurücksetzen per E-Mail
    // erst nach dieser Wartezeit. Meldet sich in der Zeit jemand mit dem zweiten Faktor an (der echte
    // Besitzer), wird abgebrochen. Ohne Wartezeit würde der Zugriff auf das Postfach allein reichen.
    static ACCESS_RECOVERY_DELAY_HOURS = 72;
    // Nach der Schutzfrist kommt automatisch eine Mail mit einem Einmal-Link, so lange gültig
    static ACCESS_RECOVERY_LINK_TTL_MS = 24 * 60 * 60 * 1000;

    // Freigabe für den Admin (Support): was er mit Erlaubnis des Benutzers ändern darf, höchstens so lange
    static ADMIN_ACCESS_FIELDS = ["paidUntil", "email", "login", "cancellation", "credit"];
    static ADMIN_ACCESS_MAX_DAYS = 30;

    // E-Mails, die nicht zwingend nötig sind: abbestellbar (Mein Konto → E-Mails, Link in jeder dieser Mails).
    // Standard: an. Nötige Mails (Anmeldung, Zahlung, Rechnung, Kündigung, Änderungen durch den Support) kommen immer.
    static MAIL_TOPICS = [
        { id: "service", label: "Wartung und Neuerungen", text: "Ankündigung geplanter Neustarts des Servers, dazu was in der App neu ist" },
        { id: "support", label: "Antworten des Supports", text: "Benachrichtigung, wenn der Support auf deine Anfrage geantwortet hat - die Antwort siehst du immer auch in der App" }
    ];

    // Code-App (TOTP, RFC 6238)
    static TOTP_DIGITS = 6;
    static TOTP_STEP_SECONDS = 30;
    static TOTP_WINDOW = 1;
    static TOTP_ISSUER = "Bewerbungsmanager";

    // Passkey (WebAuthn)
    static RP_NAME = "Bewerbungsmanager";
    static WEBAUTHN_TIMEOUT_MS = 120000;

    // E-Mails anfordern: je IP und je Adresse in diesem Zeitfenster
    static MAIL_LIMIT_IP = 10;
    static MAIL_LIMIT_EMAIL = 5;
    static MAIL_LIMIT_WINDOW_MS = 60 * 60 * 1000;

    // Testmodus für Bewerbungs-Mails (Mein Konto → E-Mails): Bestätigungscode an die Test-Adresse
    static MAIL_TEST_CODE_TTL_MS = 30 * 60 * 1000;
    static MAIL_TEST_CODE_TRIES = 5;
    // Anmeldeversuche je IP
    static LOGIN_LIMIT_IP = 60;
    static LOGIN_LIMIT_WINDOW_MS = 15 * 60 * 1000;

    // Abgleich: Größe einer Anfrage und gelöschte Einträge merken (Tage)
    static SYNC_MAX_BYTES = 20 * 1024 * 1024;
    static SYNC_TOMBSTONE_DAYS = 180;

    // Fertig eingerichtete Konten behalten ihre Daten. Nur angefangene Konten (E-Mail bestätigt, aber nie ein
    // zweiter Faktor eingerichtet) werden nach dieser Zeit ohne Nutzung ohne Rückfrage gelöscht - wie die
    // Benutzer ohne Konto. Nutzung wird höchstens einmal je Stunde gespeichert.
    static UNFINISHED_ACCOUNT_MAX_IDLE_DAYS = 30;
    static LAST_SEEN_REFRESH_MS = 60 * 60 * 1000;

    // Zahlung abgelaufen (paidUntil in der Vergangenheit): nach dieser Frist wird das Konto mit allen Daten
    // gelöscht. Vorher gehen Erinnerungen raus: PAYMENT_REMINDERS in gleichen Abständen (bei 60 Tagen: Tag 20
    // und 40) und eine letzte FINAL_REMINDER_DAYS_BEFORE Tage vor der Löschung (Tag 58). Konten ohne paidUntil
    // (noch keine Zahlung erfasst) sind davon nicht betroffen.
    static PAYMENT_GRACE_DAYS = 60;
    static PAYMENT_REMINDERS = 2;
    static FINAL_REMINDER_DAYS_BEFORE = 2;

    // Speicher je Konto (Dateien)
    static ACCOUNT_MAX_FILES = 200;
    static ACCOUNT_MAX_BYTES = 500 * 1024 * 1024;

    // Größe von JSON-Anfragen der Anmeldung
    static MAX_JSON_BYTES = 64 * 1024;
}
