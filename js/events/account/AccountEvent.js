/**
 * Bindet die Seite "Konto". Jede Aktion ruft den Controller und setzt danach den Zustand der Ansicht.
 */
export class AccountEvent {

    /**
     * @param {import("../../controllers/account/AccountController.js").AccountController} controller
     */
    constructor(controller) {
        this.controller = controller;
    }

    /**
     * @param {ParentNode} root Bereich der Seite.
     * @param {import("../../views/account/AccountView.js").AccountView} view Ansicht (Zustand).
     */
    bind(root, view) {
        this.root = root;
        this.view = view;
        const state = view.state;

        this.form("#accountStartForm", async () => {
            const email = root.querySelector("#accountEmail").value;
            const result = await this.controller.requestLink(email);
            view.update({
                email,
                devLink: result.devLink ?? null,
                message: result.mailSent === false && !result.devLink
                    ? "Es ist kein Mailserver eingestellt: Der Link steht in der Konsole des Servers."
                    : `Wir haben einen Link an ${email} geschickt. Bitte öffne ihn (er gilt 30 Minuten).`,
                messageType: "ok"
            });
        });

        this.click("#accountPasskeyLogin", () => this.loggedIn(() => this.controller.passkeyLogin()));
        this.click("#accountCreatePasskey", () => this.finishSetup(() => this.controller.createPasskey(state.pending)));
        this.click("#accountTotpSetup", async () => {
            const totp = await this.controller.totpSetup(state.pending ?? null);
            view.update({ totp, message: "" });
        });
        this.form("#accountTotpConfirmForm", async () => {
            const code = root.querySelector("#accountTotpCode").value;
            if (state.name === "setup") {
                await this.finishSetup(() => this.controller.totpConfirm(state.pending, code));
            } else {
                await this.controller.totpConfirm(null, code);
                await view.showLoggedIn({ message: "Code-App eingerichtet.", messageType: "ok", totp: null });
            }
        });

        this.click("#accountSecondPasskey", () => this.loggedIn(() => this.controller.passkeyLogin(state.pending)));
        this.form("#accountTotpLoginForm", () =>
            this.loggedIn(() => this.controller.totpLogin(state.pending, root.querySelector("#accountTotpLoginCode").value)));
        this.form("#accountRecoveryForm", () =>
            this.loggedIn(async () => {
                const result = await this.controller.recoveryLogin(state.pending, root.querySelector("#accountRecoveryCode").value);
                return { message: `Angemeldet. Noch ${result.recoveryCodesLeft} Wiederherstellungscodes übrig - richte bei Bedarf einen neuen Passkey ein.` };
            }));

        this.click("#accountAccessRecovery", async () => {
            const result = await this.controller.requestAccessRecovery(state.pending);
            view.update({
                accessRecovery: { readyAt: result.readyAt },
                message: "Wiederherstellung angefordert. Du bekommst eine E-Mail mit dem Zeitpunkt.",
                messageType: "ok"
            });
        });

        const saved = root.querySelector("#accountCodesSaved");
        const done = root.querySelector("#accountCodesDone");
        if (saved && done) saved.onchange = () => { done.disabled = !saved.checked; };
        this.click("#accountCodesDone", () => view.showLoggedIn());
        this.click("#accountDownloadCodes", () => this.controller.downloadCodes(state.codes, state.email ?? view.me?.email ?? ""));
        this.click("#accountCopyCodes", async () => {
            await navigator.clipboard.writeText(state.codes.join("\n"));
            view.update({ message: "Codes kopiert.", messageType: "ok" });
        });

        this.click("#accountSyncNow", async () => {
            view.update({ message: "Abgleich läuft ...", messageType: "info" });
            await this.controller.sync.syncNow();
            await view.showLoggedIn({ message: this.controller.sync.lastError ? "" : "Abgeglichen.", messageType: "ok" });
        });
        this.click("#accountAddPasskey", async () => {
            await this.controller.createPasskey();
            await view.showLoggedIn({ message: "Passkey hinzugefügt.", messageType: "ok" });
        });
        root.querySelectorAll("[data-remove-passkey]").forEach(button => {
            button.onclick = () => this.run(async () => {
                await this.controller.removePasskey(button.dataset.removePasskey);
                await view.showLoggedIn({ message: "Passkey entfernt.", messageType: "ok" });
            });
        });
        this.click("#accountRemoveTotp", async () => {
            await this.controller.removeTotp();
            await view.showLoggedIn({ message: "Code-App entfernt.", messageType: "ok" });
        });
        this.form("#accountAdminAccessForm", async () => {
            const fields = [...root.querySelectorAll('input[name="adminAccess"]:checked')].map(input => input.value);
            const until = root.querySelector("#accountAdminAccessUntil").value;
            await this.controller.grantAdminAccess(fields, until);
            await view.showLoggedIn({ message: "Freigabe erteilt.", messageType: "ok" });
        });
        this.click("#accountAdminAccessRevoke", async () => {
            await this.controller.revokeAdminAccess();
            await view.showLoggedIn({ message: "Freigabe zurückgezogen.", messageType: "ok" });
        });
        root.querySelectorAll('input[name="mailTopic"]').forEach(input => {
            input.onchange = () => this.run(async () => {
                await this.controller.mailSettings({ [input.value]: input.checked });
                const label = input.closest("label")?.querySelector("strong")?.textContent ?? "";
                await view.showLoggedIn({ message: input.checked ? `"${label}" kommt wieder per E-Mail.` : `"${label}" abbestellt.`, messageType: "ok" });
            });
        });
        // Testmodus für Bewerbungs-Mails
        this.form("#accountMailTestForm", async () => {
            const result = await this.controller.mailTestStart(root.querySelector("#accountMailTestEmail").value);
            await view.showLoggedIn({
                message: result.mailTest?.pendingEmail ? `Code an ${result.mailTest.pendingEmail} geschickt - bitte unten eingeben.` : "Test-Adresse eingetragen. Testmodus jetzt einschalten?",
                messageType: "ok"
            });
        });
        const ownMail = root.querySelector("#accountMailTestOwn");
        if (ownMail) ownMail.onclick = () => {
            const input = root.querySelector("#accountMailTestEmail");
            input.value = ownMail.dataset.email ?? "";
            input.focus();
        };
        this.form("#accountMailTestVerifyForm", async () => {
            await this.controller.mailTestVerify(root.querySelector("#accountMailTestCode").value);
            await view.showLoggedIn({ message: "Test-Adresse bestätigt - der Testmodus ist an.", messageType: "ok" });
        });
        const mailTestEnabled = root.querySelector("#accountMailTestEnabled");
        if (mailTestEnabled) {
            mailTestEnabled.onchange = () => this.run(async () => {
                await this.controller.mailTestSet({ enabled: mailTestEnabled.checked });
                await view.showLoggedIn({ message: mailTestEnabled.checked ? "Testmodus an: Bewerbungs-Mails gehen an deine Test-Adresse." : "Testmodus aus: Bewerbungs-Mails gehen wieder an die Firma.", messageType: "ok" });
            });
        }
        this.click("#accountMailTestRemove", async () => {
            await this.controller.mailTestSet({ remove: true });
            await view.showLoggedIn({ message: "Test-Adresse entfernt, Testmodus aus.", messageType: "ok" });
        });
        this.click("#accountNewCodes", async () => {
            const result = await this.controller.newRecoveryCodes();
            view.setState({ name: "codes", codes: result.recoveryCodes, email: view.me?.email });
        });
        this.click("#accountLogout", async () => {
            await this.controller.logout(root.querySelector("#accountLogoutClear")?.checked ?? true);
            view.setState({ name: "loggedOut", message: "Abgemeldet.", messageType: "ok" });
        });
        this.form("#accountDeleteForm", async () => {
            await this.controller.deleteAccount(root.querySelector("#accountDeleteEmail").value);
            view.setState({ name: "loggedOut", message: "Konto gelöscht.", messageType: "ok" });
        });
    }

