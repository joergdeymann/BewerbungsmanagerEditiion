// admin/login.js - Anmeldung im Adminbereich mit dem Admin-Schlüssel (Webhosting/Plesk)
const form = document.getElementById("adminLoginForm");
const message = document.getElementById("adminLoginMessage");

const show = (text, type = "error") => {
    message.textContent = text;
    message.className = `admin-message admin-message--${type}`;
    message.hidden = false;
};

// Schon angemeldet? Dann direkt in den Adminbereich
fetch("/api/admin/whoami", { cache: "no-store" })
    .then(response => response.ok ? response.json() : null)
    .then(data => {
        if (data?.admin) location.replace("/admin/");
        else if (!data) show("Die Anmeldung mit Schlüssel ist hier nicht eingeschaltet. Auf dem eigenen Server den Adminbereich über localhost öffnen (SSH-Tunnel) oder ADMIN_WEB_LOGIN=1 setzen.", "info");
    })
    .catch(() => {});

form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    try {
        const response = await fetch("/api/admin/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key: form.key.value.trim() })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        location.replace("/admin/");
    } catch (error) {
        show(error.message);
    } finally {
        button.disabled = false;
    }
});
