// server/account/WebAuthn.js
import crypto from "node:crypto";
import { Cbor } from "./Cbor.js";
import { AccountConstants } from "./AccountConstants.js";

/**
 * Passkeys (WebAuthn Level 2) ohne Zusatzpakete: Optionen für den Browser erzeugen, Registrierung und
 * Anmeldung prüfen (Challenge, Herkunft, RP-ID, Benutzer anwesend, Signatur, Zähler).
 * Unterstützte Schlüssel: ES256 (-7), EdDSA/Ed25519 (-8), RS256 (-257).
 * Die Herkunftsbescheinigung des Geräts (Attestation) wird nicht geprüft ("none"); für die Anmeldung
 * genügt der öffentliche Schlüssel.
 */
export class WebAuthn {
    static FLAG_USER_PRESENT = 0x01;
    static FLAG_USER_VERIFIED = 0x04;
    static FLAG_ATTESTED = 0x40;

    static toBase64Url(buffer) {
        return Buffer.from(buffer).toString("base64url");
    }

    static fromBase64Url(text) {
        if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) throw new WebAuthnError("Ungültige Daten vom Browser.");
        return Buffer.from(text, "base64url");
    }

    static challenge() {
        return WebAuthn.toBase64Url(crypto.randomBytes(32));
    }

    /**
     * Optionen für navigator.credentials.create (Werte als Base64url, der Browser wandelt sie um).
     */
    static registrationOptions({ rpId, challenge, userHandle, email, excludeIds = [] }) {
        return {
            challenge,
            rp: { id: rpId, name: AccountConstants.RP_NAME },
            user: { id: userHandle, name: email, displayName: email },
            pubKeyCredParams: [
                { type: "public-key", alg: -7 },
                { type: "public-key", alg: -8 },
                { type: "public-key", alg: -257 }
            ],
            timeout: AccountConstants.WEBAUTHN_TIMEOUT_MS,
            attestation: "none",
            authenticatorSelection: { residentKey: "preferred", requireResidentKey: false, userVerification: "preferred" },
            excludeCredentials: excludeIds.map(id => ({ type: "public-key", id }))
        };
    }

    /**
     * Optionen für navigator.credentials.get; ohne allowIds wählt der Nutzer einen Passkey (ohne E-Mail).
     */
    static authenticationOptions({ rpId, challenge, allowIds = [] }) {
        return {
            challenge,
            rpId,
            timeout: AccountConstants.WEBAUTHN_TIMEOUT_MS,
            userVerification: "preferred",
            allowCredentials: allowIds.map(id => ({ type: "public-key", id }))
        };
    }

    /**
     * Prüft die Antwort von navigator.credentials.create.
     * @returns {{id: string, publicKey: object, alg: number, counter: number, userVerified: boolean}}
     */
    static verifyRegistration(credential, { challenge, origin, rpId }) {
        const response = credential?.response ?? {};
        const clientData = WebAuthn.checkClientData(response.clientDataJSON, "webauthn.create", challenge, origin);
        void clientData;

        const attestation = Cbor.decode(WebAuthn.fromBase64Url(response.attestationObject));
        if (!(attestation instanceof Map) || !Buffer.isBuffer(attestation.get("authData"))) {
            throw new WebAuthnError("Antwort des Passkeys unvollständig.");
        }

        const authData = WebAuthn.parseAuthData(attestation.get("authData"), rpId);
        if (!authData.credential) throw new WebAuthnError("Der Passkey hat keinen Schlüssel geliefert.");

        const id = WebAuthn.toBase64Url(authData.credential.id);
        if (credential.id && credential.id !== id) throw new WebAuthnError("Kennung des Passkeys passt nicht.");

        const { jwk, alg } = WebAuthn.coseToJwk(authData.credential.publicKey);
        return { id, publicKey: jwk, alg, counter: authData.counter, userVerified: authData.userVerified };
    }

    /**
     * Prüft die Antwort von navigator.credentials.get.
     * @param {object} credential Antwort des Browsers.
     * @param {{challenge: string, origin: string, rpId: string, passkey: {publicKey: object, alg: number, counter: number}}} expected
     * @returns {{counter: number, userVerified: boolean}}
     */
    static verifyAuthentication(credential, { challenge, origin, rpId, passkey }) {
        const response = credential?.response ?? {};
        WebAuthn.checkClientData(response.clientDataJSON, "webauthn.get", challenge, origin);

        const authBytes = WebAuthn.fromBase64Url(response.authenticatorData);
        const authData = WebAuthn.parseAuthData(authBytes, rpId);

        const clientHash = crypto.createHash("sha256").update(WebAuthn.fromBase64Url(response.clientDataJSON)).digest();
        const signed = Buffer.concat([authBytes, clientHash]);
        const signature = WebAuthn.fromBase64Url(response.signature);

        if (!WebAuthn.verifySignature(passkey, signed, signature)) {
            throw new WebAuthnError("Die Signatur des Passkeys ist ungültig.");
        }

        if (authData.counter !== 0 || passkey.counter !== 0) {
            if (authData.counter <= passkey.counter) {
                throw new WebAuthnError("Der Passkey wurde möglicherweise kopiert (Zähler).");
            }
        }

        return { counter: authData.counter, userVerified: authData.userVerified };
    }

    static checkClientData(encoded, type, challenge, origin) {
        let clientData;
        try {
            clientData = JSON.parse(WebAuthn.fromBase64Url(encoded).toString("utf-8"));
        } catch {
            throw new WebAuthnError("Antwort des Browsers unlesbar.");
        }

        if (clientData.type !== type) throw new WebAuthnError("Falsche Art der Anfrage.");
        if (typeof clientData.challenge !== "string" || !WebAuthn.safeEqual(clientData.challenge, challenge)) {
            throw new WebAuthnError("Die Anfrage ist abgelaufen oder gehört nicht zu dieser Anmeldung.");
        }
        if (clientData.origin !== origin) {
            throw new WebAuthnError(`Falsche Adresse (${clientData.origin}, erwartet ${origin}).`);
        }
        if (clientData.crossOrigin === true) throw new WebAuthnError("Anmeldung aus einem fremden Rahmen nicht erlaubt.");
        return clientData;
    }

    static safeEqual(a, b) {
        const left = Buffer.from(String(a));
        const right = Buffer.from(String(b));
        return left.length === right.length && crypto.timingSafeEqual(left, right);
    }

    /**
     * Zerlegt die Authenticator-Daten (RP-ID-Hash, Flags, Zähler, ggf. neuer Schlüssel).
     */
    static parseAuthData(bytes, rpId) {
        if (bytes.length < 37) throw new WebAuthnError("Antwort des Passkeys zu kurz.");

        const rpIdHash = bytes.subarray(0, 32);
        const expectedHash = crypto.createHash("sha256").update(rpId).digest();
        if (!crypto.timingSafeEqual(rpIdHash, expectedHash)) throw new WebAuthnError("Der Passkey gehört zu einer anderen Adresse.");

        const flags = bytes[32];
        if (!(flags & WebAuthn.FLAG_USER_PRESENT)) throw new WebAuthnError("Bestätigung am Gerät fehlt.");

        const result = {
            flags,
            userVerified: Boolean(flags & WebAuthn.FLAG_USER_VERIFIED),
            counter: bytes.readUInt32BE(33),
            credential: null
        };

        if (flags & WebAuthn.FLAG_ATTESTED) {
            let offset = 37 + 16; // AAGUID
            const idLength = bytes.readUInt16BE(offset);
            offset += 2;
            if (idLength > 1023 || offset + idLength > bytes.length) throw new WebAuthnError("Kennung des Passkeys ungültig.");
            const id = bytes.subarray(offset, offset + idLength);
            offset += idLength;
            const key = Cbor.decodeFirst(bytes, offset);
            result.credential = { id: Buffer.from(id), publicKey: key.value };
        }
        return result;
    }

    /**
     * COSE-Schlüssel -> JWK für node:crypto.
     */
    static coseToJwk(cose) {
        if (!(cose instanceof Map)) throw new WebAuthnError("Schlüssel des Passkeys unlesbar.");
        const kty = cose.get(1);
        const alg = cose.get(3);

        if (kty === 2 && alg === -7 && cose.get(-1) === 1) {
            return { alg, jwk: { kty: "EC", crv: "P-256", x: WebAuthn.toBase64Url(cose.get(-2)), y: WebAuthn.toBase64Url(cose.get(-3)) } };
        }
        if (kty === 1 && alg === -8 && cose.get(-1) === 6) {
            return { alg, jwk: { kty: "OKP", crv: "Ed25519", x: WebAuthn.toBase64Url(cose.get(-2)) } };
        }
        if (kty === 3 && alg === -257) {
            return { alg, jwk: { kty: "RSA", n: WebAuthn.toBase64Url(cose.get(-1)), e: WebAuthn.toBase64Url(cose.get(-2)) } };
        }
        throw new WebAuthnError("Art des Passkey-Schlüssels wird nicht unterstützt.");
    }

    static verifySignature(passkey, data, signature) {
        try {
            const key = crypto.createPublicKey({ key: passkey.publicKey, format: "jwk" });
            if (passkey.alg === -8) return crypto.verify(null, data, key, signature);
            return crypto.verify("sha256", data, key, signature);
        } catch {
            return false;
        }
    }
}

export class WebAuthnError extends Error {
    constructor(message) {
        super(message);
        this.status = 400;
    }
}
