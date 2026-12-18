// server/account/MailLayout.js

/**
 * Einheitlicher Aufbau aller Mails (Text und HTML):
 *
 *   Kunde:     "Guten Tag," - Inhalt - "Mit freundlichen Grüßen" - Unterschrift - Fußzeile mit Anbieterangaben
 *   Betreiber: "Hallo," - Inhalt - Hinweis "automatische Nachricht"
 *
 * Unterschrift: MAIL_SIGNATURE (mehrzeilig) oder sonst
 *   Ihr Bewerbungsmanager-Team
 *   <LEGAL_NAME>
 *   <Adresse der App ohne https://>
 * Fußzeile: LEGAL_NAME, LEGAL_STREET, LEGAL_CITY, LEGAL_EMAIL, Link zum Impressum. Eine vollständige Absenderangabe
 * mit Anschrift wirkt seriös und hilft gegen die Einstufung als Spam.
 *
 * Die HTML-Fassung ist schlicht (eine Spalte, Inline-Styles, keine Bilder, keine externen Inhalte): Text-Absätze
 * laufen durch (Zeilenumbrüche des Textes werden zu Leerzeichen), Links klickbar, ausgerichtete Zeilen
 * ("Betrag:   6,00 €", z.B. Bankdaten, Bestellbestätigung) werden eine zweispaltige Tabelle.
 * Links mit Beschriftung: eine Zeile "[Abbestellen](https://...)" wird im HTML ein Link "Abbestellen" (Adresse nicht
 * sichtbar), im Text "Abbestellen: https://...". In der Fußzeile wird "Impressum: https://..." ebenso ein Link.
 * Schmale Bildschirme (iPhone): Aufbau mit Tabellen über die volle Breite, lange Adressen brechen um, damit das
 * Mailprogramm die Mail nicht verkleinert; Fußzeilen brechen nur an den Punkten (" · ") um.
 */
export class MailLayout {
    static env(name) {
        return String(process.env[name] ?? "").trim();
    }

    /** Adresse der App ohne Protokoll, z.B. bewerbungsmanager.dd-office.de */
    static host(origin) {
        const url = String(origin || MailLayout.env("APP_URL"));
        try {
            return new URL(url).host;
        } catch {
            return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
        }
    }

    static signature(origin) {
        const custom = MailLayout.env("MAIL_SIGNATURE");
        if (custom) return custom.replace(/\r/g, "").split("\n").map(line => line.trimEnd());
        return ["Ihr Bewerbungsmanager-Team", MailLayout.env("LEGAL_NAME"), MailLayout.host(origin)].filter(Boolean);
    }

    static footer(origin) {
        const app = String(origin || MailLayout.env("APP_URL")).replace(/\/$/, "");
        const address = [MailLayout.env("LEGAL_NAME"), MailLayout.env("LEGAL_STREET"), MailLayout.env("LEGAL_CITY")].filter(Boolean).join(" · ");
        const contact = [MailLayout.env("LEGAL_EMAIL"), MailLayout.env("LEGAL_PHONE") ? `Tel. ${MailLayout.env("LEGAL_PHONE")}` : ""].filter(Boolean).join(" · ");
        return [address, contact, app ? `Impressum: ${app}/#/impressum` : ""].filter(Boolean);
    }

    /** Leere Zeilen am Anfang/Ende und doppelte Leerzeilen entfernen. */
    static tidy(lines) {
        const result = [];
        for (const raw of lines) {
            if (raw === null || raw === undefined) continue;
            const line = String(raw).replace(/\s+$/, "");
            if (line === "" && (result.length === 0 || result[result.length - 1] === "")) continue;
            result.push(line);
        }
        while (result.length && result[result.length - 1] === "") result.pop();
        return result;
    }

    /**
     * @param {{ lines: string[], audience?: "customer"|"owner", origin?: string }} options
     * @returns {{ text: string, html: string }}
     */
    static compose({ lines, audience = "customer", origin = "" }) {
        const body = MailLayout.tidy(lines);
        const blocks = audience === "owner"
            ? [["Hallo,"], body, ["--", "Automatische Nachricht des Bewerbungsmanagers"]]
            : [["Guten Tag,"], body, ["Mit freundlichen Grüßen", "", ...MailLayout.signature(origin)], ["--", ...MailLayout.footer(origin)]];
        const text = blocks.map(block => block.map(MailLayout.plainLinks).join("\n")).join("\n\n");
        return { text, html: MailLayout.html(blocks, audience) };
    }

