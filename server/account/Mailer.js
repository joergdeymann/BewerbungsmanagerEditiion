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
        if (!this.isConfigured) return this.writeOutbox(mail, message);
        await this.deliver(Mailer.address(this.from), Mailer.address(mail.to), message);
        return { sent: true };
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

    build({ to, subject, text, attachments = [] }) {
        const domain = Mailer.address(this.from || "app@localhost").split("@")[1];
        const base64 = buffer => buffer.toString("base64").replace(/.{1,76}/g, "$&\r\n");
        const headers = [
            `From: ${this.encodeFrom(this.from || "app@localhost")}`,
            `To: ${Mailer.address(to)}`,
            `Subject: ${Mailer.encodeHeader(subject)}`,
            `Date: ${new Date().toUTCString()}`,
            `Message-ID: <${crypto.randomUUID()}@${domain}>`,
            "MIME-Version: 1.0"
        ];
        const textPart = ["Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", base64(Buffer.from(text, "utf-8"))];
        if (!attachments.length) return [...headers, ...textPart].join("\r\n");

        const boundary = `----=_Teil_${crypto.randomBytes(12).toString("hex")}`;
        const parts = [`--${boundary}`, ...textPart];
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
        if (!match || !match[1].trim()) return from;
        return `${Mailer.encodeHeader(match[1].trim())} <${match[2].trim()}>`;
    }

    async deliver(from, to, message) {
        let socket = await this.connect();
        const reader = new SmtpReader(socket, this.timeoutMs);

        try {
            await reader.expect(220);
            const hello = os.hostname() || "localhost";
            let features = await reader.command(`EHLO ${hello}`, 250);

            if (this.tlsMode === "starttls") {
                if (!/STARTTLS/i.test(features)) throw new Error("Der Mailserver bietet kein STARTTLS an.");
                await reader.command("STARTTLS", 220);
                socket = await this.upgrade(socket);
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
            await reader.command(`${message.replace(/^\./gm, "..")}\r\n.`, 250);
            await reader.command("QUIT", 221).catch(() => {});
        } finally {
            socket.destroy();
        }
    }

    connect() {
        return new Promise((resolve, reject) => {
            const options = { host: this.host, port: this.port, servername: this.host, rejectUnauthorized: this.rejectUnauthorized };
            const socket = this.tlsMode === "implicit"
                ? tls.connect(options, () => resolve(socket))
                : net.connect(options, () => resolve(socket));
            socket.setTimeout(this.timeoutMs, () => socket.destroy(new Error("Zeitüberschreitung beim Mailserver.")));
            socket.once("error", reject);
        });
    }

    upgrade(socket) {
        return new Promise((resolve, reject) => {
            const secure = tls.connect({ socket, servername: this.host, rejectUnauthorized: this.rejectUnauthorized }, () => resolve(secure));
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
