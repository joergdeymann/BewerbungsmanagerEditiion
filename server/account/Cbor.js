// server/account/Cbor.js
/**
 * Minimaler CBOR-Leser (RFC 8949) für Passkeys: Zahlen, Bytes, Text, Listen, Maps, true/false/null,
 * Gleitkommazahlen. Maps werden als Map geliefert (Schlüssel können Zahlen sein, z.B. in COSE-Schlüsseln).
 */
export class Cbor {

    /**
     * @param {Uint8Array|Buffer} bytes CBOR-Daten.
     * @param {number} [offset] Startposition.
     * @returns {{value: *, offset: number}} Wert und Position danach.
     */
    static decodeFirst(bytes, offset = 0) {
        const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return Cbor.read(buffer, offset, 0);
    }

    /**
     * @param {Uint8Array|Buffer} bytes CBOR-Daten (genau ein Wert).
     * @returns {*} Wert.
     */
    static decode(bytes) {
        return Cbor.decodeFirst(bytes).value;
    }

    static read(buffer, offset, depth) {
        if (depth > 32) throw new Error("CBOR zu tief verschachtelt.");
        if (offset >= buffer.length) throw new Error("CBOR unvollständig.");

        const initial = buffer[offset++];
        const major = initial >> 5;
        const info = initial & 0x1f;

        if (major === 7) {
            if (info === 20) return { value: false, offset };
            if (info === 21) return { value: true, offset };
            if (info === 22 || info === 23) return { value: null, offset };
            if (info === 25) return { value: Cbor.half(buffer.readUInt16BE(offset)), offset: offset + 2 };
            if (info === 26) return { value: buffer.readFloatBE(offset), offset: offset + 4 };
            if (info === 27) return { value: buffer.readDoubleBE(offset), offset: offset + 8 };
            throw new Error("CBOR-Wert nicht unterstützt.");
        }

        const length = Cbor.readLength(buffer, offset, info);
        offset = length.offset;
        const count = length.value;

        switch (major) {
            case 0: return { value: count, offset };
            case 1: return { value: -1 - count, offset };
            case 2:
            case 3: {
                const end = offset + count;
                if (end > buffer.length) throw new Error("CBOR unvollständig.");
                const slice = buffer.subarray(offset, end);
                return { value: major === 2 ? Buffer.from(slice) : slice.toString("utf-8"), offset: end };
            }
            case 4: {
                const list = [];
                for (let index = 0; index < count; index++) {
                    const item = Cbor.read(buffer, offset, depth + 1);
                    list.push(item.value);
                    offset = item.offset;
                }
                return { value: list, offset };
            }
            case 5: {
                const map = new Map();
                for (let index = 0; index < count; index++) {
                    const key = Cbor.read(buffer, offset, depth + 1);
                    const value = Cbor.read(buffer, key.offset, depth + 1);
                    map.set(key.value, value.value);
                    offset = value.offset;
                }
                return { value: map, offset };
            }
            case 6: return Cbor.read(buffer, offset, depth + 1); // Tag: Inhalt übernehmen
            default: throw new Error("CBOR-Typ nicht unterstützt.");
        }
    }

    static readLength(buffer, offset, info) {
        if (info < 24) return { value: info, offset };
        if (info === 24) return { value: buffer.readUInt8(offset), offset: offset + 1 };
        if (info === 25) return { value: buffer.readUInt16BE(offset), offset: offset + 2 };
        if (info === 26) return { value: buffer.readUInt32BE(offset), offset: offset + 4 };
        if (info === 27) {
            const value = Number(buffer.readBigUInt64BE(offset));
            if (!Number.isSafeInteger(value)) throw new Error("CBOR-Zahl zu groß.");
            return { value, offset: offset + 8 };
        }
        throw new Error("CBOR: unbestimmte Länge nicht unterstützt.");
    }

    static half(bits) {
        const exponent = (bits >> 10) & 0x1f;
        const fraction = bits & 0x3ff;
        const sign = bits & 0x8000 ? -1 : 1;
        if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
        if (exponent === 31) return fraction ? NaN : sign * Infinity;
        return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
    }
}
