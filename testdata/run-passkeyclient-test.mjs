// testdata/run-passkeyclient-test.mjs
// Prüft die Fehlermeldungen beim Passkey (js/api/PasskeyClient.js): Der Browser meldet für verschiedene Ursachen
// "NotAllowedError" - die Meldung unterscheidet nach der Dauer und nennt den technischen Grund.
import { PasskeyClient } from "../js/api/PasskeyClient.js";

const denied = Object.assign(new Error("The operation either timed out or was not allowed."), { name: "NotAllowedError" });
const failWith = async (error, seconds, context) => {
    let clock = 0;
    try {
        await PasskeyClient.call(async () => { clock = seconds * 1000; throw error; }, { ...context, now: () => clock });
    } catch (result) {
        return result.message;
    }
    return "";
};
const instant = await failWith(denied, 0.3, { kind: "create", timeoutMs: 120000, excluded: 0 });
const timedOut = await failWith(denied, 119.5, { kind: "create", timeoutMs: 120000 });
const cancelled = await failWith(denied, 12, { kind: "create", timeoutMs: 120000, excluded: 1 });
const existing = await failWith(Object.assign(new Error("x"), { name: "InvalidStateError" }), 3, { kind: "create" });
const tls = await failWith(Object.assign(new Error("WebAuthn is not supported on sites with TLS certificate errors."), { name: "NotAllowedError" }), 0.1, { kind: "create" });
const other = await failWith(new Error("Netzwerkfehler"), 1, {});
let ok = null;
let clock = 0;
ok = await PasskeyClient.call(async () => ({ id: "abc" }), { now: () => clock });

const checks = [
    ["Sofort abgelehnt: Hinweis auf App-Browser, Vordergrund, Passkey-Speicher, technischer Grund", /sofort abgelehnt/.test(instant) && /Browser einer App/.test(instant) && /Technisch: NotAllowedError - The operation/.test(instant) && !/schon einen Passkey/.test(instant)],
    ["Nach Ablauf der Zeit: 'Zeit abgelaufen' mit Dauer", /^Zeit abgelaufen: Das Passkey-Fenster war 2 Minute/.test(timedOut)],
    ["Vom Nutzer abgebrochen, mit Hinweis auf vorhandenen Passkey", /^Abgebrochen: Das Passkey-Fenster wurde geschlossen/.test(cancelled) && /schon einen Passkey/.test(cancelled)],
    ["Ungültiges Zertifikat: klare Meldung statt 'sofort abgelehnt'", /kein gültiges SSL-Zertifikat/.test(tls) && !/sofort abgelehnt/.test(tls) && /TLS certificate errors/.test(tls)],
    ["Schon eingerichtet und andere Fehler verständlich", /schon ein Passkey/.test(existing) && /InvalidStateError/.test(existing) && other === "Netzwerkfehler" && ok.id === "abc"]
];
let failed = 0;
for (const [name, pass] of checks) {
    if (!pass) failed++;
    console.log(`${pass ? "OK    " : "FEHLER"} | ${name}`);
}
console.log(failed ? `\n=== ${failed} VON ${checks.length} TESTS FEHLGESCHLAGEN ===` : `\n=== ALLE ${checks.length} TESTS OK ===`);
process.exit(failed ? 1 : 0);
