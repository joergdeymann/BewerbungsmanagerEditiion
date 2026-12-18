/**
 * Schnittstelle zur Anmeldung und zum Abgleich (/api/account/..., /api/sync). Fehler werden als Error mit der
 * Meldung des Servers geworfen (error.status = HTTP-Status).
 */
export class AccountApi {

    static async request(path, body = null) {
        let response;
        try {
            response = await fetch(path, body === null
                ? { method: "GET", cache: "no-store" }
                : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        } catch {
            const error = new Error("Der Server ist nicht erreichbar.");
            error.status = 0;
            throw error;
        }

        let data = null;
        try {
            data = await response.json();
        } catch {
            data = null;
        }

        if (!response.ok) {
            const error = new Error(data?.error || `Fehler ${response.status}`);
            error.status = response.status;
            throw error;
        }
        return data ?? {};
    }

    static me() { return AccountApi.request("/api/account/me"); }
    static start(email) { return AccountApi.request("/api/account/start", { email }); }
    static openLink(token) { return AccountApi.request("/api/account/link", { token }); }
    static registerOptions(pending) { return AccountApi.request("/api/account/passkey/register-options", { pending }); }
    static register(pending, credential) { return AccountApi.request("/api/account/passkey/register", { pending, credential }); }
    static totpSetup(pending) { return AccountApi.request("/api/account/totp/setup", { pending }); }
    static totpConfirm(pending, code) { return AccountApi.request("/api/account/totp/confirm", { pending, code }); }
    static loginOptions(pending) { return AccountApi.request("/api/account/passkey/login-options", { pending }); }
    static passkeyLogin(challengeId, pending, credential) { return AccountApi.request("/api/account/passkey/login", { challengeId, pending, credential }); }
    static totpLogin(pending, code) { return AccountApi.request("/api/account/totp/login", { pending, code }); }
    static recoveryLogin(pending, code) { return AccountApi.request("/api/account/recovery/login", { pending, code }); }
    static requestAccessRecovery(pending) { return AccountApi.request("/api/account/access-recovery", { pending }); }
    static grantAdminAccess(fields, until) { return AccountApi.request("/api/account/admin-access", { fields, until }); }
    static revokeAdminAccess() { return AccountApi.request("/api/account/admin-access/revoke", {}); }
    static mailSettings(topics) { return AccountApi.request("/api/account/mail-settings", { topics }); }
    static mailTestStart(email) { return AccountApi.request("/api/account/mail-test/start", { email }); }
    static mailTestVerify(code) { return AccountApi.request("/api/account/mail-test/verify", { code }); }
    static mailTestSet(change) { return AccountApi.request("/api/account/mail-test", change); }
    static unsubscribe(key, topic, action) { return AccountApi.request("/api/account/mail/unsubscribe", { key, topic, action }); }
    static newRecoveryCodes() { return AccountApi.request("/api/account/recovery/new", {}); }
    static removePasskey(id) { return AccountApi.request("/api/account/passkey/remove", { id }); }
    static removeTotp() { return AccountApi.request("/api/account/totp/remove", {}); }
    static logout() { return AccountApi.request("/api/account/logout", {}); }
    static deleteAccount(email) { return AccountApi.request("/api/account/delete", { email }); }
    static sync(records, deleted) { return AccountApi.request("/api/sync", { records, deleted }); }
}
