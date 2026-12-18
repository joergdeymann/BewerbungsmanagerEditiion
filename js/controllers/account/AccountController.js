import { AccountApi } from "../../api/AccountApi.js";
import { PasskeyClient } from "../../api/PasskeyClient.js";

/**
 * Abläufe der Seite "Konto": Link anfordern, Link öffnen, zweiten Faktor einrichten oder nutzen,
 * Konto verwalten. Nach jeder Anmeldung: Dateilinks anpassen und abgleichen.
 */
export class AccountController {

    /**
     * @param {import("../../store/SyncService.js").SyncService} sync Abgleich.
     * @param {Function} onAccountChange Wird mit dem Kontostand (me) aufgerufen.
     */
    constructor(sync, onAccountChange = () => {}, api = AccountApi, passkeys = PasskeyClient) {
        this.sync = sync;
        this.onAccountChange = onAccountChange;
        this.api = api;
        this.passkeys = passkeys;
    }

    async me() {
        const me = await this.api.me();
        this.onAccountChange(me);
        return me;
    }

    requestLink(email) {
        return this.api.start(email);
    }

    openLink(token) {
        return this.api.openLink(token);
    }

    /** Passkey anlegen (pending: bei der Einrichtung; ohne: angemeldet, weiterer Passkey). */
    async createPasskey(pending = null) {
        const options = await this.api.registerOptions(pending);
        const credential = await this.passkeys.create(options);
        const result = await this.api.register(pending, credential);
        if (pending) await this.afterLogin(result);
        return result;
    }

    totpSetup(pending = null) {
        return this.api.totpSetup(pending);
    }

    async totpConfirm(pending, code) {
        const result = await this.api.totpConfirm(pending, code);
        if (pending) await this.afterLogin(result);
        return result;
    }

    /** Anmelden mit Passkey (pending: zweiter Schritt nach dem Link; ohne: Schnell-Anmeldung). */
    async passkeyLogin(pending = null) {
        const { challengeId, options } = await this.api.loginOptions(pending);
        const credential = await this.passkeys.get(options);
        const result = await this.api.passkeyLogin(challengeId, pending, credential);
        await this.afterLogin(result);
        return result;
    }

    async totpLogin(pending, code) {
        const result = await this.api.totpLogin(pending, code);
        await this.afterLogin(result);
        return result;
    }

    async recoveryLogin(pending, code) {
        const result = await this.api.recoveryLogin(pending, code);
        await this.afterLogin(result);
        return result;
    }

    async afterLogin(result) {
        await this.sync.relinkFiles(result.relink);
        this.sync.enable();
        await this.sync.syncNow();
        await this.me();
    }

    /** Zugang verloren: Zurücksetzen anfordern (wirksam nach der Wartezeit). */
    requestAccessRecovery(pending) {
        return this.api.requestAccessRecovery(pending);
    }

    grantAdminAccess(fields, until) {
        return this.api.grantAdminAccess(fields, until);
    }

    revokeAdminAccess() {
        return this.api.revokeAdminAccess();
    }

    /** Abbestellbare E-Mails an- oder abwählen, z.B. { service: false }. */
    mailSettings(topics) {
        return this.api.mailSettings(topics);
    }

    /** Testmodus für Bewerbungs-Mails: Test-Adresse eintragen (Code per Mail), bestätigen, an/aus, entfernen. */
    mailTestStart(email) {
        return this.api.mailTestStart(email);
    }

    mailTestVerify(code) {
        return this.api.mailTestVerify(code);
    }

    mailTestSet(change) {
        return this.api.mailTestSet(change);
    }

    newRecoveryCodes() {
        return this.api.newRecoveryCodes();
    }

    removePasskey(id) {
        return this.api.removePasskey(id);
    }

    removeTotp() {
        return this.api.removeTotp();
    }

    async logout(clearLocal) {
        await this.sync.syncNow();
        await this.api.logout();
        this.sync.disable();
        if (clearLocal) await this.sync.clearLocal();
        await this.me();
    }

    async deleteAccount(email) {
        await this.api.deleteAccount(email);
        this.sync.disable();
        await this.sync.clearLocal();
        await this.me();
    }

    /**
     * Wiederherstellungscodes als Textdatei herunterladen.
     * @param {string[]} codes Codes.
     * @param {string} email Konto.
     */
    downloadCodes(codes, email) {
        const text = [
            "Bewerbungsmanager - Wiederherstellungscodes",
            `Konto: ${email}`,
            `Erstellt: ${new Date().toLocaleString("de-DE")}`,
            "",
            "Jeder Code gilt einmal. Damit meldest du dich an, wenn du keinen Passkey und keine Code-App hast.",
            "",
            ...codes
        ].join("\r\n");
        const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "bewerbungsmanager-wiederherstellungscodes.txt";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
