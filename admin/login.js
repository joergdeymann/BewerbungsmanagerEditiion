// admin/login.js - Anmeldung im Adminbereich (Webhosting/Plesk): mit Passkey oder dem Admin-Schlüssel.
// Nach der Anmeldung mit Schlüssel wird der Passwort-Manager (Chrome/Google) zum Speichern aufgefordert.
import { PasskeyClient } from "/js/api/PasskeyClient.js";

const form = document.getElementById("adminLoginForm");
const message = document.getElementById("adminLoginMessage");
const passkeyBlock = document.getElementById("adminPasskeyBlock");
const passkeyButton = document.getElementById("adminPasskeyButton");

const show = (text, type = "error") => {
    message.textContent = text;
    message.className = `admin-message admin-message--${type}`;
    message.hidden = false;
};

const post = async (url, body = {}) => {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
    return data;
};

// Schon angemeldet? Dann direkt in den Adminbereich
fetch("/api/admin/whoami", { cache: "no-store" })
    .then(response => response.ok ? response.json() : null)
    .then(data => {
        if (data?.admin) location.replace("/admin/");
        else if (!data) show("Die Anmeldung mit Schlüssel ist hier nicht eingeschaltet. Auf dem eigenen Server den Adminbereich über localhost öffnen (SSH-Tunnel) oder ADMIN_WEB_LOGIN=1 setzen.", "info");
        else if (data.passkeys && PasskeyClient.isSupported()) passkeyBlock.hidden = false;
    })
    .catch(() => {});

passkeyButton.addEventListener("click", async () => {
    passkeyButton.disabled = true;
    try {
        const { challengeId, options } = await post("/api/admin/passkey/login-options");
        const credential = await PasskeyClient.get(options);
        await post("/api/admin/passkey/login", { challengeId, credential });
        location.replace("/admin/");
    } catch (error) {
        show(error.message);
    } finally {
        passkeyButton.disabled = false;
    }
});

form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    try {
        await post("/api/admin/login", { key: form.password.value.trim() });
        // Passwort-Manager: erfolgreiche Anmeldung melden, damit Chrome/Google "Speichern?" anbietet
        if (window.PasswordCredential && navigator.credentials?.store) {
            try {
                await navigator.credentials.store(new PasswordCredential({ id: "admin", password: form.password.value.trim(), name: "Admin Bewerbungsmanager" }));
            } catch {
                // nicht unterstützt oder abgelehnt - Anmeldung klappt trotzdem
            }
        }
        location.replace("/admin/");
    } catch (error) {
        show(error.message);
    } finally {
        button.disabled = false;
    }
});
