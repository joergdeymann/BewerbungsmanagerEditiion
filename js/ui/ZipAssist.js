// js/ui/ZipAssist.js
/**
 * Hilfe bei Postleitzahlen in allen Adressformularen (Firma, Arbeitsort, Absender, Rechnungsadresse):
 * - Eingabe einer deutschen PLZ (5 Ziffern) setzt den Ort, wenn er leer ist oder nicht zur PLZ passt
 *   (gibt es mehrere Orte, den ersten und einen Hinweis mit den anderen).
 * - Passen Ort oder Straße nicht zur PLZ, erscheint unter dem Feld eine Warnung - gespeichert werden darf trotzdem.
 * Nachgeschlagen wird über den Server (/api/geo/city, /api/geo/check - OpenPLZ API). Ohne Verbindung passiert nichts.
 */
export class ZipAssist {
    /** Felder je Formular (Selektoren). country: leer oder Deutschland -> prüfen. */
    static GROUPS = [
        { zip: "#zip", city: "#city", street: "#street", house: "#houseNumber", country: "#country" },
        { zip: "#jobZip", city: "#jobCity", street: "#jobStreet", house: "#jobHouseNumber", country: "#jobCountry" },
        { zip: '[data-profile-field="zip"]', city: '[data-profile-field="city"]', street: '[data-profile-field="street"]' },
        { zip: '[data-billing="zip"]', city: '[data-billing="city"]', street: '[data-billing="street"]', country: '[data-billing="country"]' }
    ];
    static CONTAINER = "form, fieldset, .cover-letter__grid, .payment-billing-grid, .field-grid, section";
    static DELAY_MS = 400;

    static install(root = document) {
        if (ZipAssist.installed) return;
        ZipAssist.installed = true;
        root.addEventListener("input", event => ZipAssist.onInput(event.target));
        root.addEventListener("change", event => ZipAssist.onChange(event.target));
    }

    static groupOf(element) {
        if (!(element instanceof Element)) return null;
        for (const group of ZipAssist.GROUPS) {
            const role = ["zip", "city", "street", "house"].find(key => group[key] && element.matches(group[key]));
            if (!role) continue;
            const scope = element.closest(ZipAssist.CONTAINER) ?? document;
            const find = key => (group[key] ? scope.querySelector(group[key]) ?? document.querySelector(group[key]) : null);
            return { role, zip: find("zip"), city: find("city"), street: find("street"), house: find("house"), country: find("country") };
        }
        return null;
    }

    static german(fields) {
        const country = String(fields.country?.value ?? "").trim();
        return !country || /^(?:d|de|deu|deutschland|germany)$/i.test(country);
    }

    /** PLZ eingegeben: Ort nachschlagen (kurz warten, bis fertig getippt ist). */
    static onInput(element) {
        const fields = ZipAssist.groupOf(element);
        if (!fields || fields.role !== "zip" || !ZipAssist.german(fields)) return;
        clearTimeout(ZipAssist.timer);
        const zip = String(element.value ?? "").trim();
        if (!/^\d{5}$/.test(zip)) return;
        ZipAssist.timer = setTimeout(() => ZipAssist.fillCity(fields, zip), ZipAssist.DELAY_MS);
    }

    static async fillCity(fields, zip) {
        const data = await ZipAssist.request(`/api/geo/city?zip=${encodeURIComponent(zip)}`);
        const cities = data?.cities ?? [];
        if (!cities.length || !fields.city || String(fields.zip?.value ?? "").trim() !== zip) {
            if (data && !cities.length) ZipAssist.warn(fields, `Zur PLZ ${zip} ist kein Ort bekannt - bitte prüfen.`);
            return;
        }
        const current = String(fields.city.value ?? "").trim();
        const matches = cities.some(name => ZipAssist.simple(name) === ZipAssist.simple(current));
        if (!matches) {
            fields.city.value = cities[0];
            fields.city.dispatchEvent(new Event("input", { bubbles: true }));
            fields.city.dispatchEvent(new Event("change", { bubbles: true }));
        }
        ZipAssist.warn(fields, cities.length > 1 && !matches ? `Mehrere Orte zur PLZ ${zip}: ${cities.join(", ")} - bitte den richtigen wählen.` : "");
        await ZipAssist.validate(fields);
    }

    /** Ort, Straße oder PLZ geändert: prüfen und ggf. warnen. */
    static onChange(element) {
        const fields = ZipAssist.groupOf(element);
        if (!fields || !ZipAssist.german(fields)) return;
        if (fields.role === "zip") return; // die PLZ prüft fillCity
        ZipAssist.validate(fields);
    }

    static async validate(fields) {
        const zip = String(fields.zip?.value ?? "").trim();
        if (!/^\d{5}$/.test(zip)) return;
        const city = String(fields.city?.value ?? "").trim();
        const street = `${String(fields.street?.value ?? "").trim()} ${String(fields.house?.value ?? "").trim()}`.trim();
        const params = new URLSearchParams({ zip });
        if (city) params.set("city", city);
        if (street) params.set("street", street);
        const result = await ZipAssist.request(`/api/geo/check?${params}`);
        if (!result) return;
        const problems = [];
        if (result.cityOk === false) problems.push(`Ort "${city}" passt nicht zur PLZ ${zip} (${(result.cities ?? []).join(", ") || "unbekannt"})`);
        if (result.streetOk === false) {
            problems.push(result.streetZips?.length
                ? `Straße "${street}" liegt in PLZ ${result.streetZips.join(", ")}, nicht in ${zip}`
                : `Straße "${street}" wurde in PLZ ${zip} nicht gefunden`);
        }
        ZipAssist.warn(fields, problems.length ? `Bitte prüfen: ${problems.join("; ")}. Speichern geht trotzdem.` : "");
    }

    static async request(url) {
        try {
            const response = await fetch(url, { cache: "no-store" });
            return response.ok ? await response.json() : null;
        } catch {
            return null;
        }
    }

    static simple(value) {
        return String(value ?? "").toLowerCase().replace(/\s*\([^)]*\)/g, "").replace(/[^\p{L}\d]+/gu, " ").trim();
    }

    /** Warnung unter dem PLZ-Feld (leer = entfernen). */
    static warn(fields, text) {
        const anchor = fields.zip?.closest("label, .field") ?? fields.zip;
        if (!anchor) return;
        let note = anchor.parentElement?.querySelector(`[data-zip-warning="${fields.zip.id || fields.zip.dataset.profileField || fields.zip.dataset.billing}"]`);
        if (!text) {
            note?.remove();
            return;
        }
        if (!note) {
            note = document.createElement("p");
            note.className = "zip-warning";
            note.setAttribute("role", "status");
            note.dataset.zipWarning = fields.zip.id || fields.zip.dataset.profileField || fields.zip.dataset.billing || "zip";
            anchor.after(note);
        }
        note.textContent = text;
    }
}
