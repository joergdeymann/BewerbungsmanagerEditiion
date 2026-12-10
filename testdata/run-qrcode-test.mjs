import { QrCode } from "../js/utils/QrCode.js";

// Prüft den QR-Erzeuger mit einem unabhängigen QR-Leser (npm install --no-save jsqr): Jeder erzeugte Code
// muss sich wieder einlesen lassen - über viele Längen (Versionen 1 bis 25), alle Fehlerkorrekturen, Umlaute.
let jsQR;
try {
    jsQR = (await import("jsqr")).default;
} catch {
    console.log("HINWEIS: jsqr fehlt (npm install --no-save jsqr) - Test übersprungen.");
    process.exit(0);
}

function decode(qr, scale = 4) {
    const border = 4;
    const width = (qr.size + border * 2) * scale;
    const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
    for (let y = 0; y < qr.size; y++) {
        for (let x = 0; x < qr.size; x++) {
            if (!qr.modules[y][x]) continue;
            for (let dy = 0; dy < scale; dy++) {
                for (let dx = 0; dx < scale; dx++) {
                    const index = (((y + border) * scale + dy) * width + (x + border) * scale + dx) * 4;
                    pixels[index] = pixels[index + 1] = pixels[index + 2] = 0;
                }
            }
        }
    }
    const result = jsQR(pixels, width, width);
    return result ? Buffer.from(result.binaryData).toString("utf-8") : null;
}

const otpauth = "otpauth://totp/Bewerbungsmanager%20(bewerbung.example.de)%3Ajoerg%40example.de?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Bewerbungsmanager%20(bewerbung.example.de)&algorithm=SHA1&digits=6&period=30";
const samples = ["A", "Hallo Jörg - äöüß €", otpauth];
for (let length = 5; length <= 600; length += 37) samples.push("x".repeat(length).split("").map((_, i) => String.fromCharCode(33 + (i * 7) % 90)).join(""));

const failures = [];
const versions = new Set();
const masks = new Set();
for (const level of ["L", "M", "Q", "H"]) {
    for (const text of samples) {
        let qr;
        try {
            qr = QrCode.encode(text, level);
        } catch (error) {
            failures.push(`${level}/${text.length}: ${error.message}`);
            continue;
        }
        versions.add(qr.version);
        masks.add(qr.mask);
        if (decode(qr) !== text) failures.push(`${level}/Länge ${text.length}/Version ${qr.version}/Maske ${qr.mask}`);
    }
}

const otp = QrCode.encode(otpauth, "M");
const svg = otp.toSvg();
let tooLong = null;
try { QrCode.encode("x".repeat(3000), "H"); } catch (error) { tooLong = error.message; }

const checks = [
    [`QR: alle Codes lesbar (${samples.length * 4} Codes, Versionen ${Math.min(...versions)}-${Math.max(...versions)}, ${masks.size} Masken)${failures.length ? " - " + failures.slice(0, 5).join("; ") : ""}`, failures.length === 0],
    ["QR: Versionen ab 7 (Versionsinfo) und ab 10 (16-Bit-Länge) dabei", [...versions].some(v => v >= 7) && [...versions].some(v => v >= 10)],
    ["QR: otpauth-Link der Code-App passt in eine kleine Version", otp.version <= 10],
    ["QR: SVG mit weißem Hintergrund und Ruhezone", svg.startsWith("<svg") && svg.includes('fill="#ffffff"') && svg.includes(`viewBox="0 0 ${otp.size + 8} ${otp.size + 8}"`)],
    ["QR: zu langer Text gibt eine verständliche Meldung", tooLong?.includes("zu lang")]
];

let failed = 0;
for (const [name, ok] of checks) {
    if (ok) console.log(`OK     | ${name}`);
    else { failed++; console.log(`FEHLER | ${name}`); }
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
