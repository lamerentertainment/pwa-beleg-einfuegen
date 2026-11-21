// Übernommen aus iusable_anonymization (src/utils/zipReader.js, Stand 36e93a6). Änderungen dort
// und hier bewusst nachführen; die Tests (tests/zipReader.test.js) sind mitkopiert.

// Reads a ZIP archive in place: only its central directory, and on demand a single entry.
// Archives of several GB stay on disk; Blob.slice reads just the bytes needed. Supports stored
// and deflated entries (DecompressionStream), ZIP64 and the name encodings in use (UTF-8 flag,
// Info-ZIP Unicode path, unflagged UTF-8 from macOS, otherwise CP437 as written by Windows).

const EOCD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EOCD = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_U32 = 0xffffffff;

// CP437, bytes 0x80–0xFF
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

export class ZipError extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'ZipError';
        this.code = code;
    }
}

async function bytesAt(blob, start, length) {
    return new Uint8Array(await blob.slice(start, start + length).arrayBuffer());
}

function view(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function u64(dv, offset) {
    return Number(dv.getBigUint64(offset, true));
}

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

// A name without the UTF-8 flag: macOS (Finder, ditto) still writes UTF-8 then; CP437 text is
// almost never valid UTF-8, so UTF-8 is tried first
function decodeLegacyName(bytes) {
    try {
        return strictUtf8.decode(bytes);
    } catch {
        let out = '';
        for (const b of bytes) out += b < 0x80 ? String.fromCharCode(b) : CP437[b - 0x80];
        return out;
    }
}

function dosDate(date, time) {
    const d = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31,
        time >> 11, (time >> 5) & 63, (time & 31) * 2);
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

async function findEnd(blob) {
    // EOCD (22 bytes) plus a comment of at most 65535 bytes
    const tailStart = Math.max(0, blob.size - 22 - 0xffff);
    const tail = await bytesAt(blob, tailStart, blob.size - tailStart);
    const dv = view(tail);
    for (let i = tail.length - 22; i >= 0; i--) {
        if (dv.getUint32(i, true) !== EOCD) continue;
        let entries = dv.getUint16(i + 10, true);
        let cdSize = dv.getUint32(i + 12, true);
        let cdOffset = dv.getUint32(i + 16, true);
        if ((entries === 0xffff || cdSize === MAX_U32 || cdOffset === MAX_U32) && i >= 20
            && dv.getUint32(i - 20, true) === ZIP64_LOCATOR) {
            const z = view(await bytesAt(blob, u64(dv, i - 20 + 8), 56));
            if (z.getUint32(0, true) !== ZIP64_EOCD) throw new ZipError('corrupt', 'ZIP64 end record missing');
            entries = u64(z, 32);
            cdSize = u64(z, 40);
            cdOffset = u64(z, 48);
        }
        return { entries, cdSize, cdOffset };
    }
    throw new ZipError('notZip', 'No ZIP archive (end record missing)');
}

/**
 * Lists the files of a ZIP archive (folders left out).
 * @param {Blob} blob the archive, e.g. a File from a FileSystemFileHandle
 * @returns {Promise<Array<{path: string, method: number, compressedSize: number, size: number,
 *   offset: number, encrypted: boolean, lastModified: number}>>}
 */
export async function readZipDirectory(blob) {
    const { entries, cdSize, cdOffset } = await findEnd(blob);
    const cd = await bytesAt(blob, cdOffset, cdSize);
    const dv = view(cd);
    const utf8 = new TextDecoder();
    const files = [];
    let p = 0;
    for (let n = 0; n < entries && p + 46 <= cd.length; n++) {
        if (dv.getUint32(p, true) !== CENTRAL) throw new ZipError('corrupt', 'Central directory damaged');
        const flags = dv.getUint16(p + 8, true);
        const nameLen = dv.getUint16(p + 28, true);
        const extraLen = dv.getUint16(p + 30, true);
        const commentLen = dv.getUint16(p + 32, true);
        let compressedSize = dv.getUint32(p + 20, true);
        let size = dv.getUint32(p + 24, true);
        let offset = dv.getUint32(p + 42, true);
        const nameBytes = cd.subarray(p + 46, p + 46 + nameLen);
        let path = flags & 0x800 ? utf8.decode(nameBytes) : decodeLegacyName(nameBytes);

        // Extra fields: ZIP64 sizes/offset, Info-ZIP Unicode path
        for (let e = p + 46 + nameLen, end = e + extraLen; e + 4 <= end;) {
            const id = dv.getUint16(e, true);
            const len = dv.getUint16(e + 2, true);
            const data = e + 4;
            if (id === 0x0001) {
                let q = data;
                if (size === MAX_U32) { size = u64(dv, q); q += 8; }
                if (compressedSize === MAX_U32) { compressedSize = u64(dv, q); q += 8; }
                if (offset === MAX_U32) { offset = u64(dv, q); q += 8; }
            } else if (id === 0x7075 && len > 5 && !(flags & 0x800)) {
                path = utf8.decode(cd.subarray(data + 5, data + len));
            }
            e = data + len;
        }

        path = path.replace(/\\/g, '/');
        if (!path.endsWith('/')) {
            files.push({
                path, method: dv.getUint16(p + 10, true), compressedSize, size, offset,
                encrypted: Boolean(flags & 1),
                lastModified: dosDate(dv.getUint16(p + 14, true), dv.getUint16(p + 12, true)),
            });
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
    return files;
}

/**
 * Unpacks one file of the archive (only its bytes are read).
 * @param {Blob} blob the archive
 * @param {object} entry from readZipDirectory
 * @param {string} [type] media type of the result
 * @returns {Promise<Blob>}
 */
export async function extractZipEntry(blob, entry, type = '') {
    if (entry.encrypted) throw new ZipError('encrypted', `${entry.path} is encrypted`);
    const local = view(await bytesAt(blob, entry.offset, 30));
    if (local.getUint32(0, true) !== LOCAL) throw new ZipError('corrupt', `${entry.path}: local header missing`);
    const start = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    const data = blob.slice(start, start + entry.compressedSize);
    if (entry.method === 0) return new Blob([data], { type });
    if (entry.method !== 8) throw new ZipError('method', `${entry.path}: compression method ${entry.method} not supported`);
    const inflated = await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    return new Blob([inflated], { type });
}
