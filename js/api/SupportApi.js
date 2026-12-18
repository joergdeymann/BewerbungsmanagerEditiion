// js/api/SupportApi.js
/**
 * Support-Anfragen des Benutzers (/api/support, server/support/SupportHandler.js). Fehler als Error mit der
 * Meldung des Servers (error.status).
 */
export class SupportApi {
    static async request(path, body = null) {
        let response;
        try {
            response = await fetch(path, body
                ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" }
                : { cache: "no-store", credentials: "same-origin" });
        } catch {
            throw Object.assign(new Error("Der Server ist gerade nicht erreichbar."), { status: 0 });
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(data?.error || `Fehler ${response.status}`), { status: response.status });
        return data;
    }

    /** @param {boolean} [window] Support-Fenster ist offen (für die Anzeige "online" beim Support). */
    static list(window = false) {
        return SupportApi.request(window ? "/api/support?window=1" : "/api/support");
    }

    static create(ticket) {
        return SupportApi.request("/api/support", ticket);
    }

    static reply(id, text) {
        return SupportApi.request("/api/support/reply", { id, text });
    }

    static read(id) {
        return SupportApi.request("/api/support/read", { id });
    }

    static close(id) {
        return SupportApi.request("/api/support/close", { id });
    }

    static reopen(id) {
        return SupportApi.request("/api/support/reopen", { id });
    }
}
