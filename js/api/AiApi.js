/**
 * Schnittstelle zur KI für das Anschreiben (/api/ai/...). Fehler als Error mit der Meldung des Servers (error.status).
 */
export class AiApi {

    static async request(path, body = null, headers = {}) {
        let response;
        try {
            response = await fetch(path, body === null
                ? { method: "GET", cache: "no-store" }
                : { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
        } catch {
            const error = new Error("Der Server ist nicht erreichbar.");
            error.status = 0;
            throw error;
        }
        const data = await response.json().catch(() => null);
        if (!response.ok) {
            const error = new Error(data?.error || `Fehler ${response.status}`);
            error.status = response.status;
            throw error;
        }
        return data ?? {};
    }

    /** @returns {Promise<{serviceAvailable: boolean, loggedIn: boolean, paid: boolean, used: number, limit: number, provider: string, model: string}>} */
    static status() {
        return AiApi.request("/api/ai/status");
    }

    /** @returns {Promise<object>} Guthaben, Preis und letzte Buchungen (nur angemeldet). */
    static credit() {
        return AiApi.request("/api/ai/credit");
    }

    /**
     * Fehlende Felder beim Import mit KI ergänzen (Claude, Schlüssel des Betreibers, angemeldet).
     * @param {{text: string, fields: string[], url?: string, board?: string, share?: boolean}} payload
     * @returns {Promise<{values: object, left: number}>}
     */
    static fillFields(payload) {
        return AiApi.request("/api/ai/fill-fields", payload);
    }

    /**
     * @param {{system: string, prompt: string}} task Auftrag.
     * @param {"own"|"openrouter"|"service"} mode Weg.
     * @param {string} [key] Eigener Schlüssel (bei "own" und "openrouter").
     * @param {string} [model] Modell (nur OpenRouter).
     * @returns {Promise<{text: string, balanceCents?: number}>} Antwort.
     */
    static coverLetter(task, mode, key = "", model = "") {
        const body = { mode, system: task.system, prompt: task.prompt, ...(model ? { model } : {}) };
        return AiApi.request("/api/ai/cover-letter", body, mode === "service" ? {} : { "X-AI-Key": key });
    }
}
