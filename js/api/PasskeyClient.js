/**
 * Passkeys im Browser (WebAuthn): wandelt die Optionen des Servers (Base64url) in die Form für
 * navigator.credentials und die Antwort zurück in JSON.
 */
export class PasskeyClient {

    /** @returns {boolean} true, wenn der Browser Passkeys kann (sichere Adresse nötig: https oder localhost). */
    static isSupported() {
        return typeof window !== "undefined" && Boolean(window.PublicKeyCredential && navigator.credentials) && window.isSecureContext;
    }

    static toBytes(base64url) {
        const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
        return bytes.buffer;
    }

    static toBase64Url(buffer) {
        if (!buffer) return null;
        const bytes = new Uint8Array(buffer);
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    /**
     * Passkey anlegen.
     * @param {object} options Optionen vom Server.
     * @returns {Promise<object>} Antwort für den Server.
     */
    static async create(options) {
        const publicKey = {
            ...options,
            challenge: PasskeyClient.toBytes(options.challenge),
            user: { ...options.user, id: PasskeyClient.toBytes(options.user.id) },
            excludeCredentials: (options.excludeCredentials ?? []).map(item => ({ ...item, id: PasskeyClient.toBytes(item.id) }))
        };
        const credential = await PasskeyClient.call(() => navigator.credentials.create({ publicKey }), { kind: "create", timeoutMs: options.timeout, excluded: publicKey.excludeCredentials.length });
        return {
            id: credential.id,
            type: credential.type,
            response: {
                clientDataJSON: PasskeyClient.toBase64Url(credential.response.clientDataJSON),
                attestationObject: PasskeyClient.toBase64Url(credential.response.attestationObject)
            }
        };
    }

    /**
     * Mit Passkey anmelden.
     * @param {object} options Optionen vom Server.
     * @returns {Promise<object>} Antwort für den Server.
     */
    static async get(options) {
        const publicKey = {
            ...options,
            challenge: PasskeyClient.toBytes(options.challenge),
            allowCredentials: (options.allowCredentials ?? []).map(item => ({ ...item, id: PasskeyClient.toBytes(item.id) }))
        };
        const credential = await PasskeyClient.call(() => navigator.credentials.get({ publicKey }), { kind: "get", timeoutMs: options.timeout });
        return {
            id: credential.id,
            type: credential.type,
            response: {
                clientDataJSON: PasskeyClient.toBase64Url(credential.response.clientDataJSON),
                authenticatorData: PasskeyClient.toBase64Url(credential.response.authenticatorData),
                signature: PasskeyClient.toBase64Url(credential.response.signature),
                userHandle: PasskeyClient.toBase64Url(credential.response.userHandle)
            }
        };
    }

    /**
     * Verständliche Meldungen für die Fehler des Browsers. Der Browser meldet für sehr verschiedene Ursachen
     * denselben Fehler (NotAllowedError) - die Dauer bis zum Fehler zeigt, was wahrscheinlich passiert ist:
     * sofort abgelehnt (Fenster erschien gar nicht), nach Ablauf der Zeit, oder vom Nutzer abgebrochen.
     * Der technische Grund des Browsers steht immer dahinter.
     * @param {Function} action Aufruf von navigator.credentials.
     * @param {{kind?: "create"|"get", timeoutMs?: number, excluded?: number, now?: Function}} [context]
     */
    static async call(action, context = {}) {
        const now = context.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
        const started = now();
        try {
            const credential = await action();
            if (!credential) throw new Error("Kein Passkey ausgewählt.");
            return credential;
        } catch (error) {
            throw new Error(PasskeyClient.explain(error, (now() - started) / 1000, context));
        }
    }

    /**
     * @param {Error} error Fehler des Browsers.
     * @param {number} seconds Sekunden vom Aufruf bis zum Fehler.
     * @param {{kind?: string, timeoutMs?: number, excluded?: number}} context
     * @returns {string}
     */
    static explain(error, seconds, context = {}) {
        const name = error?.name ?? "Error";
        const technical = `(Technisch: ${name}${error?.message ? ` - ${error.message}` : ""})`;
        const timeout = (context.timeoutMs ?? 120000) / 1000;
        const create = context.kind === "create";
        let text;
        if (name === "NotAllowedError" && /TLS|certificate|Zertifikat/i.test(error?.message ?? "")) {
            text = "Die Seite hat kein gültiges SSL-Zertifikat (HTTPS) - Browser erlauben Passkeys nur auf sicher verschlüsselten Seiten. Der Betreiber muss das Zertifikat einrichten (z.B. Let's Encrypt); bis dahin bitte die Code-App verwenden.";
        } else if (name === "NotAllowedError") {
            if (seconds >= timeout - 3) {
                text = `Zeit abgelaufen: Das Passkey-Fenster war ${Math.round(seconds / 60) || 1} Minute(n) offen, ohne dass etwas bestätigt wurde. Bitte noch einmal versuchen.`;
            } else if (seconds < 2) {
                text = [
                    "Der Browser hat die Anfrage sofort abgelehnt - das Passkey-Fenster ist gar nicht erschienen. Häufige Gründe:",
                    "• Die Seite ist im Browser einer App geöffnet (z.B. WEB.DE-, GMX- oder Mail-App). Bitte den Link in Chrome, Edge, Firefox oder Safari öffnen.",
                    "• Das Browserfenster war nicht im Vordergrund - einmal hineinklicken und erneut versuchen.",
                    "• Auf dem Gerät ist kein Passkey-Speicher eingerichtet (z.B. Windows Hello bzw. eine Geräte-PIN)."
                ].join("\n");
            } else {
                text = create
                    ? "Abgebrochen: Das Passkey-Fenster wurde geschlossen oder die Bestätigung (Fingerabdruck, Gesicht, PIN) nicht abgeschlossen. Bitte erneut versuchen."
                    : "Abgebrochen: Das Passkey-Fenster wurde geschlossen, die Bestätigung nicht abgeschlossen oder kein passender Passkey ausgewählt.";
            }
            if (create && context.excluded) text += "\nHinweis: Gibt es auf diesem Gerät schon einen Passkey für dieses Konto, damit anmelden statt neu einrichten.";
        } else if (name === "InvalidStateError") {
            text = "Auf diesem Gerät ist schon ein Passkey für dieses Konto eingerichtet - damit anmelden.";
        } else if (name === "SecurityError") {
            text = "Passkeys gehen nur über https oder http://localhost (nicht über eine IP-Adresse wie 127.0.0.1) und nur auf der richtigen Adresse der App.";
        } else if (name === "NotSupportedError") {
            text = "Dieses Gerät bzw. dieser Browser unterstützt die nötige Art von Passkey nicht. Bitte einen aktuellen Browser oder ein anderes Gerät verwenden.";
        } else if (name === "AbortError") {
            text = "Die Anfrage wurde abgebrochen (z.B. durch einen zweiten Passkey-Aufruf). Bitte erneut versuchen.";
        } else {
            text = error?.message || "Unbekannter Fehler beim Passkey.";
            return text;
        }
        return `${text}\n${technical}`;
    }
}
