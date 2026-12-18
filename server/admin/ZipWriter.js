// server/admin/ZipWriter.js
/**
 * Kleinste ZIP-Datei ohne Kompression ("stored"), ohne Fremdpaket - z. B. für den Download der Beispielseiten.
 * Dateinamen UTF-8, Zeitstempel fest (Inhalt zählt, nicht das Datum).
 */
export class ZipWriter {
    static #table = null;

    static crc32(buffer) {
        if (!ZipWriter.#table) {
            ZipWriter.#table = new Uint32Array(256);
            for (let n = 0; n < 256; n++) {
                let c = n;
                for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
                ZipWriter.#table[n] = c >>> 0;
            }
        }
        let crc = 0xffffffff;
        for (const byte of buffer) crc = ZipWriter.#table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
        return (crc ^ 0xffffffff) >>> 0;
    }

    /**
     * @param {{name: string, content: Buffer|string}[]} files
     * @returns {Buffer}
     */
    static build(files) {
        const local = [];
        const central = [];
        let offset = 0;
        const DOS_TIME = 0;
        const DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1;
        for (const file of files) {
            const name = Buffer.from(file.name, "utf8");
            const data = Buffer.isBuffer(file.content) ? file.content : Buffer.from(String(file.content), "utf8");
            const crc = ZipWriter.crc32(data);
            const header = Buffer.alloc(30);
            header.writeUInt32LE(0x04034b50, 0);
            header.writeUInt16LE(20, 4);
            header.writeUInt16LE(0x0800, 6); // UTF-8
            header.writeUInt16LE(0, 8);
            header.writeUInt16LE(DOS_TIME, 10);
            header.writeUInt16LE(DOS_DATE, 12);
            header.writeUInt32LE(crc, 14);
            header.writeUInt32LE(data.length, 18);
            header.writeUInt32LE(data.length, 22);
            header.writeUInt16LE(name.length, 26);
            header.writeUInt16LE(0, 28);
            local.push(header, name, data);

            const entry = Buffer.alloc(46);
            entry.writeUInt32LE(0x02014b50, 0);
            entry.writeUInt16LE(20, 4);
            entry.writeUInt16LE(20, 6);
            entry.writeUInt16LE(0x0800, 8);
            entry.writeUInt16LE(0, 10);
            entry.writeUInt16LE(DOS_TIME, 12);
            entry.writeUInt16LE(DOS_DATE, 14);
            entry.writeUInt32LE(crc, 16);
            entry.writeUInt32LE(data.length, 20);
            entry.writeUInt32LE(data.length, 24);
            entry.writeUInt16LE(name.length, 28);
            entry.writeUInt32LE(offset, 42);
            central.push(entry, name);
            offset += header.length + name.length + data.length;
        }
        const centralSize = central.reduce((sum, part) => sum + part.length, 0);
        const end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0);
        end.writeUInt16LE(files.length, 8);
        end.writeUInt16LE(files.length, 10);
        end.writeUInt32LE(centralSize, 12);
        end.writeUInt32LE(offset, 16);
        return Buffer.concat([...local, ...central, end]);
    }
}
