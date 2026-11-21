import { describe, expect, it } from 'vitest';
import { belegLink, compactBeleg, nameFromHandle, parseBelegLink, uniqueName } from '../src/akten/namen.js';
import { parseBelegstelle } from '../src/akten/belegstelle.js';

describe('Kurznamen', () => {
    const list = [{ id: 'a', name: 'ST.2026.123' }, { id: 'b', name: 'ST.2026.123 (2)' }];

    it('nimmt den gewünschten Namen, wenn er frei ist', () => {
        expect(uniqueName('  ST.2026.9  ', list)).toBe('ST.2026.9');
    });

    it('zählt hoch, wenn der Name vergeben ist (gross/klein egal)', () => {
        expect(uniqueName('st.2026.123', list)).toBe('st.2026.123 (3)');
    });

    it('lässt einer Akte ihren eigenen Namen', () => {
        expect(uniqueName('ST.2026.123', list, 'a')).toBe('ST.2026.123');
    });

    it('braucht einen Namen', () => {
        expect(uniqueName('  ', [])).toBe('Akte');
    });

    it('nimmt den Namen des Ordners bzw. der ZIP-Datei', () => {
        expect(nameFromHandle({ name: 'ST.2026.123.zip' })).toBe('ST.2026.123');
        expect(nameFromHandle({ name: 'Akten Meier' })).toBe('Akten Meier');
    });
});

describe('Links', () => {
    it('schreibt Belegstellen kurz', () => {
        expect(compactBeleg(parseBelegstelle('pag. 10.1.7'))).toBe('pag.10.1.7');
        expect(compactBeleg(parseBelegstelle('pag. 5'))).toBe('pag.5');
        expect(compactBeleg(parseBelegstelle('Reg. 2 Bel. 205'))).toBe('R2B205');
    });

    it('baut einen Link mit allem hinter dem #', () => {
        const link = belegLink('https://beleg.einfuegen.ch/', 'ST 2026/123', parseBelegstelle('pag. 10.1.7'));
        expect(link).toBe('https://beleg.einfuegen.ch/#akte=ST%202026%2F123&b=pag.10.1.7');
        expect(new URL(link).pathname).toBe('/');
    });

    it('liest den eigenen Link zurück', () => {
        for (const text of ['pag. 10.1.7', 'pag. 5', 'Reg. 2 Bel. 205']) {
            const beleg = parseBelegstelle(text);
            const parsed = parseBelegLink(belegLink('https://x.example', 'Akte Müller', beleg));
            expect(parsed.akte).toBe('Akte Müller');
            expect(parsed.beleg).toEqual(beleg);
        }
    });

    it('geht ohne Akte und mit ausgeschriebener Belegstelle', () => {
        expect(parseBelegLink('#b=pag.%2010.1.7')).toMatchObject({ akte: null, beleg: { label: 'pag. 10.1.7' } });
        expect(parseBelegLink('#beleg=Reg.+2+Bel.+205')).toMatchObject({ beleg: { label: 'Reg. 2 Bel. 205' } });
    });

    it('meldet einen Link ohne gültige Belegstelle', () => {
        expect(parseBelegLink('https://x.example/')).toBeNull();
        expect(parseBelegLink('#akte=X')).toBeNull();
        expect(parseBelegLink('#b=hallo')).toMatchObject({ text: 'hallo', beleg: null });
    });
});
