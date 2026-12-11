// plesk-start.cjs - Startdatei für das Webhosting mit Plesk (Phusion Passenger).
// Passenger lädt die Startdatei mit require(); server.js ist ein ES-Modul mit "await" auf oberster Ebene und
// wird deshalb hier nachgeladen. Passenger übernimmt server.listen() selbst (Port und Adresse sind egal).
// In Plesk unter "Node.js": Anwendungsstartdatei = plesk-start.cjs
process.env.HOSTING_MODE = process.env.HOSTING_MODE || "plesk";
import("./server.js").catch(error => {
    console.error("[Start] Programm konnte nicht starten:", error);
    process.exit(1);
});
