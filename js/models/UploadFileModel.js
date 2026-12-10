export class UploadFileModel {
    constructor() {
        this.id = crypto.randomUUID();
        this.originalName = "";
        // Selbst vergebener Name (Detailansicht, Abschnitt Bewerbung); leer = Name aus originalName
        this.name = "";
        this.link = "";
    }

    get data() {
        return {
            id: this.id,
            originalName: this.originalName,
            name: this.name,
            link: this.link
        };
    }

    set data(raw) {
        if (!raw) return;
        this.id = raw.id || this.id;
        this.originalName = raw.originalName ?? this.originalName;
        this.name = raw.name ?? this.name;
        this.link = raw.link ?? this.link;
    }

    // Originalname ohne Verzeichnisse.
    get baseName() {
        return this.originalName.split(/[\\/]/).pop() || "";
    }

    // Name aus dem Originalnamen: ohne Verzeichnisse und ohne Endung.
    get originalDisplayName() {
        const base = this.baseName;
        const dot = base.lastIndexOf(".");
        return dot > 0 ? base.slice(0, dot) : base;
    }

    // Endung des Originalnamens mit Punkt (z.B. ".pdf") oder "".
    get extension() {
        const base = this.baseName;
        const dot = base.lastIndexOf(".");
        return dot > 0 ? base.slice(dot) : "";
    }

    // Anzeige: selbst vergebener Name, sonst der Originalname ohne Endung.
    get displayName() {
        return this.name || this.originalDisplayName;
    }

    // Dateiname beim Download: Anzeigename plus Endung des Originals.
    get downloadName() {
        return this.name ? this.name + this.extension : this.baseName;
    }

    /**
     * Setzt den Namen; leer oder gleich dem Originalnamen setzt auf den Originalnamen zurück.
     * @param {string} value Neuer Name.
     * @returns {boolean} true, wenn sich der Name geändert hat.
     */
    rename(value) {
        let name = String(value ?? "").trim();
        if (this.extension && name.toLowerCase().endsWith(this.extension.toLowerCase())) {
            name = name.slice(0, -this.extension.length).trim();
        }
        if (name === this.originalDisplayName) name = "";
        if (name === this.name) return false;

        this.name = name;
        return true;
    }
}