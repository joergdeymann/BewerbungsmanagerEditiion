// server/account/Mailer.js
import net from "node:net";
import tls from "node:tls";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Versand von E-Mails über SMTP (Port 465 verschlüsselt oder 587 mit STARTTLS, Anmeldung mit AUTH PLAIN)
 * ohne Zusatzpakete. Ohne SMTP_HOST (Entwicklung am eigenen PC) wird die Mail nicht verschickt, sondern in
 * die Konsole und nach data/mail/ geschrieben.
 *
 * Zertifikate werden immer geprüft. Vertraut wird den Zertifizierungsstellen von Node, denen des Betriebssystems
 * (z.B. Windows-Zertifikatspeicher, wo Virenscanner ihr Zertifikat für das Prüfen von Mails ablegen; ab Node
 * 22.15) und optional einer eigenen Datei SMTP_CA_FILE (PEM).
 */
export class Mailer {
    /**
     * @param {{host?: string, port?: number, user?: string, pass?: string, from?: string, outboxDir?: string, tls?: "implicit"|"starttls"|"none", rejectUnauthorized?: boolean, log?: Function}} [config]
     */
    constructor(config = {}) {
        this.host = config.host ?? process.env.SMTP_HOST ?? "";
        this.port = Number(config.port ?? process.env.SMTP_PORT ?? 465);
        this.user = config.user ?? process.env.SMTP_USER ?? "";
        this.pass = config.pass ?? process.env.SMTP_PASS ?? "";
        this.from = config.from ?? process.env.SMTP_FROM ?? this.user;
        this.tlsMode = config.tls ?? (this.port === 465 ? "implicit" : "starttls");
        this.rejectUnauthorized = config.rejectUnauthorized ?? true;
        this.caFile = config.caFile ?? process.env.SMTP_CA_FILE ?? "";
        this.outboxDir = config.outboxDir ?? path.resolve("data", "mail");
        this.log = config.log ?? console.log;
        this.timeoutMs = 20000;
    }

    get isConfigured() {
        return Boolean(this.host);
    }

    /**
     * @param {{to: string, subject: string, text: string, attachments?: {filename: string, content: Buffer, contentType?: string}[]}} mail
     * @returns {Promise<{sent: boolean, file?: string}>} sent=false: nur in die Datei geschrieben.
     */
    async send(mail) {
        const message = this.build(mail);
        const entry = {
            at: new Date().toISOString(),
            to: String(mail.to ?? ""),
            subject: String(mail.subject ?? "").slice(0, 200),
            attachments: (mail.attachments ?? []).map(attachment => `${attachment.filename} (${Math.ceil(Buffer.byteLength(attachment.content ?? "") / 1024)} KB)`),
            bytes: Buffer.byteLength(message)
        };
        if (!this.isConfigured) {
            const result = await this.writeOutbox(mail, message);
            await MailLog.add({ ...entry, result: "outbox", reply: "Kein Mailserver eingestellt - nur in data/mail/ gespeichert" });
            return result;
        }
        let reply = "";
        try {
            reply = await this.deliver(Mailer.address(this.from), Mailer.address(mail.to), message);
        } catch (error) {
            const explained = Mailer.explain(error, this.host);
            await MailLog.add({ ...entry, result: "error", reply: explained.message });
            throw explained;
        }
        await MailLog.add({ ...entry, result: "sent", reply });
        return { sent: true, reply };
    }

