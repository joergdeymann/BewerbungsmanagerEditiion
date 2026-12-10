/**
 * QR-Code-Erzeuger (ISO/IEC 18004) ohne Zusatzpakete: Byte-Modus (UTF-8), Version 1-40 automatisch,
 * Fehlerkorrektur L/M/Q/H, Maske nach den Strafpunkten des Standards. Liefert die Module als Matrix und
 * als SVG (dunkel auf hell, mit Ruhezone), z.B. für den otpauth-Link der Code-App.
 */
export class QrCode {
    static ECC = { L: 0, M: 1, Q: 2, H: 3 };
    static FORMAT_BITS = [1, 0, 3, 2];

    static ECC_CODEWORDS_PER_BLOCK = [
        [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
        [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
        [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
        [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
    ];

    static NUM_ERROR_CORRECTION_BLOCKS = [
        [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
        [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
        [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
        [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
    ];

    /**
     * @param {string} text Inhalt (wird als UTF-8 kodiert).
     * @param {"L"|"M"|"Q"|"H"} [level] Fehlerkorrektur.
     * @returns {QrCode}
     */
    static encode(text, level = "M") {
        const ecl = QrCode.ECC[level];
        if (ecl === undefined) throw new Error("Unbekannte Fehlerkorrektur.");
        const bytes = [...new TextEncoder().encode(String(text))];

        let version = 1;
        for (; version <= 40; version++) {
            const capacity = QrCode.dataCodewords(version, ecl) * 8;
            const needed = 4 + (version < 10 ? 8 : 16) + bytes.length * 8;
            if (needed <= capacity) break;
        }
        if (version > 40) throw new Error("Text zu lang für einen QR-Code.");

        const bits = [];
        const append = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
        append(0x4, 4);
        append(bytes.length, version < 10 ? 8 : 16);
        bytes.forEach(byte => append(byte, 8));

        const capacity = QrCode.dataCodewords(version, ecl) * 8;
        append(0, Math.min(4, capacity - bits.length));
        append(0, (8 - bits.length % 8) % 8);
        for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) append(pad, 8);

        const data = [];
        for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
        return new QrCode(version, ecl, data);
    }

    static rawDataModules(version) {
        let result = (16 * version + 128) * version + 64;
        if (version >= 2) {
            const numAlign = Math.floor(version / 7) + 2;
            result -= (25 * numAlign - 10) * numAlign - 55;
            if (version >= 7) result -= 36;
        }
        return result;
    }

    static dataCodewords(version, ecl) {
        return Math.floor(QrCode.rawDataModules(version) / 8)
            - QrCode.ECC_CODEWORDS_PER_BLOCK[ecl][version] * QrCode.NUM_ERROR_CORRECTION_BLOCKS[ecl][version];
    }

    constructor(version, ecl, dataCodewords) {
        this.version = version;
        this.ecl = ecl;
        this.size = version * 4 + 17;
        this.modules = Array.from({ length: this.size }, () => Array(this.size).fill(false));
        this.isFunction = Array.from({ length: this.size }, () => Array(this.size).fill(false));

        this.drawFunctionPatterns();
        this.drawCodewords(this.addEccAndInterleave(dataCodewords));

        let best = 0;
        let bestPenalty = Infinity;
        for (let mask = 0; mask < 8; mask++) {
            this.applyMask(mask);
            this.drawFormatBits(mask);
            const penalty = this.penalty();
            if (penalty < bestPenalty) { best = mask; bestPenalty = penalty; }
            this.applyMask(mask);
        }
        this.mask = best;
        this.applyMask(best);
        this.drawFormatBits(best);
        this.isFunction = null;
    }

    setFunction(x, y, dark) {
        this.modules[y][x] = dark;
        this.isFunction[y][x] = true;
    }

    drawFunctionPatterns() {
        for (let i = 0; i < this.size; i++) {
            this.setFunction(6, i, i % 2 === 0);
            this.setFunction(i, 6, i % 2 === 0);
        }
        this.drawFinder(3, 3);
        this.drawFinder(this.size - 4, 3);
        this.drawFinder(3, this.size - 4);

        const positions = this.alignmentPositions();
        const count = positions.length;
        for (let i = 0; i < count; i++) {
            for (let j = 0; j < count; j++) {
                if ((i === 0 && j === 0) || (i === 0 && j === count - 1) || (i === count - 1 && j === 0)) continue;
                this.drawAlignment(positions[i], positions[j]);
            }
        }
        this.drawFormatBits(0);
        this.drawVersion();
    }

    drawFinder(x, y) {
        for (let dy = -4; dy <= 4; dy++) {
            for (let dx = -4; dx <= 4; dx++) {
                const distance = Math.max(Math.abs(dx), Math.abs(dy));
                const xx = x + dx;
                const yy = y + dy;
                if (xx >= 0 && xx < this.size && yy >= 0 && yy < this.size) this.setFunction(xx, yy, distance !== 2 && distance !== 4);
            }
        }
    }

    drawAlignment(x, y) {
        for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) this.setFunction(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
    }

    alignmentPositions() {
        if (this.version === 1) return [];
        const numAlign = Math.floor(this.version / 7) + 2;
        const step = this.version === 32 ? 26 : Math.ceil((this.version * 4 + 4) / (numAlign * 2 - 2)) * 2;
        const result = [6];
        for (let position = this.size - 7; result.length < numAlign; position -= step) result.splice(1, 0, position);
        return result;
    }

    drawFormatBits(mask) {
        const data = (QrCode.FORMAT_BITS[this.ecl] << 3) | mask;
        let remainder = data;
        for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
        const bits = ((data << 10) | remainder) ^ 0x5412;
        const bit = i => ((bits >>> i) & 1) !== 0;

        for (let i = 0; i <= 5; i++) this.setFunction(8, i, bit(i));
        this.setFunction(8, 7, bit(6));
        this.setFunction(8, 8, bit(7));
        this.setFunction(7, 8, bit(8));
        for (let i = 9; i < 15; i++) this.setFunction(14 - i, 8, bit(i));

        for (let i = 0; i < 8; i++) this.setFunction(this.size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) this.setFunction(8, this.size - 15 + i, bit(i));
        this.setFunction(8, this.size - 8, true);
    }

    drawVersion() {
        if (this.version < 7) return;
        let remainder = this.version;
        for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
        const bits = (this.version << 12) | remainder;
        for (let i = 0; i < 18; i++) {
            const dark = ((bits >>> i) & 1) !== 0;
            const a = this.size - 11 + i % 3;
            const b = Math.floor(i / 3);
            this.setFunction(a, b, dark);
            this.setFunction(b, a, dark);
        }
    }

    addEccAndInterleave(data) {
        const numBlocks = QrCode.NUM_ERROR_CORRECTION_BLOCKS[this.ecl][this.version];
        const blockEccLength = QrCode.ECC_CODEWORDS_PER_BLOCK[this.ecl][this.version];
        const rawCodewords = Math.floor(QrCode.rawDataModules(this.version) / 8);
        const numShortBlocks = numBlocks - rawCodewords % numBlocks;
        const shortBlockLength = Math.floor(rawCodewords / numBlocks);

        const divisor = QrCode.reedSolomonDivisor(blockEccLength);
        const blocks = [];
        for (let i = 0, k = 0; i < numBlocks; i++) {
            const block = data.slice(k, k + shortBlockLength - blockEccLength + (i < numShortBlocks ? 0 : 1));
            k += block.length;
            const ecc = QrCode.reedSolomonRemainder(block, divisor);
            if (i < numShortBlocks) block.push(0);
            blocks.push(block.concat(ecc));
        }

        const result = [];
        for (let i = 0; i < blocks[0].length; i++) {
            blocks.forEach((block, j) => {
                if (i !== shortBlockLength - blockEccLength || j >= numShortBlocks) result.push(block[i]);
            });
        }
        return result;
    }

    static reedSolomonDivisor(degree) {
        const result = Array(degree - 1).fill(0).concat([1]);
        let root = 1;
        for (let i = 0; i < degree; i++) {
            for (let j = 0; j < result.length; j++) {
                result[j] = QrCode.multiply(result[j], root);
                if (j + 1 < result.length) result[j] ^= result[j + 1];
            }
            root = QrCode.multiply(root, 0x02);
        }
        return result;
    }

    static reedSolomonRemainder(data, divisor) {
        const result = divisor.map(() => 0);
        data.forEach(byte => {
            const factor = byte ^ result.shift();
            result.push(0);
            divisor.forEach((coefficient, i) => { result[i] ^= QrCode.multiply(coefficient, factor); });
        });
        return result;
    }

    static multiply(x, y) {
        let z = 0;
        for (let i = 7; i >= 0; i--) {
            z = (z << 1) ^ ((z >>> 7) * 0x11d);
            z ^= ((y >>> i) & 1) * x;
        }
        return z;
    }

    drawCodewords(data) {
        let i = 0;
        for (let right = this.size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vertical = 0; vertical < this.size; vertical++) {
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const y = upward ? this.size - 1 - vertical : vertical;
                    if (!this.isFunction[y][x] && i < data.length * 8) {
                        this.modules[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
                        i++;
                    }
                }
            }
        }
    }

    applyMask(mask) {
        const conditions = [
            (x, y) => (x + y) % 2 === 0,
            (x, y) => y % 2 === 0,
            x => x % 3 === 0,
            (x, y) => (x + y) % 3 === 0,
            (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
            (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
            (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
            (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
        ];
        for (let y = 0; y < this.size; y++) {
            for (let x = 0; x < this.size; x++) {
                if (!this.isFunction[y][x] && conditions[mask](x, y)) this.modules[y][x] = !this.modules[y][x];
            }
        }
    }

    /** Strafpunkte nach dem Standard: lange Reihen, 2x2-Flächen, suchmusterähnliche Folgen, Hell-Dunkel-Verhältnis. */
    penalty() {
        const size = this.size;
        const get = (x, y) => this.modules[y][x];
        let result = 0;
        const finderA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0].join("");
        const finderB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1].join("");

        for (let pass = 0; pass < 2; pass++) {
            for (let a = 0; a < size; a++) {
                let run = 1;
                let line = "";
                for (let b = 0; b < size; b++) {
                    const dark = pass === 0 ? get(b, a) : get(a, b);
                    line += dark ? "1" : "0";
                    if (b > 0) {
                        const previous = pass === 0 ? get(b - 1, a) : get(a, b - 1);
                        if (dark === previous) {
                            run++;
                            if (run === 5) result += 3;
                            else if (run > 5) result += 1;
                        } else {
                            run = 1;
                        }
                    }
                }
                for (let index = line.indexOf(finderA); index !== -1; index = line.indexOf(finderA, index + 1)) result += 40;
                for (let index = line.indexOf(finderB); index !== -1; index = line.indexOf(finderB, index + 1)) result += 40;
            }
        }

        let dark = 0;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (get(x, y)) dark++;
                if (x < size - 1 && y < size - 1) {
                    const color = get(x, y);
                    if (color === get(x + 1, y) && color === get(x, y + 1) && color === get(x + 1, y + 1)) result += 3;
                }
            }
        }
        const total = size * size;
        result += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
        return result;
    }

    /**
     * @param {number} [border] Ruhezone in Modulen (Standard 4).
     * @returns {string} SVG (dunkel auf weiß, skaliert mit der Breite des Elements).
     */
    toSvg(border = 4) {
        const parts = [];
        for (let y = 0; y < this.size; y++) {
            for (let x = 0; x < this.size; x++) {
                if (this.modules[y][x]) parts.push(`M${x + border},${y + border}h1v1h-1z`);
            }
        }
        const dimension = this.size + border * 2;
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dimension} ${dimension}" shape-rendering="crispEdges" role="img" aria-label="QR-Code">`
            + `<rect width="100%" height="100%" fill="#ffffff"/><path d="${parts.join("")}" fill="#000000"/></svg>`;
    }
}
