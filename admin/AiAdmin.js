import { AdminConfirm } from "./AdminConfirm.js";

// admin/AiAdmin.js
/**
 * Adminbereich → KI: echte Kosten (Mistral) neben dem, was die Benutzer bezahlt haben - je Monat und je Anfrage,
 * Abfrage von Budget/Guthaben bei Mistral, Aufladungen bei Mistral (Datum, Betrag) und Käufe von KI-Guthaben.
 * Daten: /api/admin/ai (server/ai/AiAdmin.js).
 */
export class AiAdmin {
    constructor(container) {
        this.container = container;
        this.data = null;
        this.mistral = null;
        this.showAllRequests = false;
    }

    /** Mistral: Credits, Aufladungen und Rechnungen. */
    static BILLING_URL = "https://admin.mistral.ai/organization/billing";

    static esc(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    /** Cent -> "1,23 €"; kleine Beträge (echte Kosten) mit bis zu 4 Nachkommastellen beim Cent. */
    static money(cents, precise = false) {
        const value = (Number(cents) || 0) / 100;
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: precise ? 5 : 2 }).format(value);
    }

    /** Preis je 1 Mio. Tokens: "0,10 €". */
    static rate(value) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(value) || 0);
    }

    static number(value) {
        return new Intl.NumberFormat("de-DE").format(Number(value) || 0);
    }

    static date(value) {
        const time = Date.parse(value ?? "");
        return Number.isNaN(time) ? "" : new Date(time).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
    }

    static day(value) {
        const [year, month, day] = String(value ?? "").split("-");
        return year && month && day ? `${day}.${month}.${year}` : String(value ?? "");
    }

    async request(path, body) {
        const response = await fetch(`/api/admin${path}`, body
            ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
            : { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Fehler ${response.status}`);
        return data;
    }

    async render() {
        this.container.innerHTML = "<p>Wird geladen ...</p>";
        try {
            this.data = await this.request("/ai");
        } catch (error) {
            this.container.innerHTML = `<p class="admin-warning">${AiAdmin.esc(error.message)}</p>`;
            return;
        }
        this.draw();
        this.loadMistral();
        this.loadFill();
    }

    // ---------- KI-Ergänzung beim Import (Claude): ein/aus, Grenzen, gesperrte Konten ----------

    async loadFill() {
        try {
            this.fill = await this.request("/ai/fill");
        } catch (error) {
            this.fill = { error: error.message };
        }
        this.drawFill();
    }

    drawFill() {
        const box = this.container.querySelector("#aiFill");
        if (!box || !this.fill) return;
        const esc = AiAdmin.esc;
        const fill = this.fill;
        if (fill.error) {
            box.innerHTML = `<p class="admin-warning">${esc(fill.error)}</p>`;
            return;
        }
        const limitText = fill.dailyLimit === null ? `${fill.defaultDailyLimit} (Standard)` : String(fill.dailyLimit);
        box.innerHTML = `
            ${fill.claudeKeyInMistral ? `<p class="admin-warning"><strong>Der Claude-Schlüssel steht im Feld "Mistral: API-Schlüssel"</strong> (KI für Anschreiben). Dort wird er nicht verwendet - Claude dient nur zum Ergänzen fehlender Felder. Bitte beim Mistral-Feld auf "Entfernen" klicken (oder den Mistral-Schlüssel eintragen) und den Claude-Schlüssel bei "Claude: API-Schlüssel" eintragen. <a href="#reiter=einrichtung&amp;schritt=ai&amp;feld=AI_API_KEY">Zum Mistral-Feld</a> · <a href="#reiter=einrichtung&amp;schritt=ai&amp;feld=ANTHROPIC_API_KEY">Zum Claude-Feld</a></p>` : ""}
            ${fill.configured ? "" : `<p class="admin-warning">Kein Claude-Schlüssel eingetragen - der Knopf ist für niemanden sichtbar. <a href="#reiter=einrichtung&amp;schritt=ai&amp;feld=ANTHROPIC_API_KEY">Jetzt eintragen: Einrichtung → KI → Claude: API-Schlüssel</a></p>`}
            ${fill.configured ? `<div class="admin-row"><button type="button" class="secondary" data-fill-test>Verbindung zu Claude testen</button> <span class="muted">prüft Schlüssel, Guthaben und Modell (kostet praktisch nichts)</span></div>` : ""}
            ${fill.test ? `<p class="${fill.test.ok ? "admin-ok" : "admin-warning"}">${esc(fill.test.message)}</p>` : ""}
            <label class="admin-restart-check"><input type="checkbox" data-fill-enabled ${fill.enabled ? "checked" : ""}> <strong>KI-Ergänzung für Benutzer eingeschaltet</strong> (aus: der Knopf "Fehlende Felder mit KI ergänzen" verschwindet; du als Admin kannst weiter testen)</label>
            <div class="admin-ai-tiles">
                <div><span>Heute genutzt (alle)</span><strong>${AiAdmin.number(fill.usedToday)}${fill.totalDailyLimit ? ` / ${AiAdmin.number(fill.totalDailyLimit)}` : ""}</strong></div>
                <div><span>Je Konto und Tag</span><strong>${esc(limitText)}</strong></div>
                <div><span>Modell</span><strong>${esc(fill.model)}</strong></div>
            </div>
            <form class="admin-row admin-ai-topup" data-fill-limits>
                <label>Je Konto und Tag <input type="number" min="0" max="10000" name="dailyLimit" value="${fill.dailyLimit ?? ""}" placeholder="${esc(fill.defaultDailyLimit)}"></label>
                <label>Alle zusammen je Tag (0 = ohne Grenze) <input type="number" min="0" max="10000" name="totalDailyLimit" value="${fill.totalDailyLimit || 0}"></label>
                <button type="submit" class="secondary">Grenzen speichern</button>
            </form>
            <p class="muted"><strong>Missbrauchsschutz:</strong> Konten werden sofort automatisch gesperrt (mit Begründung hier in der Liste), wenn der Text Anweisungen an die KI enthält, mehr als 6 Anfragen in 2 Minuten kommen, dieselbe Anzeige 3-mal mit neuer Kennung geschickt wird oder 5 Anfragen in einer Stunde an der Grenze bzw. an "schon ergänzt" scheitern. Für dich als Admin gilt das nicht.</p>
            <p class="muted">Je Bewerbung geht die Ergänzung nur einmal (für dich als Admin ohne Grenze). Die Kosten je Anfrage stehen unten bei den Anfragen. Leeres Feld bei "Je Konto und Tag" = Wert aus der Einrichtung (AI_FILL_DAILY_LIMIT).</p>
            <h4>Gesperrte Konten (${fill.blocked.length})</h4>
            ${fill.blocked.length ? `<table class="admin-table"><thead><tr><th>Konto</th><th>Gesperrt am</th><th>Grund</th><th></th></tr></thead><tbody>${fill.blocked.map(entry => `
                <tr><td>${esc(entry.email)}${entry.auto ? ` <span class="admin-improvement-state admin-improvement-state--warn">automatisch</span>` : ""}</td><td>${esc(AiAdmin.date(entry.at))}</td><td>${esc(entry.note)}</td>
                <td><button type="button" class="secondary" data-fill-unblock="${esc(entry.id)}">Entsperren</button></td></tr>`).join("")}</tbody></table>` : `<p class="muted">Keine.</p>`}
            <form class="admin-row admin-ai-topup" data-fill-block>
                <label>E-Mail des Kontos <input type="email" name="email" required placeholder="kunde@beispiel.de"></label>
                <label>Grund (optional) <input type="text" name="note" maxlength="200" placeholder="z.B. sehr viele Anfragen"></label>
                <button type="submit" class="danger">KI-Ergänzung sperren</button>
            </form>
            ${this.fillMessage ? `<p class="${this.fillMessageError ? "admin-warning" : "muted"}">${esc(this.fillMessage)}</p>` : ""}`;
        const save = async (path, body, message) => {
            try {
                this.fill = await this.request(path, body);
                this.fillMessage = message;
                this.fillMessageError = false;
            } catch (error) {
                this.fillMessage = error.message;
                this.fillMessageError = true;
            }
            this.drawFill();
        };
        box.querySelector("[data-fill-test]")?.addEventListener("click", event => {
            event.target.disabled = true;
            event.target.textContent = "Teste ...";
            save("/ai/fill-test", {}, "");
        });
        box.querySelector("[data-fill-enabled]").onchange = event => save("/ai/fill", { enabled: event.target.checked }, event.target.checked ? "KI-Ergänzung eingeschaltet." : "KI-Ergänzung abgeschaltet.");
        box.querySelector("[data-fill-limits]").onsubmit = event => {
            event.preventDefault();
            const form = new FormData(event.target);
            const daily = String(form.get("dailyLimit") ?? "").trim();
            save("/ai/fill", { dailyLimit: daily === "" ? null : Number(daily), totalDailyLimit: Number(form.get("totalDailyLimit") || 0) }, "Grenzen gespeichert.");
        };
        box.querySelector("[data-fill-block]").onsubmit = event => {
            event.preventDefault();
            const form = new FormData(event.target);
            save("/ai/fill-block", { email: form.get("email"), note: form.get("note") }, "Konto gesperrt.");
        };
        box.querySelectorAll("[data-fill-unblock]").forEach(button => {
            button.onclick = () => save("/ai/fill-unblock", { id: button.dataset.fillUnblock }, "Konto entsperrt.");
        });
    }

    async loadMistral() {
        this.mistral = { loading: true };
        this.drawMistral();
        try {
            this.mistral = await this.request("/ai/mistral");
        } catch (error) {
            this.mistral = { error: error.message };
        }
        this.drawMistral();
    }

    draw() {
        const data = this.data;
        const esc = AiAdmin.esc;
        const money = AiAdmin.money;
        const current = data.months[0]?.month === new Date().toISOString().slice(0, 7) ? data.months[0] : null;
        const profit = month => month.chargedCents - month.costCents;
        const requests = this.showAllRequests ? data.recent : data.recent.slice(0, 20);
        this.container.innerHTML = `
            ${data.configured ? "" : `<p class="admin-warning">Die KI des Bewerbungsmanagers ist nicht eingerichtet (Einrichtung → KI für Anschreiben → Mistral: API-Schlüssel). Es fallen keine Kosten an.</p>`}
            <div class="admin-card">
                <h3>KI-Ergänzung beim Import (Claude)</h3>
                <div id="aiFill"></div>
            </div>

            <div class="admin-card">
                <h3>Mistral: Budget und Guthaben</h3>
                <div id="aiMistral"></div>
            </div>

            <div class="admin-card">
                <h3>Diesen Monat</h3>
                <div class="admin-ai-tiles">
                    <div><span>Anschreiben</span><strong>${AiAdmin.number(current?.requests ?? 0)}</strong></div>
                    <div><span>Bezahlt von Benutzern</span><strong>${money(current?.chargedCents ?? 0)}</strong></div>
                    <div><span>Echte Kosten (Mistral)</span><strong>${money(current?.costCents ?? 0, true)}</strong></div>
                    <div><span>Differenz</span><strong>${money(current ? profit(current) : 0)}</strong></div>
                    <div><span>Guthaben bei Mistral (geschätzt)</span><strong>${data.estimatedBalanceCents === null ? "–" : money(data.estimatedBalanceCents)}</strong></div>
                </div>
                <p class="muted">Echte Kosten aus den Tokens jeder Antwort × Preis je 1 Mio. Tokens zum Zeitpunkt der Anfrage (siehe „Preise von Mistral“). „Bezahlt von Benutzern“ ist der abgebuchte Preis je Anschreiben (brutto, ${money(data.priceCents)}) - davon gehen noch Umsatzsteuer und Gebühren der Zahlung ab. Geschätztes Guthaben = Aufladungen − echte Kosten seit der ersten eingetragenen Aufladung.</p>
            </div>

            <div class="admin-card">
                <h3>Preise von Mistral (€ je 1 Mio. Tokens)</h3>
                ${this.pricesHtml()}
            </div>

            <div class="admin-card">
                <h3>Je Monat</h3>
                ${data.months.length ? `<table class="admin-table">
                    <thead><tr><th>Monat</th><th>Anschreiben</th><th>Tokens (Ein/Aus)</th><th>Bezahlt von Benutzern</th><th>Echte Kosten</th><th>Differenz</th></tr></thead>
                    <tbody>${data.months.map(month => `<tr>
                        <td>${esc(month.month.slice(5))}.${esc(month.month.slice(0, 4))}</td>
                        <td>${AiAdmin.number(month.requests)}</td>
                        <td>${AiAdmin.number(month.inputTokens)} / ${AiAdmin.number(month.outputTokens)}</td>
                        <td>${money(month.chargedCents)}</td>
                        <td>${money(month.costCents, true)}</td>
                        <td>${money(profit(month))}</td></tr>`).join("")}</tbody>
                </table>` : `<p class="muted">Noch keine Anfragen über die KI des Bewerbungsmanagers.</p>`}
            </div>

            <div class="admin-card">
                <h3>Je Anfrage</h3>
                ${data.recent.length ? `<table class="admin-table">
                    <thead><tr><th>Zeit</th><th>Konto</th><th>Modell</th><th>Tokens (Ein/Aus)</th><th>Bezahlt vom Benutzer</th><th>Echte Kosten</th></tr></thead>
                    <tbody>${requests.map(entry => `<tr>
                        <td>${esc(AiAdmin.date(entry.at))}</td>
                        <td><code>${esc(entry.account)}</code></td>
                        <td>${esc(entry.model)}</td>
                        <td>${AiAdmin.number(entry.inputTokens)} / ${AiAdmin.number(entry.outputTokens)}</td>
                        <td>${money(entry.chargedCents)}</td>
                        <td>${money(entry.costCents, true)}</td></tr>`).join("")}</tbody>
                </table>
                ${data.recent.length > 20 ? `<button type="button" class="secondary" data-ai-all>${this.showAllRequests ? "Weniger anzeigen" : `Alle ${data.recent.length} anzeigen`}</button>` : ""}
                <p class="muted">Ohne Inhalte - nur Tokens und Beträge. Konto = Anfang der Konto-Kennung. Anfragen mit eigenem Schlüssel der Benutzer kosten dich nichts und stehen hier nicht.</p>` : `<p class="muted">Noch keine Anfragen.</p>`}
            </div>

            <div class="admin-card">
                <h3>Aufladungen bei Mistral</h3>
                <p><a href="${AiAdmin.BILLING_URL}" target="_blank" rel="noopener">Mistral → Billing öffnen ↗</a> - dort Credits aufladen und Rechnungen ansehen</p>
                <form class="admin-row admin-ai-topup" data-ai-topup>
                    <label>Datum <input type="date" name="date" required value="${new Date().toISOString().slice(0, 10)}"></label>
                    <label>Betrag (€) <input type="text" name="amount" inputmode="decimal" placeholder="10,00" required></label>
                    <label>Notiz <input type="text" name="note" maxlength="120" placeholder="z.B. Rechnungsnummer"></label>
                    <label>Link (optional) <input type="url" name="link" maxlength="500" placeholder="https://admin.mistral.ai/... (Rechnung)"></label>
                    <button type="submit" class="primary">Eintragen</button>
                </form>
                ${data.topups.length ? `<table class="admin-table">
                    <thead><tr><th>Datum</th><th>Betrag</th><th>Notiz</th><th>Bei Mistral</th><th></th></tr></thead>
                    <tbody>${data.topups.map(topup => `<tr>
                        <td>${esc(AiAdmin.day(topup.date))}</td>
                        <td>${money(topup.amountCents)}</td>
                        <td>${esc(topup.note)}</td>
                        <td><a href="${esc(topup.link || AiAdmin.BILLING_URL)}" target="_blank" rel="noopener">${topup.link ? "Rechnung öffnen ↗" : "Billing öffnen ↗"}</a></td>
                        <td><button type="button" class="secondary" data-ai-topup-delete="${esc(topup.id)}">Löschen</button></td></tr>`).join("")}</tbody>
                    <tfoot><tr><th>Summe</th><th>${money(data.topupCents)}</th><th colspan="3">davon verbraucht (geschätzt): ${money(data.spentSinceTopupCents, true)}</th></tr></tfoot>
                </table>` : `<p class="muted">Noch keine Aufladung eingetragen. Mistral bietet dafür keine Schnittstelle - Aufladungen stehen bei Mistral unter Admin → Billing → Credits.</p>`}
            </div>

            <div class="admin-card">
                <h3>Käufe von KI-Guthaben (Benutzer)</h3>
                ${data.purchases.length ? `<table class="admin-table">
                    <thead><tr><th>Zeit</th><th>Konto</th><th>Betrag</th><th>Zahlung</th></tr></thead>
                    <tbody>${data.purchases.map(purchase => `<tr>
                        <td>${esc(AiAdmin.date(purchase.at))}</td>
                        <td>${esc(purchase.email)}</td>
                        <td>${money(purchase.cents)}</td>
                        <td><code>${esc(purchase.ref)}</code></td></tr>`).join("")}</tbody>
                </table>` : `<p class="muted">Noch keine Käufe.</p>`}
            </div>`;
        this.drawMistral();
        this.drawFill();
        this.bind();
    }

    /** Aktuelle Preise mit Herkunft, Stand der automatischen Aktualisierung und Knopf zum Aktualisieren. */
    pricesHtml() {
        const esc = AiAdmin.esc;
        const rates = this.data.rates;
        const info = rates.info ?? {};
        const source = {
            manual: "fest eingetragen unter Einrichtung → KI für Anschreiben (die automatische Abfrage wird dafür nicht verwendet)",
            auto: `automatisch: ${esc(info.source ?? "")}${info.converted ? `, umgerechnet mit dem EZB-Kurs ${esc(String(info.rate?.usdPerEur ?? "").replace(".", ","))} $ je € vom ${esc(AiAdmin.day(info.rate?.date))}` : " (in US-Dollar, Kurs der EZB nicht abrufbar)"}`,
            default: "Standardwerte - die automatische Abfrage hat noch keine Preise geliefert"
        }[rates.source] ?? "";
        const usd = info.usd ? `${esc(AiAdmin.number(info.usd.input))} $ / ${esc(AiAdmin.number(info.usd.output))} $` : "–";
        return `
            <table class="admin-table">
                <tr><th>Modell</th><td>${esc(this.data.model)}</td></tr>
                <tr><th>Eingabe / Ausgabe</th><td><strong>${esc(AiAdmin.rate(rates.input))} / ${esc(AiAdmin.rate(rates.output))}</strong></td></tr>
                <tr><th>Herkunft</th><td>${source}</td></tr>
                <tr><th>Preisliste (US-Dollar)</th><td>${usd}</td></tr>
                <tr><th>Zuletzt aktualisiert</th><td>${esc(AiAdmin.date(info.updatedAt)) || "noch nie"}${info.checkedAt ? ` · zuletzt geprüft ${esc(AiAdmin.date(info.checkedAt))}` : ""} · danach monatlich automatisch</td></tr>
            </table>
            ${info.error ? `<p class="admin-warning">Letzte Abfrage fehlgeschlagen: ${esc(info.error)} - es gelten die zuletzt gefundenen Preise; neuer Versuch am nächsten Tag.</p>` : ""}
            ${this.priceMessage ? `<p class="muted">${esc(this.priceMessage)}</p>` : ""}
            <button type="button" class="secondary" data-ai-prices>Preise jetzt aktualisieren</button>
            <p class="muted">Mistral bietet keine Schnittstelle für Preise. Quelle ist die öffentliche Preisliste von LiteLLM (GitHub), die die Mistral-Preise in US-Dollar führt. Bereits mitgeschriebene Anfragen behalten den Preis, der zu ihrem Zeitpunkt galt.</p>`;
    }

    /** Werte der Mistral-Abfrage als Tabelle (Aufbau der Antwort ist bei Mistral noch Beta). */
    static table(data, prefix = "") {
        if (data === null || typeof data !== "object") return "";
        const rows = [];
        const walk = (value, path) => {
            if (value !== null && typeof value === "object") {
                Object.entries(value).forEach(([key, item]) => walk(item, path ? `${path} → ${key}` : key));
            } else {
                rows.push(`<tr><th>${AiAdmin.esc(path)}</th><td>${AiAdmin.esc(value === null ? "–" : value)}</td></tr>`);
            }
        };
        walk(data, prefix);
        return rows.length ? `<table class="admin-table">${rows.join("")}</table>` : "";
    }

    drawMistral() {
        const box = this.container.querySelector("#aiMistral");
        if (!box) return;
        const state = this.mistral;
        const reload = `<button type="button" class="secondary" data-ai-mistral>Neu abfragen</button>`;
        if (!state || state.loading) {
            box.innerHTML = "<p>Wird bei Mistral abgefragt ...</p>";
            return;
        }
        if (state.error) {
            box.innerHTML = `<p class="admin-warning">${AiAdmin.esc(state.error)}</p>${reload}`;
            return;
        }
        if (!state.configured) {
            box.innerHTML = `<p class="muted">Kein Mistral-Schlüssel eingetragen.</p>`;
            return;
        }
        const parts = state.results.map(result => {
            if (result.ok) return `<h4>${AiAdmin.esc(result.label)}</h4>${AiAdmin.table(result.data) || "<p class='muted'>Keine Angaben.</p>"}`;
            const reason = result.status === 401 || result.status === 403
                ? "Der Schlüssel darf das nicht abfragen (bei Mistral fehlt die Berechtigung „see_org_inference_usage“)."
                : result.status === 404 ? "Diese Abfrage bietet Mistral (noch) nicht an." : result.status ? `Mistral meldet ${result.status}.` : "Mistral ist nicht erreichbar.";
            return `<h4>${AiAdmin.esc(result.label)}</h4><p class="muted">${AiAdmin.esc(reason)}</p>`;
        }).join("");
        box.innerHTML = `${parts}
            <p class="muted">Abgefragt ${AiAdmin.esc(AiAdmin.date(state.checkedAt))} mit dem Betreiber-Schlüssel - kostet keine Tokens. Guthaben und Verlauf der Credits zeigt Mistral sicher unter
               <a href="https://admin.mistral.ai/organization/billing" target="_blank" rel="noopener">Admin → Billing</a>, den Verbrauch unter
               <a href="https://admin.mistral.ai/organization/usage" target="_blank" rel="noopener">Admin → Usage</a>.</p>
            ${reload}`;
        box.querySelector("[data-ai-mistral]").onclick = () => this.loadMistral();
    }

    bind() {
        const form = this.container.querySelector("[data-ai-topup]");
        if (form) form.onsubmit = async event => {
            event.preventDefault();
            const values = Object.fromEntries(new FormData(form));
            try {
                this.data = await this.request("/ai/topup", values);
                this.draw();
            } catch (error) {
                alert(error.message);
            }
        };
        this.container.querySelectorAll("[data-ai-topup-delete]").forEach(button => {
            button.onclick = async () => {
                if (!(await AdminConfirm.ask({ title: "Aufladung löschen?", message: "Der Eintrag wird aus der Liste entfernt; bei Mistral ändert sich nichts.", confirm: "Löschen" }))) return;
                this.data = await this.request("/ai/topup-delete", { id: button.dataset.aiTopupDelete });
                this.draw();
            };
        });
        const pricesButton = this.container.querySelector("[data-ai-prices]");
        if (pricesButton) pricesButton.onclick = async () => {
            pricesButton.disabled = true;
            pricesButton.textContent = "Wird abgefragt ...";
            try {
                this.data = await this.request("/ai/prices-update", {});
                this.priceMessage = this.data.priceUpdate?.updated ? "Preise aktualisiert." : `Nicht aktualisiert: ${this.data.priceUpdate?.error ?? "unbekannter Fehler"}`;
            } catch (error) {
                this.priceMessage = error.message;
            }
            this.draw();
        };
        const all = this.container.querySelector("[data-ai-all]");
        if (all) all.onclick = () => {
            this.showAllRequests = !this.showAllRequests;
            this.draw();
        };
    }
}
