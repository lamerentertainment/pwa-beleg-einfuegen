import { describe, it, expect } from 'vitest';
import { readZipDirectory, extractZipEntry, ZipError } from '../src/akten/zipReader.js';

const enc = new TextEncoder();

async function deflateRaw(bytes) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream()
        .pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}

/**
 * Minimal ZIP writer for the tests (no CRC: the reader does not check it).
 * files: [{name (string or bytes), data (string), deflate?, utf8?, unicodeExtra?}]
 */
async function makeZip(files, { zip64 = false, comment = '' } = {}) {
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
        const name = typeof f.name === 'string' ? enc.encode(f.name) : f.name;
        const raw = enc.encode(f.data ?? '');
        const data = f.deflate ? await deflateRaw(raw) : raw;
        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(8, f.deflate ? 8 : 0, true);
        local.setUint16(26, name.length, true);
        parts.push(new Uint8Array(local.buffer), name, data);

        let extra = new Uint8Array(0);
        if (zip64) {
            const x = new DataView(new ArrayBuffer(28));
            x.setUint16(0, 0x0001, true);
            x.setUint16(2, 24, true);
            x.setBigUint64(4, BigInt(raw.length), true);
            x.setBigUint64(12, BigInt(data.length), true);
            x.setBigUint64(20, BigInt(offset), true);
            extra = new Uint8Array(x.buffer);
        }
        if (f.unicodeExtra) {
            const u = enc.encode(f.unicodeExtra);
            const x = new Uint8Array(4 + 5 + u.length);
            const dv = new DataView(x.buffer);
            dv.setUint16(0, 0x7075, true);
            dv.setUint16(2, 5 + u.length, true);
            x[4] = 1;
            x.set(u, 9);
            const both = new Uint8Array(extra.length + x.length);
            both.set(extra);
            both.set(x, extra.length);
            extra = both;
        }
        const c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true);
        c.setUint16(8, f.utf8 ? 0x800 : 0, true);
        c.setUint16(10, f.deflate ? 8 : 0, true);
        c.setUint16(12, (10 << 11) | (30 << 5), true); // 10:30
        c.setUint16(14, ((2026 - 1980) << 9) | (11 << 5) | 21, true); // 21.11.2026
        c.setUint32(20, zip64 ? 0xffffffff : data.length, true);
        c.setUint32(24, zip64 ? 0xffffffff : raw.length, true);
        c.setUint16(28, name.length, true);
        c.setUint16(30, extra.length, true);
        c.setUint32(42, zip64 ? 0xffffffff : offset, true);
        central.push(new Uint8Array(c.buffer), name, extra);
        offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((n, b) => n + b.length, 0);
    const tail = [];
    if (zip64) {
        const z = new DataView(new ArrayBuffer(56));
        z.setUint32(0, 0x06064b50, true);
        z.setBigUint64(4, 44n, true);
        z.setBigUint64(24, BigInt(files.length), true);
        z.setBigUint64(32, BigInt(files.length), true);
        z.setBigUint64(40, BigInt(cdSize), true);
        z.setBigUint64(48, BigInt(offset), true);
        const l = new DataView(new ArrayBuffer(20));
        l.setUint32(0, 0x07064b50, true);
        l.setBigUint64(8, BigInt(offset + cdSize), true);
        l.setUint32(16, 1, true);
        tail.push(new Uint8Array(z.buffer), new Uint8Array(l.buffer));
    }
    const commentBytes = enc.encode(comment);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, zip64 ? 0xffff : files.length, true);
    e.setUint16(10, zip64 ? 0xffff : files.length, true);
    e.setUint32(12, zip64 ? 0xffffffff : cdSize, true);
    e.setUint32(16, zip64 ? 0xffffffff : offset, true);
    e.setUint16(20, commentBytes.length, true);
    return new Blob([...parts, ...central, ...tail, new Uint8Array(e.buffer), commentBytes]);
}

describe('readZipDirectory / extractZipEntry', () => {
    it('lists files with folders and reads stored and deflated entries', async () => {
        const zip = await makeZip([
            { name: '10_Einvernahmen/', data: '' },
            { name: '10_Einvernahmen/pag_10_1_1-3.pdf', data: 'stored content' },
            { name: 'R2B200ff.pdf', data: 'x'.repeat(5000), deflate: true },
        ], { comment: 'Akten ST.2026.123' });
        const files = await readZipDirectory(zip);
        expect(files.map(f => f.path)).toEqual(['10_Einvernahmen/pag_10_1_1-3.pdf', 'R2B200ff.pdf']);
        expect(new Date(files[0].lastModified)).toEqual(new Date(2026, 10, 21, 10, 30));
        expect(await (await extractZipEntry(zip, files[0])).text()).toBe('stored content');
        const inflated = await extractZipEntry(zip, files[1], 'application/pdf');
        expect(inflated.type).toBe('application/pdf');
        expect(await inflated.text()).toBe('x'.repeat(5000));
    });

    it('decodes UTF-8, Info-ZIP Unicode and CP437 names', async () => {
        const zip = await makeZip([
            { name: 'Einvernahme Müller.pdf', utf8: true },
            { name: 'alt.pdf', unicodeExtra: 'Gutachten Bösch.pdf' },
            // "Zeugin Jäger.pdf" in CP437 (ä = 0x84), as Windows Explorer writes it
            { name: new Uint8Array([...enc.encode('Zeugin J'), 0x84, ...enc.encode('ger.pdf')]) },
            { name: 'Ordner\\pag_4.pdf' },
            // macOS (ditto, Finder): UTF-8 without the flag
            { name: 'Übersicht.pdf' },
        ]);
        expect((await readZipDirectory(zip)).map(f => f.path)).toEqual([
            'Einvernahme Müller.pdf', 'Gutachten Bösch.pdf', 'Zeugin Jäger.pdf', 'Ordner/pag_4.pdf', 'Übersicht.pdf',
        ]);
    });

    it('reads ZIP64 archives', async () => {
        const zip = await makeZip([
            { name: 'a.pdf', data: 'first' },
            { name: 'b/pag_10_2_1.pdf', data: 'second', deflate: true },
        ], { zip64: true });
        const files = await readZipDirectory(zip);
        expect(files.map(f => [f.path, f.size])).toEqual([['a.pdf', 5], ['b/pag_10_2_1.pdf', 6]]);
        expect(await (await extractZipEntry(zip, files[1])).text()).toBe('second');
    });

    it('rejects other files and encrypted entries', async () => {
        await expect(readZipDirectory(new Blob(['%PDF-1.4 no zip']))).rejects.toBeInstanceOf(ZipError);
        const zip = await makeZip([{ name: 'a.pdf', data: 'x' }]);
        const [entry] = await readZipDirectory(zip);
        await expect(extractZipEntry(zip, { ...entry, encrypted: true })).rejects.toMatchObject({ code: 'encrypted' });
    });
});