    static escape(value) {
        return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    static LABELED_LINK = /\[([^\]]{1,60})\]\((https?:\/\/[^\s)]+)\)/g;

    /** Text-Fassung: "[Abbestellen](url)" -> "Abbestellen: url" */
    static plainLinks(line) {
        return String(line).replace(MailLayout.LABELED_LINK, (match, label, url) => `${label}: ${url}`);
    }

    static linkify(escaped) {
        const style = "color:#1d4ed8;word-break:break-all";
        // Beschriftete Links zuerst (Adresse unsichtbar), dann freie Adressen
        const parts = escaped.split(MailLayout.LABELED_LINK);
        let html = "";
        for (let i = 0; i < parts.length; i += 3) {
            html += parts[i].replace(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g, url => `<a href="${url}" style="${style}">${url}</a>`);
            if (i + 2 < parts.length) html += `<a href="${parts[i + 2]}" style="color:#1d4ed8;font-weight:bold">${parts[i + 1]}</a>`;
        }
        return html;
    }

    /** Fußzeile: "Impressum: url" als Link; Abschnitte zwischen " · " brechen nicht um. */
    static footerLine(line) {
        const impressum = /^Impressum: (https?:\/\/\S+)$/.exec(line);
        if (impressum) return `<a href="${MailLayout.escape(impressum[1])}" style="color:#6b7280">Impressum</a>`;
        return line.split(" · ").map(part => `<span style="white-space:nowrap">${MailLayout.linkify(MailLayout.escape(part))}</span>`).join(" · ");
    }

    static html(blocks, audience) {
        const font = "font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937";
        const cell = "padding:3px 0;vertical-align:top";
        const row = /^\s*([^:]{1,30}:)\s{2,}(\S.*)$/;
        const paragraph = (lines, keepBreaks = false) => {
            const html = line => MailLayout.linkify(MailLayout.escape(line.trim()));
            if (lines.some(line => row.test(line))) {
                // Tabelle: "Label:   Wert"; Zeilen ohne Wert (z.B. "Bestellbestätigung:") als Überschrift
                const rows = lines.map(line => {
                    // in der Tabelle reicht ein Leerzeichen nach dem Doppelpunkt ("Verwendungszweck: BM-...")
                    const match = row.exec(line) ?? /^\s*([^:]{1,30}:)\s+(\S.*)$/.exec(line);
                    if (match) return `<tr><td style="${cell};padding-right:16px;color:#4b5563;white-space:nowrap">${html(match[1])}</td><td style="${cell}">${html(match[2])}</td></tr>`;
                    return `<tr><td colspan="2" style="${cell};font-weight:bold">${html(line)}</td></tr>`;
                }).join("");
                return `<table role="presentation" style="border-collapse:collapse;margin:0 0 14px;${font}">${rows}</table>`;
            }
            // Aufzählungen ("• ...") und beschriftete Links ("[Abbestellen](...)") stehen je auf eigener Zeile
            const breaks = keepBreaks || lines.some(line => /^\s*•|^\[[^\]]+\]\(https?:/.test(line.trim()));
            return `<p style="margin:0 0 14px">${lines.map(html).join(breaks ? "<br>" : " ")}</p>`;
        };
        const split = lines => {
            const groups = [[]];
            lines.forEach(line => (line === "" ? groups.push([]) : groups[groups.length - 1].push(line)));
            return groups.filter(group => group.length);
        };
        const [greeting, body, closing, footer] = blocks;
        const parts = [
            ...split(greeting).map(group => paragraph(group)),
            ...split(body).map(group => paragraph(group)),
            ...split(closing ?? []).filter(group => group[0] !== "--").map(group => paragraph(group, true))
        ];
        const foot = footer ? footer.filter(line => line !== "--") : closing?.[0] === "--" ? closing.slice(1) : [];
        const wrap = "width:100%;border-collapse:collapse";
        return [
            "<!DOCTYPE html>",
            "<html lang=\"de\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
            "<meta name=\"x-apple-disable-message-reformatting\"><meta name=\"format-detection\" content=\"telephone=no, address=no, email=no, date=no\"></head>",
            `<body style="margin:0;padding:0;background:#f3f4f6;-webkit-text-size-adjust:100%;text-size-adjust:100%">`,
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${wrap};background:#f3f4f6"><tr><td align="center" style="padding:16px 8px">`,
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${wrap};max-width:640px"><tr><td style="background:#ffffff;border-radius:8px;padding:22px 20px;${font};word-wrap:break-word;overflow-wrap:break-word">`,
            audience === "customer" ? `<div style="font-size:18px;font-weight:bold;color:#1e3a8a;margin-bottom:18px">Bewerbungsmanager</div>` : "",
            ...parts,
            "</td></tr>",
            foot.length ? `<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#6b7280;padding:12px 20px">${foot.map(line => MailLayout.footerLine(line)).join("<br>")}</td></tr>` : "",
            "</table>",
            "</td></tr></table></body></html>"
        ].filter(Boolean).join("\n");
    }
}
