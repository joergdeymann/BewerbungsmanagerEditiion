// payment/server/InvoiceService.js
import fs from "node:fs/promises";
import path from "node:path";
import { InvoicePdf } from "./InvoicePdf.js";
import { EInvoiceXml } from "./EInvoiceXml.js";
import { FileLock } from "./FileLock.js";

/**
 * Rechnungen zu bezahlten Zahlungen: fortlaufende Nummer (RE-<Jahr>-00001, ohne Lücken), PDF mit
 * Umsatzsteuer (Bruttopreis, Netto und Steuer werden herausgerechnet) oder mit Hinweis auf § 19 UStG
 * (Kleinunternehmer, Steuersatz 0), dazu dieselbe Rechnung als E-Rechnung (XML nach EN 16931 / XRechnung,
 * siehe EInvoiceXml). Ablage: <invoiceDir>/<Jahr>/<Nummer>.pdf und .xml - nur für den Admin erreichbar.
 *
 * Bis 250 € brutto ist das eine Kleinbetragsrechnung (§ 33 UStDV): Die Anschrift des Kunden ist nicht nötig;
 * hat der Kunde eine Rechnungsadresse angegeben, steht sie trotzdem darauf. Über 250 € verlangt der
 * Bezahlbaustein die Anschrift. Keine Rechtsberatung - Angaben prüfen lassen.
 */
export class InvoiceService {
    // Eine Warteschlange je Ordner: Rechnungsnummern bleiben lückenlos, auch bei mehreren Instanzen
    static queues = new Map();

    /**
     * @param {{invoiceDir: string, seller: Function, vatRate?: Function, bank?: Function, now?: Function}} options
     *   seller(): { name, street, city, email, phone, taxId, vatId } - Angaben des Verkäufers (aktuell aus den Einstellungen)
     *   vatRate(): Steuersatz in Prozent (z.B. 19; 0 = Kleinunternehmer)
     *   bank(): { holder, iban } - Konto für Überweisungen (steht in der E-Rechnung)
     */
    constructor(options) {
        this.dir = path.resolve(options.invoiceDir);
        this.seller = options.seller;
        this.bank = options.bank ?? (() => ({}));
        this.vatRate = options.vatRate ?? (() => 19);
        this.now = options.now ?? Date.now;
    }

    /**
     * Nächste Rechnungsnummer (je Jahr fortlaufend, in <invoiceDir>/counter.json).
     */
    async nextNumber(year, prefix = "RE") {
        const file = path.join(this.dir, "counter.json");
        let counters = {};
        try {
            counters = JSON.parse(await fs.readFile(file, "utf-8"));
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
        const key = prefix === "RE" ? String(year) : `${prefix}-${year}`;
        counters[key] = (counters[key] ?? 0) + 1;
        await fs.mkdir(this.dir, { recursive: true });
        const temp = `${file}.${process.pid}.tmp`;
        await fs.writeFile(temp, JSON.stringify(counters), { mode: 0o600 });
        await fs.rename(temp, file);
        return `${prefix}-${year}-${String(counters[key]).padStart(5, "0")}`;
    }

    /** Zahlung im Testbetrieb (PayPal-Sandbox, Stripe-Test)? */
    static isTest(payment) {
        return payment?.providerMode === "sandbox" || payment?.providerMode === "test";
    }

    static money(cents) {
        return `${(cents / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €`;
    }

    static date(value) {
        const date = new Date(value);
        return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
    }

    /**
     * Brutto -> Netto und Steuer (gerundet auf Cent; Netto + Steuer = Brutto).
     */
    static split(grossCents, rate) {
        if (!rate) return { net: grossCents, tax: 0, gross: grossCents };
        const net = Math.round(grossCents * 100 / (100 + rate));
        return { net, tax: grossCents - net, gross: grossCents };
    }

    /**
     * Rechnung erstellen und ablegen (genau eine je Zahlung - Aufrufer stellt das sicher).
     * @param {object} payment Bezahlte Zahlung (reference, months, amountCents, currency, method, paidAt, customerName, customerEmail).
     * @param {{productName: string, periodStart?: string, periodEnd?: string}} details
     * @returns {Promise<{number: string, file: string, relativePath: string, pdf: Buffer}>}
     */
    create(payment, details) {
        // Sperre über Prozessgrenzen: Nummern bleiben lückenlos und eindeutig
        return FileLock.with(path.join(this.dir, "counter.json"), () => this.build(payment, details));
    }

    async build(payment, details) {
        const issued = new Date(this.now());
        const year = issued.getFullYear();
        // Testzahlungen (Sandbox/Stripe-Test): eigene Nummern TEST-<Jahr>-00001, die echten bleiben lückenlos
        const test = InvoiceService.isTest(payment);
        const number = await this.nextNumber(year, test ? "TEST" : "RE");
        const { buffer, net, tax, rate } = this.render(payment, details, number, issued);
        const einvoice = this.einvoice(payment, details, number, issued);
        const relativePath = `${year}/${number}.pdf`;
        const xmlPath = `${year}/${number}.xml`;
        const file = path.join(this.dir, relativePath);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, buffer, { mode: 0o600 });
        await fs.writeFile(path.join(this.dir, xmlPath), einvoice.xml, { mode: 0o600 });
        return { number, file, relativePath, xmlPath, pdf: buffer, xml: Buffer.from(einvoice.xml, "utf-8"), xrechnung: einvoice.xrechnung, missing: einvoice.missing, net, tax, rate };
    }

