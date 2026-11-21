// Schreibt ein ZIP-Archiv (eine .docx ist eines). Gegenstück zu src/akten/zipReader.js.
// Einträge werden mit "deflate" komprimiert (CompressionStream, im Browser und in Node), ausser
// `store: true`. Kein ZIP64: Word-Dateien bleiben weit unter 4 GB.

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

export function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Feste Zeit 1.1.1980, damit dasselbe Dokument dieselben Bytes ergibt (Tests, Beispiele)
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/**
 * @param {Array<{path: string, data: Uint8Array|string, store?: boolean}>} entries in dieser
 *   Reihenfolge ([Content_Types].xml gehört bei .docx an den Anfang)
 * @returns {Promise<Uint8Array>}
 */
export async function writeZip(entries) {
    const enc = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;

    for (const entry of entries) {
        const name = enc.encode(entry.path);
        const raw = typeof entry.data === 'string' ? enc.encode(entry.data) : entry.data;
        const crc = crc32(raw);
        let method = 0;
        let body = raw;
        if (!entry.store && raw.length > 0) {
            const packed = await deflate(raw);
            if (packed.length < raw.length) {
                method = 8;
                body = packed;
            }
        }
        // Bit 11: Name in UTF-8
        const flags = 0x0800;

        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, flags, true);
        local.setUint16(8, method, true);
        local.setUint16(10, DOS_TIME, true);
        local.setUint16(12, DOS_DATE, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, body.length, true);
        local.setUint32(22, raw.length, true);
        local.setUint16(26, name.length, true);
        local.setUint16(28, 0, true);
        chunks.push(new Uint8Array(local.buffer), name, body);

        const dir = new DataView(new ArrayBuffer(46));
        dir.setUint32(0, 0x02014b50, true);
        dir.setUint16(4, 20, true);
        dir.setUint16(6, 20, true);
        dir.setUint16(8, flags, true);
        dir.setUint16(10, method, true);
        dir.setUint16(12, DOS_TIME, true);
        dir.setUint16(14, DOS_DATE, true);
        dir.setUint32(16, crc, true);
        dir.setUint32(20, body.length, true);
        dir.setUint32(24, raw.length, true);
        dir.setUint16(28, name.length, true);
        dir.setUint32(42, offset, true);
        central.push(new Uint8Array(dir.buffer), name);

        offset += 30 + name.length + body.length;
    }

    const centralSize = central.reduce((sum, c) => sum + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    const all = [...chunks, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((sum, c) => sum + c.length, 0));
    let at = 0;
    for (const c of all) {
        out.set(c, at);
        at += c.length;
    }
    return out;
}