    click(selector, action) {
        const element = this.root.querySelector(selector);
        if (element) element.onclick = () => this.run(action);
    }

    form(selector, action) {
        const element = this.root.querySelector(selector);
        if (element) element.onsubmit = event => {
            event.preventDefault();
            this.run(action);
        };
    }

    /** Führt eine Aktion aus; Knöpfe sind solange gesperrt, Fehler erscheinen in der Statuszeile. */
    async run(action) {
        const buttons = [...this.root.querySelectorAll("button")];
        buttons.forEach(button => { button.dataset.wasDisabled = button.disabled ? "1" : ""; button.disabled = true; });
        try {
            await action();
        } catch (error) {
            buttons.forEach(button => { button.disabled = button.dataset.wasDisabled === "1"; });
            this.view.update({ message: error.message || "Fehler.", messageType: "error" });
            return;
        }
        if (this.root.isConnected) buttons.forEach(button => { if (button.isConnected) button.disabled = button.dataset.wasDisabled === "1"; });
    }

    /** Anmeldung abschließen und die angemeldete Ansicht zeigen. */
    async loggedIn(action) {
        const extra = await action();
        await this.view.showLoggedIn({ message: extra?.message ?? "Angemeldet. Deine Daten werden abgeglichen.", messageType: "ok" });
    }

    /** Einrichtung abschließen: Wiederherstellungscodes zeigen. */
    async finishSetup(action) {
        const result = await action();
        if (result.recoveryCodes?.length) {
            this.view.setState({ name: "codes", codes: result.recoveryCodes, email: this.view.state.email });
        } else {
            await this.view.showLoggedIn({ message: "Angemeldet.", messageType: "ok" });
        }
    }
}