    /**
     * Rechnungskorrektur zu einer Erstattung (Kündigung oder Widerruf): eigene fortlaufende Nummer RK-<Jahr>-00001,
     * Bezug auf die ursprüngliche Rechnung, PDF und E-Rechnung (UBL CreditNote). Ablage wie Rechnungen.
     * @param {object} payment Zahlung mit invoice { number } (Originalrechnung).
     * @param {{amountCents: number, months: number, type: string, at: string, iban?: string, holder?: string}} refund
     * @param {{productName: string, originalDate?: string}} details
     */
    createCorrection(payment, refund, details) {
        return FileLock.with(path.join(this.dir, "counter.json"), async () => {
            const issued = new Date(this.now());
            const year = issued.getFullYear();
            const number = await this.nextNumber(year, InvoiceService.isTest(payment) ? "TESTK" : "RK");
            const doc = {
                originalNumber: payment.invoice?.number ?? "-",
                originalDate: details.originalDate ?? payment.paidAt,
                amountCents: refund.amountCents,
                months: refund.months,
                reason: refund.type === "withdrawal"
                    ? "Widerruf - Erstattung des vollen Betrags"
                    : `Kündigung - Erstattung für ${refund.months === 1 ? "1 nicht genutzten Monat" : `${refund.months} nicht genutzte Monate`} (je halber Monatspreis)`,
                refundedAt: refund.at
            };
            const { buffer, net, tax, rate } = this.render(payment, details, number, issued, doc);
            const sums = InvoiceService.split(refund.amountCents, rate);
            const xml = EInvoiceXml.build({
                number,
                issued,
                currency: payment.currency,
                seller: this.seller() ?? {},
                buyer: { ...(payment.billing ?? {}), name: payment.billing?.name || payment.customerName, email: payment.customerEmail },
                buyerReference: payment.reference,
                line: { name: `${details.productName} - Erstattung`, description: doc.reason },
                sums,
                rate,
                paymentMeans: payment.method,
                iban: refund.iban,
                bankHolder: refund.holder,
                paymentId: payment.reference,
                paidAt: refund.at,
                credit: { originalNumber: doc.originalNumber, originalDate: doc.originalDate, reason: doc.reason }
            });
            const relativePath = `${year}/${number}.pdf`;
            const xmlPath = `${year}/${number}.xml`;
            await fs.mkdir(path.join(this.dir, String(year)), { recursive: true });
            await fs.writeFile(path.join(this.dir, relativePath), buffer, { mode: 0o600 });
            await fs.writeFile(path.join(this.dir, xmlPath), xml.xml, { mode: 0o600 });
            return { number, relativePath, xmlPath, pdf: buffer, xml: Buffer.from(xml.xml, "utf-8"), net, tax, rate };
        });
    }

