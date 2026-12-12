// payment/server/EInvoiceXml.js
/**
 * E-Rechnung als XML nach EN 16931 in der Syntax UBL 2.1 (Invoice). Sind alle Angaben da, die der deutsche
 * Standard XRechnung 3.0 zusätzlich verlangt (vor allem PLZ und Ort des Kunden, Telefon des Verkäufers), wird die
 * Rechnung als XRechnung gekennzeichnet; sonst als reine EN-16931-Rechnung (auch das ist eine E-Rechnung im Sinne
 * von § 14 UStG). check() nennt, was für XRechnung fehlt.
 *
 * Die Rechnung ist bereits bezahlt (Vorkasse): Gezahlter Betrag = Rechnungsbetrag, offener Betrag 0.
 *
 * Rechnungskorrektur (Erstattung): invoice.credit = { originalNumber, originalDate } erzeugt ein UBL-"CreditNote"
 * (Art 381) mit Bezug auf die ursprüngliche Rechnung; Beträge positiv, bereits erstattet (offen 0).
 */
export class EInvoiceXml {
    static XRECHNUNG = "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0";
    static EN16931 = "urn:cen.eu:en16931:2017";
    static PROFILE = "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0";
    static EXEMPTION_REASON = "Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG";

    static escape(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
            // in XML 1.0 unzulässige Steuerzeichen entfernen
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
    }

