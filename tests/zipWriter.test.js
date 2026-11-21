import { describe, expect, it } from 'vitest';
import { crc32, writeZip } from '../src/docx/zipWriter.js';
import { extractZipEntry, readZipDirectory } from '../src/akten/zipReader.js';

describe('writeZip', () => {
    it('berechnet CRC-32 richtig', () => {
        expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    });

    it('ergibt ein Archiv, das der eigene Leser wieder liest', async () => {
        const long = 'Belegstelle pag. 10.1.7 '.repeat(200);
        const bytes = await writeZip([
            { path: '[Content_Types].xml', data: '<Types/>' },
            { path: 'word/document.xml', data: long },
            { path: 'Ordner/Ä Datei.txt', data: 'kurz', store: true },
            { path: 'leer.txt', data: '' },
        ]);
        const blob = new Blob([bytes]);
        const entries = await readZipDirectory(blob);
        expect(entries.map(e => e.path)).toEqual(['[Content_Types].xml', 'word/document.xml', 'Ordner/Ä Datei.txt', 'leer.txt']);
        const text = async path => (await extractZipEntry(blob, entries.find(e => e.path === path))).text();
        expect(await text('word/document.xml')).toBe(long);
        expect(await text('Ordner/Ä Datei.txt')).toBe('kurz');
        expect(await text('leer.txt')).toBe('');
        // komprimiert
        expect(bytes.length).toBeLessThan(long.length / 4);
    });

    it('ist bei gleichem Inhalt byte-gleich', async () => {
        const a = await writeZip([{ path: 'a.txt', data: 'x' }]);
        const b = await writeZip([{ path: 'a.txt', data: 'x' }]);
        expect(a).toEqual(b);
    });
});
