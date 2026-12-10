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
        const credential = await PasskeyClient.call(() => navigator.credentials.create({ publicKey }));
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
        const credential = await PasskeyClient.call(() => navigator.credentials.get({ publicKey }));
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

    /** Verständliche Meldungen für die Fehler des Browsers. */
    static async call(action) {
        try {
            const credential = await action();
            if (!credential) throw new Error("Kein Passkey ausgewählt.");
            return credential;
        } catch (error) {
            if (error?.name === "NotAllowedError") throw new Error("Abgebrochen oder Zeit abgelaufen.");
            if (error?.name === "InvalidStateError") throw new Error("Auf diesem Gerät ist schon ein Passkey für dieses Konto eingerichtet.");
            if (error?.name === "SecurityError") throw new Error("Passkeys gehen nur über https oder http://localhost (nicht über eine IP-Adresse wie 127.0.0.1).");
            throw error;
        }
    }
}