    static amount(cents) {
        const sign = cents < 0 ? "-" : "";
        const value = Math.abs(Math.round(cents));
        return `${sign}${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
    }

    /** Datum als JJJJ-MM-TT (Ortszeit Deutschland). */
    static day(value) {
        const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
        const get = type => parts.find(part => part.type === type)?.value;
        return `${get("year")}-${get("month")}-${get("day")}`;
    }

    /**
     * "12345 Musterstadt" -> { zip: "12345", city: "Musterstadt" }; ohne erkennbare PLZ nur city.
     */
    static splitCity(value) {
        const text = String(value ?? "").trim();
        const match = /^(?:[A-Z]{1,3}[- ])?(\d{4,5})\s+(.+)$/.exec(text);
        return match ? { zip: match[1], city: match[2].trim() } : { zip: "", city: text };
    }

    static normalizeIban(value) {
        return String(value ?? "").replace(/\s+/g, "").toUpperCase();
    }

    /**
     * Fehlende Angaben für XRechnung bzw. für eine gültige E-Rechnung überhaupt.
     * @returns {{errors: string[], xrechnung: string[]}} errors: ohne diese keine gültige E-Rechnung;
     *   xrechnung: fehlt nur für die Kennzeichnung als XRechnung.
     */
    static check(invoice) {
        const errors = [];
        const xrechnung = [];
        const seller = invoice.seller ?? {};
        const buyer = invoice.buyer ?? {};
        const sellerPlace = EInvoiceXml.splitCity(seller.city);
        if (!seller.name) errors.push("Name des Verkäufers (LEGAL_NAME)");
        if (!seller.vatId && !seller.taxId) errors.push("Steuernummer oder USt-IdNr. (LEGAL_TAX_ID / LEGAL_VAT_ID)");
        if (!seller.street) xrechnung.push("Straße des Verkäufers (LEGAL_STREET)");
        if (!sellerPlace.zip || !sellerPlace.city) xrechnung.push("PLZ und Ort des Verkäufers (LEGAL_CITY, z.B. \"12345 Musterstadt\")");
        if (!seller.email) xrechnung.push("E-Mail des Verkäufers (LEGAL_EMAIL)");
        if (!/([0-9].*){3,}/.test(String(seller.phone ?? ""))) xrechnung.push("Telefon des Verkäufers (LEGAL_PHONE)");
        if (!buyer.zip || !buyer.city) xrechnung.push("PLZ und Ort des Kunden (Rechnungsadresse)");
        if (!buyer.email) xrechnung.push("E-Mail des Kunden");
        if (invoice.paymentMeans === "bank" && !invoice.iban) errors.push("IBAN (BANK_IBAN)");
        return { errors, xrechnung };
    }

    /**
     * @param {object} invoice
     * @param {string} invoice.number Rechnungsnummer.
     * @param {Date|string} invoice.issued Rechnungsdatum.
     * @param {string} invoice.currency z.B. EUR.
     * @param {{name, street, city, email, phone, taxId, vatId, country?}} invoice.seller
     * @param {{name, company?, street?, zip?, city?, country?, email?, vatId?}} invoice.buyer
     * @param {string} invoice.buyerReference z.B. Zahlungskennung.
     * @param {{name: string, description?: string, net: number}} invoice.line Netto in Cent.
     * @param {{net: number, tax: number, gross: number}} invoice.sums Cent.
     * @param {number} invoice.rate Steuersatz in Prozent (0 = Kleinunternehmer).
     * @param {string} [invoice.periodStart] / invoice.periodEnd Leistungszeitraum.
     * @param {"paypal"|"card"|"bank"} invoice.paymentMeans
     * @param {string} [invoice.iban] Konto des Verkäufers (bei Überweisung).
     * @param {string} invoice.paymentId Zahlungskennung.
     * @param {string} [invoice.paidAt]
     * @returns {{xml: string, xrechnung: boolean, missing: string[]}}
     */
    static build(invoice) {
        const esc = EInvoiceXml.escape;
        const money = EInvoiceXml.amount;
        const currency = invoice.currency || "EUR";
        const cur = `currencyID="${esc(currency)}"`;
        const seller = invoice.seller ?? {};
        const buyer = invoice.buyer ?? {};
        const sellerPlace = EInvoiceXml.splitCity(seller.city);
        const { errors, xrechnung } = EInvoiceXml.check(invoice);
        const isXRechnung = xrechnung.length === 0 && errors.length === 0;
        const rate = Number(invoice.rate) || 0;
        const category = rate > 0 ? "S" : "E";
        const taxCategory = (tag) => `
        <cac:${tag}>
            <cbc:ID>${category}</cbc:ID>
            <cbc:Percent>${rate}</cbc:Percent>${category === "E" && tag === "TaxCategory" ? `
            <cbc:TaxExemptionReason>${esc(EInvoiceXml.EXEMPTION_REASON)}</cbc:TaxExemptionReason>` : ""}
            <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
        </cac:${tag}>`;
        const sums = invoice.sums;
        const credit = invoice.credit ?? null;
        const root = credit ? "CreditNote" : "Invoice";
        const lineTag = credit ? "CreditNoteLine" : "InvoiceLine";
        const quantityTag = credit ? "CreditedQuantity" : "InvoicedQuantity";
        const country = (value) => String(value || "DE").trim().toUpperCase().slice(0, 2);
        const buyerName = buyer.company || buyer.name || buyer.email || "Kunde";
        const paidDay = EInvoiceXml.day(invoice.paidAt ?? invoice.issued);
        const means = invoice.paymentMeans === "bank"
            ? `
    <cac:PaymentMeans>
        <cbc:PaymentMeansCode name="SEPA-Überweisung">58</cbc:PaymentMeansCode>
        <cbc:PaymentID>${esc(invoice.paymentId)}</cbc:PaymentID>
        <cac:PayeeFinancialAccount>
            <cbc:ID>${esc(EInvoiceXml.normalizeIban(invoice.iban))}</cbc:ID>
            <cbc:Name>${esc(invoice.bankHolder || seller.name)}</cbc:Name>
        </cac:PayeeFinancialAccount>
    </cac:PaymentMeans>`
            : `
    <cac:PaymentMeans>
        <cbc:PaymentMeansCode name="${invoice.paymentMeans === "card" ? "Kreditkarte über Zahlungsdienst" : "PayPal"}">68</cbc:PaymentMeansCode>
        <cbc:PaymentID>${esc(invoice.paymentId)}</cbc:PaymentID>
    </cac:PaymentMeans>`;

        const sellerTax = [
            seller.vatId ? `
            <cac:PartyTaxScheme>
                <cbc:CompanyID>${esc(seller.vatId)}</cbc:CompanyID>
                <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
            </cac:PartyTaxScheme>` : "",
            seller.taxId ? `
            <cac:PartyTaxScheme>
                <cbc:CompanyID>${esc(seller.taxId)}</cbc:CompanyID>
                <cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>
            </cac:PartyTaxScheme>` : ""
        ].join("");

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
    <cbc:CustomizationID>${isXRechnung ? EInvoiceXml.XRECHNUNG : EInvoiceXml.EN16931}</cbc:CustomizationID>
    <cbc:ProfileID>${EInvoiceXml.PROFILE}</cbc:ProfileID>
    <cbc:ID>${esc(invoice.number)}</cbc:ID>
    <cbc:IssueDate>${EInvoiceXml.day(invoice.issued)}</cbc:IssueDate>
    ${credit ? "<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>" : "<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>"}
    <cbc:Note>${credit
        ? `Rechnungskorrektur zu Rechnung ${esc(credit.originalNumber)}: ${esc(credit.reason ?? "Erstattung")}. Erstattet am ${esc(paidDay.split("-").reverse().join("."))} (Zahlungskennung ${esc(invoice.paymentId)}).`
        : `Bereits bezahlt am ${esc(paidDay.split("-").reverse().join("."))} (Zahlungskennung ${esc(invoice.paymentId)}).`}</cbc:Note>${rate > 0 ? "" : `
    <cbc:Note>${esc(EInvoiceXml.EXEMPTION_REASON)}.</cbc:Note>`}
    <cbc:DocumentCurrencyCode>${esc(currency)}</cbc:DocumentCurrencyCode>
    <cbc:BuyerReference>${esc(invoice.buyerReference || invoice.paymentId)}</cbc:BuyerReference>${invoice.periodStart && invoice.periodEnd ? `
    <cac:InvoicePeriod>
        <cbc:StartDate>${EInvoiceXml.day(invoice.periodStart)}</cbc:StartDate>
        <cbc:EndDate>${EInvoiceXml.day(invoice.periodEnd)}</cbc:EndDate>
    </cac:InvoicePeriod>` : ""}${credit ? `
    <cac:BillingReference>
        <cac:InvoiceDocumentReference>
            <cbc:ID>${esc(credit.originalNumber)}</cbc:ID>${credit.originalDate ? `
            <cbc:IssueDate>${EInvoiceXml.day(credit.originalDate)}</cbc:IssueDate>` : ""}
        </cac:InvoiceDocumentReference>
    </cac:BillingReference>` : ""}
    <cac:AccountingSupplierParty>
        <cac:Party>${seller.email ? `
            <cbc:EndpointID schemeID="EM">${esc(seller.email)}</cbc:EndpointID>` : ""}
            <cac:PartyName><cbc:Name>${esc(seller.name)}</cbc:Name></cac:PartyName>
            <cac:PostalAddress>${seller.street ? `
                <cbc:StreetName>${esc(seller.street)}</cbc:StreetName>` : ""}${sellerPlace.city ? `
                <cbc:CityName>${esc(sellerPlace.city)}</cbc:CityName>` : ""}${sellerPlace.zip ? `
                <cbc:PostalZone>${esc(sellerPlace.zip)}</cbc:PostalZone>` : ""}
                <cac:Country><cbc:IdentificationCode>${esc(country(seller.country))}</cbc:IdentificationCode></cac:Country>
            </cac:PostalAddress>${sellerTax}
            <cac:PartyLegalEntity><cbc:RegistrationName>${esc(seller.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
            <cac:Contact>
                <cbc:Name>${esc(seller.name)}</cbc:Name>${seller.phone ? `
                <cbc:Telephone>${esc(seller.phone)}</cbc:Telephone>` : ""}${seller.email ? `
                <cbc:ElectronicMail>${esc(seller.email)}</cbc:ElectronicMail>` : ""}
            </cac:Contact>
        </cac:Party>
    </cac:AccountingSupplierParty>
    <cac:AccountingCustomerParty>
        <cac:Party>${buyer.email ? `
            <cbc:EndpointID schemeID="EM">${esc(buyer.email)}</cbc:EndpointID>` : ""}
            <cac:PartyName><cbc:Name>${esc(buyerName)}</cbc:Name></cac:PartyName>
            <cac:PostalAddress>${buyer.street ? `
                <cbc:StreetName>${esc(buyer.street)}</cbc:StreetName>` : ""}${buyer.city ? `
                <cbc:CityName>${esc(buyer.city)}</cbc:CityName>` : ""}${buyer.zip ? `
                <cbc:PostalZone>${esc(buyer.zip)}</cbc:PostalZone>` : ""}
                <cac:Country><cbc:IdentificationCode>${esc(country(buyer.country))}</cbc:IdentificationCode></cac:Country>
            </cac:PostalAddress>${buyer.vatId ? `
            <cac:PartyTaxScheme>
                <cbc:CompanyID>${esc(buyer.vatId)}</cbc:CompanyID>
                <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
            </cac:PartyTaxScheme>` : ""}
            <cac:PartyLegalEntity><cbc:RegistrationName>${esc(buyerName)}</cbc:RegistrationName></cac:PartyLegalEntity>${buyer.company && buyer.name ? `
            <cac:Contact><cbc:Name>${esc(buyer.name)}</cbc:Name></cac:Contact>` : ""}
        </cac:Party>
    </cac:AccountingCustomerParty>${means}
    <cac:PaymentTerms>
        <cbc:Note>${credit ? `Der Betrag wurde am ${esc(paidDay.split("-").reverse().join("."))} erstattet.` : `Vorkasse - der Betrag wurde am ${esc(paidDay.split("-").reverse().join("."))} bezahlt.`}</cbc:Note>
    </cac:PaymentTerms>
    <cac:TaxTotal>
        <cbc:TaxAmount ${cur}>${money(sums.tax)}</cbc:TaxAmount>
        <cac:TaxSubtotal>
            <cbc:TaxableAmount ${cur}>${money(sums.net)}</cbc:TaxableAmount>
            <cbc:TaxAmount ${cur}>${money(sums.tax)}</cbc:TaxAmount>${taxCategory("TaxCategory")}
        </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:LegalMonetaryTotal>
        <cbc:LineExtensionAmount ${cur}>${money(sums.net)}</cbc:LineExtensionAmount>
        <cbc:TaxExclusiveAmount ${cur}>${money(sums.net)}</cbc:TaxExclusiveAmount>
        <cbc:TaxInclusiveAmount ${cur}>${money(sums.gross)}</cbc:TaxInclusiveAmount>
        <cbc:PrepaidAmount ${cur}>${money(sums.gross)}</cbc:PrepaidAmount>
        <cbc:PayableAmount ${cur}>${money(0)}</cbc:PayableAmount>
    </cac:LegalMonetaryTotal>
    <cac:${lineTag}>
        <cbc:ID>1</cbc:ID>
        <cbc:${quantityTag} unitCode="C62">1</cbc:${quantityTag}>
        <cbc:LineExtensionAmount ${cur}>${money(sums.net)}</cbc:LineExtensionAmount>${invoice.periodStart && invoice.periodEnd ? `
        <cac:InvoicePeriod>
            <cbc:StartDate>${EInvoiceXml.day(invoice.periodStart)}</cbc:StartDate>
            <cbc:EndDate>${EInvoiceXml.day(invoice.periodEnd)}</cbc:EndDate>
        </cac:InvoicePeriod>` : ""}
        <cac:Item>${invoice.line.description ? `
            <cbc:Description>${esc(invoice.line.description)}</cbc:Description>` : ""}
            <cbc:Name>${esc(invoice.line.name)}</cbc:Name>${taxCategory("ClassifiedTaxCategory")}
        </cac:Item>
        <cac:Price>
            <cbc:PriceAmount ${cur}>${money(sums.net)}</cbc:PriceAmount>
        </cac:Price>
    </cac:${lineTag}>
</${root}>
`;
        return { xml, xrechnung: isXRechnung, missing: [...errors, ...xrechnung] };
    }
}