    /**
     * E-Rechnung (XML) zur Zahlung - gleiche Zahlen wie das PDF.
     * @returns {{xml: string, xrechnung: boolean, missing: string[]}}
     */
    einvoice(payment, details, number, issued) {
        const rate = Number(this.vatRate()) || 0;
        const sums = InvoiceService.split(payment.amountCents, rate);
        const billing = payment.billing ?? {};
        const bank = this.bank() ?? {};
        const months = payment.months;
        return EInvoiceXml.build({
            number,
            issued,
            currency: payment.currency,
            seller: this.seller() ?? {},
            buyer: { ...billing, name: billing.name || payment.customerName, email: payment.customerEmail },
            buyerReference: payment.reference,
            line: payment.product === "credit" ? {
                name: `${details.productName} - ${payment.label ?? "Guthaben"}`,
                description: "Guthaben, wird je Nutzung verbraucht"
            } : {
                name: `${details.productName} - Nutzung mit Konto`,
                description: `Laufzeit ${months === 1 ? "1 Monat" : `${months} Monate`} (${InvoiceService.money(Math.round(payment.amountCents / months))} je Monat${rate ? " inkl. USt" : ""})`
            },
            sums,
            rate,
            periodStart: details.periodStart,
            periodEnd: details.periodEnd,
            paymentMeans: payment.method,
            iban: bank.iban,
            bankHolder: bank.holder,
            paymentId: payment.reference,
            paidAt: payment.paidAt
        });
    }

    /**
     * Prüft die Angaben für E-Rechnungen (Adminbereich): was fehlt für eine gültige E-Rechnung bzw. für XRechnung.
     */
    checkEInvoice() {
        const seller = this.seller() ?? {};
        const result = EInvoiceXml.check({ seller, buyer: { zip: "1", city: "x", email: "x@example.de" }, paymentMeans: "paypal" });
        return { errors: result.errors, xrechnung: result.xrechnung };
    }

    /**
     * Musterrechnung (nicht gespeichert, keine Nummer verbraucht) - zum Prüfen der Angaben im Adminbereich.
     * @returns {Buffer} PDF.
     */
    preview(productName, format = "pdf") {
        const now = new Date(this.now());
        const until = new Date(now);
        until.setMonth(until.getMonth() + 3);
        const payment = {
            reference: "BM-MUSTER", months: 3, amountCents: 600, currency: "EUR", method: "paypal", paidAt: now.toISOString(),
            customerName: "kunde@example.de", customerEmail: "kunde@example.de",
            billing: { name: "Erika Mustermann", street: "Musterweg 1", zip: "12345", city: "Musterstadt", country: "DE" }
        };
        const details = { productName, periodStart: now.toISOString(), periodEnd: until.toISOString() };
        if (format === "xml") return Buffer.from(this.einvoice(payment, details, "RE-MUSTER", now).xml, "utf-8");
        return this.render(payment, details, "RE-MUSTER", now).buffer;
    }