    static CERT_ERRORS = ["SELF_SIGNED_CERT_IN_CHAIN", "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
        "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "CERT_UNTRUSTED", "UNABLE_TO_GET_ISSUER_CERT"];

    /** Verständliche Meldung für typische Verbindungsfehler (Zertifikat, Name, Anmeldung). */
    static explain(error, host) {
        const code = error?.code ?? "";
        let text = null;
        if (Mailer.CERT_ERRORS.includes(code)) {
            text = `Dem Zertifikat des Mailservers wird nicht vertraut (${error.message}). `
                + "Häufigste Ursache am eigenen PC: Ein Virenscanner (z.B. Avast, AVG, Kaspersky, ESET, Bitdefender) prüft verschlüsselte Mails "
                + "und schiebt dabei ein eigenes Zertifikat dazwischen. Abhilfe: im Virenscanner das Prüfen von Mails/SMTP abschalten "
                + "oder Node ab Version 22.15 verwenden (nutzt dann den Windows-Zertifikatspeicher) oder das Zertifikat des Virenscanners "
                + "als PEM-Datei exportieren und bei \"Zertifikat (PEM-Datei)\" (SMTP_CA_FILE) eintragen. Auf dem Server bei netcup tritt das normalerweise nicht auf.";
        } else if (code === "ERR_TLS_CERT_ALTNAME_INVALID") {
            text = `Das Zertifikat passt nicht zum Namen "${host}". Bitte den Mailserver genau so eintragen, wie er im netcup-Kundencenter steht (z.B. mxf9a1.netcup.net).`;
        } else if (code === "CERT_HAS_EXPIRED") {
            text = "Das Zertifikat des Mailservers ist abgelaufen - beim Anbieter melden oder die Uhrzeit des Rechners prüfen.";
        } else if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
            text = `Mailserver "${host}" nicht gefunden - Schreibweise prüfen.`;
        } else if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ECONNRESET") {
            text = `Keine Verbindung zum Mailserver "${host}" (${code}) - Port prüfen (465 oder 587) oder ob eine Firewall den Port sperrt.`;
        }
        if (!text) return error;
        return Object.assign(new Error(text), { code, cause: error });
    }

    /** Vertrauenswürdige Zertifizierungsstellen: Node + Betriebssystem (wenn möglich) + SMTP_CA_FILE. */
    async trustedCAs() {
        if (this.ca) return this.ca;
        const list = [...tls.rootCertificates];
        try {
            if (typeof tls.getCACertificates === "function") list.push(...tls.getCACertificates("system"));
        } catch {
            // ältere Node-Version: nur die eingebauten
        }
        if (this.caFile) {
            try {
                list.push(await fs.readFile(this.caFile, "utf-8"));
            } catch (error) {
                throw new Error(`Zertifikatsdatei SMTP_CA_FILE nicht lesbar: ${this.caFile} (${error.code ?? error.message})`);
            }
        }
        this.ca = [...new Set(list)];
        return this.ca;
    }

    async writeOutbox(mail, message) {
        await fs.mkdir(this.outboxDir, { recursive: true });
        const file = path.join(this.outboxDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomBytes(3).toString("hex")}.eml`);
        await fs.writeFile(file, message, { mode: 0o600 });
        this.log(`[Mail] Kein SMTP eingestellt - Mail an ${mail.to} nicht verschickt, sondern gespeichert: ${file}\n${mail.text}\n`);
        return { sent: false, file };
    }

    static address(value) {
        const match = /<([^>]+)>/.exec(String(value));
        const address = (match ? match[1] : String(value)).trim();
        if (!/^[^\s@<>]+@[^\s@<>]+$/.test(address)) throw new Error(`Ungültige E-Mail-Adresse: ${address}`);
        return address;
    }

    static encodeHeader(text) {
        return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, "utf-8").toString("base64")}?=`;
    }

    /**
     * Baut die Mail (RFC 5322/MIME). Mit html: multipart/alternative (Text + HTML), mit Anhängen zusätzlich
     * multipart/mixed. Reply-To: replyTo oder MAIL_REPLY_TO bzw. LEGAL_EMAIL (wenn sie vom Absender abweicht).
     */
    build({ to, subject, text, html = null, attachments = [], replyTo = null, unsubscribe = null }) {
        const fromAddress = Mailer.address(this.from || "app@localhost");
        const domain = fromAddress.split("@")[1];
        const base64 = buffer => buffer.toString("base64").replace(/.{1,76}/g, "$&\r\n");
        const reply = String(replyTo || process.env.MAIL_REPLY_TO || process.env.LEGAL_EMAIL || "").trim();
        const headers = [
            `From: ${this.encodeFrom(this.from || "app@localhost")}`,
            `To: ${Mailer.address(to)}`,
            ...(reply && /^[^\s@<>]+@[^\s@<>]+$/.test(reply) && reply.toLowerCase() !== fromAddress.toLowerCase() ? [`Reply-To: ${reply}`] : []),
            `Subject: ${Mailer.encodeHeader(subject)}`,
            `Date: ${new Date().toUTCString()}`,
            `Message-ID: <${crypto.randomUUID()}@${domain}>`,
            // Abbestellbare Mails (MailPreferences): Abbestellen direkt im Mailprogramm (RFC 2369/8058)
            ...(unsubscribe && /^https:\/\/[^\s<>]+$/.test(unsubscribe) ? [`List-Unsubscribe: <${unsubscribe}>`, "List-Unsubscribe-Post: List-Unsubscribe=One-Click"] : []),
            "Content-Language: de",
            "MIME-Version: 1.0"
        ];
        const textPart = ["Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", base64(Buffer.from(text, "utf-8"))];
        let bodyPart = textPart;
        if (html) {
            const alt = `----=_Alt_${crypto.randomBytes(12).toString("hex")}`;
            bodyPart = [
                `Content-Type: multipart/alternative; boundary="${alt}"`, "",
                `--${alt}`, ...textPart,
                `--${alt}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", base64(Buffer.from(html, "utf-8")),
                `--${alt}--`, ""
            ];
        }
        if (!attachments.length) return [...headers, ...bodyPart].join("\r\n");

        const boundary = `----=_Teil_${crypto.randomBytes(12).toString("hex")}`;
        const parts = [`--${boundary}`, ...bodyPart];
        attachments.forEach(attachment => {
            const name = String(attachment.filename).replace(/["\r\n]/g, "");
            parts.push(
                `--${boundary}`,
                `Content-Type: ${attachment.contentType || "application/octet-stream"}; name="${name}"`,
                "Content-Transfer-Encoding: base64",
                `Content-Disposition: attachment; filename="${name}"`,
                "",
                base64(Buffer.from(attachment.content))
            );
        });
        parts.push(`--${boundary}--`, "");
        return [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", ...parts].join("\r\n");
    }

    encodeFrom(from) {
        const match = /^(.*)<([^>]+)>\s*$/.exec(from);
        // Ohne Namen: "Bewerbungsmanager <adresse>" - eine nackte Adresse wirkt unpersönlich
        if (!match) return `Bewerbungsmanager <${String(from).trim()}>`;
        if (!match[1].trim()) return `Bewerbungsmanager <${match[2].trim()}>`;
        return `${Mailer.encodeHeader(match[1].trim())} <${match[2].trim()}>`;
    }

    async deliver(from, to, message) {
        const ca = await this.trustedCAs();
        let socket = await this.connect(ca);
        const reader = new SmtpReader(socket, this.timeoutMs);

        try {
            await reader.expect(220);
            const hello = os.hostname() || "localhost";
            let features = await reader.command(`EHLO ${hello}`, 250);

            if (this.tlsMode === "starttls") {
                if (!/STARTTLS/i.test(features)) throw new Error("Der Mailserver bietet kein STARTTLS an.");
                await reader.command("STARTTLS", 220);
                socket = await this.upgrade(socket, ca);
                reader.attach(socket);
                features = await reader.command(`EHLO ${hello}`, 250);
            }

            if (this.user) {
                const token = Buffer.from(`\0${this.user}\0${this.pass}`, "utf-8").toString("base64");
                await reader.command(`AUTH PLAIN ${token}`, 235);
            }

            await reader.command(`MAIL FROM:<${from}>`, 250);
            await reader.command(`RCPT TO:<${to}>`, [250, 251]);
            await reader.command("DATA", 354);
            // Antwort des Mailservers (z.B. "250 2.0.0 Ok: queued as 4ABC...") - steht im Mail-Protokoll
            const accepted = await reader.command(`${message.replace(/^\./gm, "..")}\r\n.`, 250);
            await reader.command("QUIT", 221).catch(() => {});
            return String(accepted ?? "").trim().split("\n").pop().slice(0, 300);
        } finally {
            socket.destroy();
        }
    }

    connect(ca) {
        return new Promise((resolve, reject) => {
            const options = { host: this.host, port: this.port, servername: this.host, rejectUnauthorized: this.rejectUnauthorized, ca };
            const socket = this.tlsMode === "implicit"
                ? tls.connect(options, () => resolve(socket))
                : net.connect(options, () => resolve(socket));
            socket.setTimeout(this.timeoutMs, () => socket.destroy(new Error("Zeitüberschreitung beim Mailserver.")));
            socket.once("error", reject);
        });
    }

    upgrade(socket, ca) {
        return new Promise((resolve, reject) => {
            const secure = tls.connect({ socket, servername: this.host, rejectUnauthorized: this.rejectUnauthorized, ca }, () => resolve(secure));
            secure.once("error", reject);
        });
    }
}

/**
 * Liest SMTP-Antworten (auch mehrzeilige "250-...") und prüft den Statuscode.
 */
class SmtpReader {
    constructor(socket, timeoutMs) {
        this.timeoutMs = timeoutMs;
        this.buffer = "";
        this.waiting = null;
        this.attach(socket);
    }

    attach(socket) {
        if (this.socket) this.socket.removeAllListeners("data");
        this.socket = socket;
        this.buffer = "";
        socket.on("data", chunk => {
            this.buffer += chunk.toString("utf-8");
            this.check();
        });
        socket.on("error", error => this.waiting?.reject(error));
        socket.on("close", () => this.waiting?.reject(new Error("Verbindung zum Mailserver getrennt.")));
    }

    check() {
        if (!this.waiting) return;
        const lines = this.buffer.split("\r\n");
        for (let index = 0; index < lines.length - 1; index++) {
            if (/^\d{3} /.test(lines[index])) {
                const reply = lines.slice(0, index + 1).join("\n");
                this.buffer = lines.slice(index + 1).join("\r\n");
                const waiting = this.waiting;
                this.waiting = null;
                clearTimeout(waiting.timer);
                waiting.resolve(reply);
                return;
            }
        }
    }

    read() {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("Zeitüberschreitung beim Mailserver.")), this.timeoutMs);
            this.waiting = { resolve, reject: error => { clearTimeout(timer); reject(error); }, timer };
            this.check();
        });
    }

    async expect(codes) {
        const reply = await this.read();
        const list = Array.isArray(codes) ? codes : [codes];
        const code = Number(reply.slice(-reply.split("\n").pop().length).slice(0, 3));
        if (!list.includes(code)) throw new Error(`Mailserver: ${reply.split("\n").pop()}`);
        return reply;
    }

    command(line, codes) {
        this.socket.write(`${line}\r\n`);
        return this.expect(codes);
    }
}


/**
 * Mail-Protokoll für den Adminbereich: die letzten 300 Versuche (Zeit, Empfänger, Betreff, Anhänge, Größe,
 * Ergebnis und Antwort des Mailservers). Kein Inhalt der Mails. Datei data/mail-log.json (nur für den Admin).
 */
export class MailLog {
    static MAX = 300;
    static file = path.resolve("data", "mail-log.json");
    static #queue = Promise.resolve();

    static async read() {
        try {
            const list = JSON.parse(await fs.readFile(MailLog.file, "utf-8"));
            return Array.isArray(list) ? list : [];
        } catch {
            return [];
        }
    }

    /** Eintrag vorn anfügen (nacheinander, damit sich gleichzeitige Mails nicht überschreiben). */
    static add(entry) {
        MailLog.#queue = MailLog.#queue.then(async () => {
            try {
                const list = await MailLog.read();
                list.unshift(entry);
                await fs.mkdir(path.dirname(MailLog.file), { recursive: true });
                const temp = `${MailLog.file}.${process.pid}.tmp`;
                await fs.writeFile(temp, JSON.stringify(list.slice(0, MailLog.MAX), null, 1), "utf-8");
                await fs.rename(temp, MailLog.file);
            } catch (error) {
                console.error("[Mail] Protokoll:", error.message);
            }
        });
        return MailLog.#queue;
    }
}
