/**
 * Die aufbereiteten KI-Texte eines Anschreibens (coverLetterDraft.sources) liegen nicht im Datensatz der Bewerbung,
 * sondern als eigene Datei auf dem Server: Textdatei mit GUID-Namen, verschlüsselt abgelegt (wie hochgeladene
 * Dokumente). Im Datensatz steht nur der Link (coverLetterDraft.sourcesFile).
 *
 * SAVED markiert am Entwurf (nicht gespeichert, nicht kopiert) den zuletzt in die Datei geschriebenen Stand. Nur wenn
 * die Texte diesem Stand entsprechen, lässt ApplicationModel sie im Datensatz weg - sonst (Server nicht erreichbar)
 * bleiben sie zur Sicherheit im Datensatz.
 */
export class SourcesStorage {
    static SAVED = Symbol("savedSources");
    // Datei vorhanden, aber gerade nicht lesbar (offline): nicht überschreiben
    static BLOCKED = Symbol("sourcesBlocked");
    static FILE_NAME = "ki-texte.txt";
    static VERSION = 1;

    /** Inhalt der Datei. */
    static serialize(sources) {
        return JSON.stringify({ version: SourcesStorage.VERSION, sources: sources ?? [] });
    }

    /** @returns {object[]|null} Quellen aus dem Inhalt der Datei oder null. */
    static parse(text) {
        try {
            const value = JSON.parse(String(text ?? ""));
            return Array.isArray(value?.sources) ? value.sources.filter(source => source && typeof source.id === "string") : null;
        } catch {
            return null;
        }
    }

    /** Entsprechen die Texte dem zuletzt gespeicherten Stand der Datei? */
    static isStored(draft) {
        return Boolean(draft?.sourcesFile?.link) && typeof draft[SourcesStorage.SAVED] === "string"
            && draft[SourcesStorage.SAVED] === SourcesStorage.serialize(draft.sources);
    }

    static markStored(draft, content) {
        draft[SourcesStorage.SAVED] = content;
    }
}