    /**
     * @param {object} [doc] Rechnungskorrektur: { originalNumber, originalDate, amountCents, months, reason, refundedAt }.
     */
    render(payment, details, number, issued, doc = null) {
        const seller = this.seller() ?? {};
        const rate = Number(this.vatRate()) || 0;
        const amountCents = doc ? doc.amountCents : payment.amountCents;
        const sums = InvoiceService.split(amountCents, rate);
        const credit = payment.product === "credit" && !doc;
        const months = doc ? doc.months : payment.months;
        const unit = doc || credit ? amountCents : Math.round(payment.amountCents / months);
        const sign = doc ? "-" : "";
        const money = cents => `${sign}${InvoiceService.money(cents)}`;
        const method = { paypal: "PayPal", card: "Kreditkarte", bank: "Überweisung" }[payment.method] ?? payment.method;

        const pdf = new InvoicePdf();
        const left = 56;
        const right = 539;

        // Absender und Kopf
        pdf.text(left, 60, seller.name || "[Name des Verkäufers fehlt]", { size: 14, bold: true });
        pdf.text(left, 78, [seller.street, seller.city].filter(Boolean).join(", ") || "[Anschrift fehlt]", { size: 9, gray: true });
        pdf.text(left, 91, [seller.email, seller.vatId ? `USt-IdNr. ${seller.vatId}` : seller.taxId ? `Steuernummer ${seller.taxId}` : ""].filter(Boolean).join(" · "), { size: 9, gray: true });

        pdf.text(left, 150, `${InvoiceService.isTest(payment) ? "TEST - " : ""}${doc ? "Rechnungskorrektur" : "Rechnung"}`, { size: 20, bold: true });
        if (InvoiceService.isTest(payment)) pdf.text(right, 150, "Testzahlung - keine gültige Rechnung", { size: 9, bold: true, align: "right" });
        pdf.text(left, 178, "Rechnung an:", { size: 9, gray: true });
        const billing = payment.billing ?? null;
        const recipient = billing
            ? [billing.company, billing.name, billing.street, [billing.zip, billing.city].filter(Boolean).join(" "),
               billing.country && billing.country !== "DE" ? billing.country : "", billing.vatId ? `USt-IdNr. ${billing.vatId}` : "",
               payment.customerEmail]
            : [payment.customerName || payment.customerEmail || "", payment.customerEmail !== payment.customerName ? payment.customerEmail : ""];
        // Anschrift links (bis vor die rechte Spalte), lange Zeilen umbrechen; höchstens 7 Zeilen bis zur Tabelle
        const recipientWidth = 260;
        const recipientLines = recipient.filter(Boolean).flatMap((line, index) => InvoicePdf.wrap(line, index === 0 ? 11 : 10, recipientWidth)
            .map(text => ({ text, size: index === 0 ? 11 : 10 }))).slice(0, 7);
        recipientLines.forEach((line, index) => pdf.text(left, 192 + index * 13, line.text, { size: line.size }));

        const info = doc ? [
            ["Nummer", number],
            ["Datum", InvoiceService.date(issued)],
            ["Zur Rechnung", `${doc.originalNumber} vom ${InvoiceService.date(doc.originalDate ?? issued)}`],
            ["Zahlungskennung", payment.reference],
            ["E-Rechnung", "zusätzlich als XML (EN 16931)"]
        ] : [
            ["Rechnungsnummer", number],
            ["Rechnungsdatum", InvoiceService.date(issued)],
            credit
                ? ["Leistungsdatum", InvoiceService.date(payment.paidAt ?? issued)]
                : ["Leistungszeitraum", details.periodStart && details.periodEnd ? `${InvoiceService.date(details.periodStart)} - ${InvoiceService.date(details.periodEnd)}` : `${months} Monat(e)`],
            ["Zahlungskennung", payment.reference],
            ["E-Rechnung", "zusätzlich als XML (EN 16931)"]
        ];
        // Angaben rechts: Bezeichnung links, Wert rechtsbündig; passt beides nicht in eine Zeile, steht der Wert darunter
        const infoLeft = 340;
        let infoY = 178;
        info.forEach(([label, value]) => {
            pdf.text(infoLeft, infoY, label, { size: 9, gray: true });
            const fits = infoLeft + InvoicePdf.textWidth(label, 9) + 12 + InvoicePdf.textWidth(value, 9) <= right;
            if (!fits) infoY += 12;
            pdf.text(right, infoY, value, { size: 9, align: "right" });
            infoY += 15;
        });

        // Positionen (unter Anschrift und Angaben, mindestens bei 290)
        const top = Math.max(290, 192 + recipientLines.length * 13 + 24, infoY + 24);
        pdf.rect(left, top - 14, right - left, 20);
        pdf.text(left + 6, top, "Pos.", { size: 9, bold: true });
        pdf.text(left + 40, top, "Leistung", { size: 9, bold: true });
        pdf.text(380, top, "Menge", { size: 9, bold: true, align: "right" });
        pdf.text(460, top, "Einzelpreis", { size: 9, bold: true, align: "right" });
        pdf.text(right - 6, top, "Gesamt", { size: 9, bold: true, align: "right" });

        // Leistung: Text bis vor die Spalte "Menge" umbrechen (330 pt), Zeilenhöhe wächst mit
        const descriptionWidth = 330 - (left + 40);
        const titleLines = InvoicePdf.wrap(doc ? `${details.productName} - Erstattung` : credit ? `${details.productName} - ${payment.label ?? "Guthaben"}` : `${details.productName} - Nutzung mit Konto`, 10, descriptionWidth);
        const reasonLines = InvoicePdf.wrap(doc ? doc.reason : credit ? "Guthaben, wird je Nutzung verbraucht" : `Laufzeit ${months === 1 ? "1 Monat" : `${months} Monate`}`, 9, descriptionWidth);
        pdf.text(left + 6, top + 24, "1", { size: 10 });
        titleLines.forEach((line, index) => pdf.text(left + 40, top + 24 + index * 13, line, { size: 10 }));
        reasonLines.forEach((line, index) => pdf.text(left + 40, top + 24 + titleLines.length * 13 + 1 + index * 12, line, { size: 9, gray: true }));
        pdf.text(380, top + 24, doc || credit ? "1" : `${months} Monat${months === 1 ? "" : "e"}`, { size: 10, align: "right" });
        pdf.text(460, top + 24, money(unit), { size: 10, align: "right" });
        pdf.text(right - 6, top + 24, money(amountCents), { size: 10, align: "right" });
        const rowEnd = top + 24 + titleLines.length * 13 + reasonLines.length * 12 + 2;
        pdf.line(left, rowEnd + 2, right, rowEnd + 2);

        // Summen
        let y = rowEnd + 22;
        if (rate) {
            pdf.text(460, y, "Nettobetrag", { size: 10, align: "right" });
            pdf.text(right - 6, y, money(sums.net), { size: 10, align: "right" });
            y += 16;
            pdf.text(460, y, `Umsatzsteuer ${rate} %`, { size: 10, align: "right" });
            pdf.text(right - 6, y, money(sums.tax), { size: 10, align: "right" });
            y += 8;
            pdf.line(330, y, right, y);
            y += 16;
        }
        pdf.text(460, y, doc ? "Erstattungsbetrag" : "Rechnungsbetrag", { size: 11, bold: true, align: "right" });
        pdf.text(right - 6, y, money(sums.gross), { size: 11, bold: true, align: "right" });

        y += 40;
        const notes = doc ? [
            `Erstattet am ${InvoiceService.date(doc.refundedAt ?? issued)} über ${method}${payment.method === "bank" ? " (Überweisung auf das angegebene Konto)" : ""}.`,
            rate ? `Die Umsatzsteuer verringert sich um ${InvoiceService.money(sums.tax)} (${rate} %).`
                : "Kein Ausweis der Umsatzsteuer gemäß § 19 UStG (Kleinunternehmerregelung).",
            `Diese Rechnungskorrektur ändert die Rechnung ${doc.originalNumber}.`
        ] : [
            `Bezahlt am ${InvoiceService.date(payment.paidAt ?? issued)} per ${method}. Vielen Dank!`,
            rate ? `Im Rechnungsbetrag sind ${InvoiceService.money(sums.tax)} Umsatzsteuer (${rate} %) enthalten.`
                : "Kein Ausweis der Umsatzsteuer gemäß § 19 UStG (Kleinunternehmerregelung).",
            "Leistungsort und Leistungsdatum: Nutzung im angegebenen Leistungszeitraum."
        ];
        notes.flatMap(note => InvoicePdf.wrap(note, 9, right - left)).forEach((note, index) => pdf.text(left, y + index * 15, note, { size: 9 }));

        pdf.line(left, 790, right, 790);
        pdf.text(left, 805, [seller.name, seller.street, seller.city, seller.email].filter(Boolean).join(" · "), { size: 8, gray: true });

        const buffer = pdf.toBuffer({ title: `${doc ? "Rechnungskorrektur" : "Rechnung"} ${number}`, author: seller.name ?? "" });
        return { buffer, net: sums.net, tax: sums.tax, rate };
    }

    /**
     * @param {string} relativePath z.B. 2026/RE-2026-00001.pdf
     * @returns {Promise<Buffer|null>}
     */
    async read(relativePath) {
        if (!/^\d{4}\/(RE|RK|TEST|TESTK)-\d{4}-\d{5}\.(pdf|xml)$/.test(String(relativePath))) return null;
        return fs.readFile(path.join(this.dir, relativePath)).catch(() => null);
    }
}
