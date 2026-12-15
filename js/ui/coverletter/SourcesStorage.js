/**
 * Inhalt eines Anschreiben-Entwurfs liegt nicht im Datensatz der Bewerbung, sondern als eigene Datei auf dem Server:
 * Textdatei mit GUID-Namen, verschlüsselt abgelegt (wie hochgeladene Dokumente). Im Datensatz steht nur der Link
 * (coverLetterDraft.sourcesFile). Zur Datei gehören die aufbereiteten KI-Texte (sources) und der bearbeitbare
 * Entwurf (Betreff, Brieftext, E-Mail, Wunsch, Anlagen) - CONTENT_KEYS.
 *
 * SAVED markiert am Entwurf (nicht gespeichert, nicht kopiert) den zuletzt in die Datei geschriebenen Stand. Nur wenn
 * der Inhalt diesem Stand entspricht, lässt ApplicationModel ihn im Datensatz weg - sonst (Server nicht erreichbar,
 * noch nicht geschrieben) bleibt er zur Sicherheit im Datensatz.
 */
export class SourcesStorage {
    static SAVED = Symbol("savedSources");
    // Datei vorhanden, aber gerade nicht lesbar (offline): nicht überschreiben
    static BLOCKED = Symbol("sourcesBlocked");
    static FILE_NAME = "ki-texte.txt";
    static VERSION = 2;

    /** Inhalt der Datei mit dem Leerwert im Datensatz. */
    static CONTENT_KEYS = { sources: () => [], subject: () => "", html: () => "", email: () => null, wish: () => "", attachments: () => "" };

    /** Inhalt der Datei. */
    static serialize(draft) {
        const content = { version: SourcesStorage.VERSION };
        Object.entries(SourcesStorage.CONTENT_KEYS).forEach(([key, empty]) => {
            content[key] = draft?.[key] ?? empty();
        });
        return JSON.stringify(content);
    }

    /**
     * @returns {object|null} Inhalt (nur CONTENT_KEYS, die in der Datei stehen) oder null. Version 1 enthielt nur sources.
     */
    static parse(text) {
        try {
            const value = JSON.parse(String(text ?? ""));
            if (!value || !Array.isArray(value.sources)) return null;
            const content = { sources: value.sources.filter(source => source && typeof source.id === "string") };
            Object.keys(SourcesStorage.CONTENT_KEYS).forEach(key => {
                if (key !== "sources" && key in value) content[key] = value[key];
            });
            return content;
        } catch {
            return null;
        }
    }

    /** Entspricht der Inhalt dem zuletzt gespeicherten Stand der Datei? */
    static isStored(draft) {
        return Boolean(draft?.sourcesFile?.link) && typeof draft[SourcesStorage.SAVED] === "string"
            && draft[SourcesStorage.SAVED] === SourcesStorage.serialize(draft);
    }

    static markStored(draft, content) {
        draft[SourcesStorage.SAVED] = content;
    }

    /** Datensatz ohne den Inhalt der Datei (Leerwerte). */
    static strip(draft) {
        Object.entries(SourcesStorage.CONTENT_KEYS).forEach(([key, empty]) => {
            draft[key] = empty();
        });
        return draft;
    }
}
