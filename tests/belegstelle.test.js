import { describe, it, expect } from 'vitest';
import { buildIndex, parseBelegstelle, findBeleg, findBelegstellen, protectBelegstellen } from '../src/akten/belegstelle.js';

const files = paths => paths.map(path => ({ path, handle: path }));

describe('parseBelegstelle', () => {
    it('reads pag numbers with or without prefix', () => {
        for (const text of ['10.1.7', 'pag. 10.1.7', 'pag 10.1.7', 'Bel. 10.1.7', 'act. 10.1.7', ' 10.1.7. ']) {
            expect(parseBelegstelle(text)).toEqual({ series: 'pag:10.1', n: 7, label: 'pag. 10.1.7' });
        }
    });

    it('needs a prefix for a single number', () => {
        expect(parseBelegstelle('pag. 5')).toEqual({ series: 'pag:', n: 5, label: 'pag. 5' });
        expect(parseBelegstelle('5')).toBeNull();
    });

    it('reads register and Beleg', () => {
        for (const text of ['Reg. 2 Bel. 205', 'Register 2 Beleg 205', 'R2B205', 'r2 b 205', 'R2/205', 'R2 205']) {
            expect(parseBelegstelle(text)).toEqual({ series: 'reg:2', n: 205, label: 'Reg. 2 Bel. 205' });
        }
    });

    it('rejects other text', () => {
        for (const text of ['', 'Seite 5', 'R2205', '10.1.x', 'Art. 10.1']) {
            expect(parseBelegstelle(text)).toBeNull();
        }
    });
});

describe('buildIndex', () => {
    it('sorts PDFs into recognised, unrecognised and excerpts', () => {
        const index = buildIndex(files([
            '10_Einvernahmen/10_1_Beschuldigter/pag_10_1_1-12.pdf',
            '10_Einvernahmen/Notizen.pdf',
            'Seiten 4 bis 5 von R2B200ff.pdf',
            'R2B200ff.pdf',
            'Liste.xlsx',
        ]));
        expect(index.entries.map(e => e.path)).toEqual(['10_Einvernahmen/10_1_Beschuldigter/pag_10_1_1-12.pdf', 'R2B200ff.pdf']);
        expect(index.unrecognized).toEqual(['10_Einvernahmen/Notizen.pdf']);
        expect(index.excerpts).toEqual(['Seiten 4 bis 5 von R2B200ff.pdf']);
    });
});

describe('findBeleg', () => {
    const index = buildIndex(files([
        'a/pag_10_1_1-12.pdf',
        'a/pag_10_1_13-20.pdf',
        'b/pag_10_2_1.pdf',
        'b/pag_10_2_5.pdf',
        'R2B1-199.pdf',
        'R2B200ff.pdf',
        'R4.pdf',
    ]));
    const find = text => {
        const hit = findBeleg(index, parseBelegstelle(text));
        return hit && { path: hit.entry.path, page: hit.page, checkPages: hit.checkPages };
    };

    it('finds the file whose range holds the Beleg', () => {
        expect(find('10.1.7')).toEqual({ path: 'a/pag_10_1_1-12.pdf', page: 7, checkPages: false });
        expect(find('10.1.13')).toEqual({ path: 'a/pag_10_1_13-20.pdf', page: 1, checkPages: false });
        expect(find('Reg. 2 Bel. 150')).toEqual({ path: 'R2B1-199.pdf', page: 150, checkPages: false });
    });

    it('lets a file without an end reach up to the next file', () => {
        expect(find('10.2.3')).toEqual({ path: 'b/pag_10_2_1.pdf', page: 3, checkPages: true });
        expect(find('10.2.9')).toEqual({ path: 'b/pag_10_2_5.pdf', page: 5, checkPages: true });
        expect(find('R2B205')).toEqual({ path: 'R2B200ff.pdf', page: 6, checkPages: true });
        expect(find('Reg. 4 Bel. 30')).toEqual({ path: 'R4.pdf', page: 30, checkPages: true });
    });

    it('finds nothing outside the files', () => {
        expect(find('10.1.21')).toBeNull();
        expect(find('10.3.1')).toBeNull();
        expect(find('Reg. 3 Bel. 1')).toBeNull();
    });
});

describe('findBelegstellen', () => {
    const links = text => findBelegstellen(text).map(h => [text.slice(h.start, h.end), h.beleg.label]);

    it('finds prefixed Belegstellen in running text', () => {
        expect(links('Er sagte aus (pag. 10.1.7), vgl. auch Bel. 10.2.3 und act. 4.1.')).toEqual([
            ['pag. 10.1.7', 'pag. 10.1.7'],
            ['Bel. 10.2.3', 'pag. 10.2.3'],
            ['act. 4.1', 'pag. 4.1'],
        ]);
        expect(links('siehe Reg. 2 Bel. 205 sowie R4B12.')).toEqual([
            ['Reg. 2 Bel. 205', 'Reg. 2 Bel. 205'],
            ['R4B12', 'Reg. 4 Bel. 12'],
        ]);
    });

    it('keeps ranges in the link and opens their start', () => {
        expect(links('pag. 10.1.7–12 und pag. 10.1.20-10.1.22')).toEqual([
            ['pag. 10.1.7–12', 'pag. 10.1.7'],
            ['pag. 10.1.20-10.1.22', 'pag. 10.1.20'],
        ]);
    });

    it('links further numbers of a list, but not dates', () => {
        expect(links('pag. 10.1.7, 10.1.9 und 10.2.3; am 12.3.2024')).toEqual([
            ['pag. 10.1.7', 'pag. 10.1.7'],
            ['10.1.9', 'pag. 10.1.9'],
            ['10.2.3', 'pag. 10.2.3'],
        ]);
        expect(links('pag. 10.1.7 und 12.3.2024')).toEqual([['pag. 10.1.7', 'pag. 10.1.7']]);
    });

    it('ignores numbers without prefix and words that only start alike', () => {
        expect(links('Art. 10.1 StGB, am 10.1.2024, Pagina 3, Belege 4, AR2B3')).toEqual([]);
    });
});

describe('protectBelegstellen', () => {
    it('hides Belegstellen from later replacements and links them at the end', () => {
        const { text, restore } = protectBelegstellen('Aussage pag. 10.1.3 &amp; 3 Zeugen');
        const replaced = text.replace(/\b3\b/g, '<mark>3</mark>');
        expect(restore(replaced)).toBe(
            'Aussage <span class="beleg-link" data-beleg="pag. 10.1.3">pag. 10.1.3</span> &amp; <mark>3</mark> Zeugen');
    });
});

describe('findBelegstellen: Aufzählungen', () => {
    const find = text => findBelegstellen(text).map(h => [h.beleg.label, text.slice(h.start, h.end)]);

    it('Reg. 4 Bel. 56, Bel. 67, Bel. 70', () => {
        expect(find('(Reg. 4 Bel. 56, Bel. 67, Bel. 70)')).toEqual([
            ['Reg. 4 Bel. 56', 'Reg. 4 Bel. 56'], ['Reg. 4 Bel. 67', 'Bel. 67'], ['Reg. 4 Bel. 70', 'Bel. 70']]);
    });

    it('Reg. 4 Bel. 56, 67, 70 (auch am Satzende) und R4B56, 67', () => {
        expect(find('Reg. 4 Bel. 56, 67, 70.').map(h => h[0])).toEqual(['Reg. 4 Bel. 56', 'Reg. 4 Bel. 67', 'Reg. 4 Bel. 70']);
        expect(find('R4B56, 67 und 70')).toEqual([['Reg. 4 Bel. 56', 'R4B56'], ['Reg. 4 Bel. 67', '67'], ['Reg. 4 Bel. 70', '70']]);
    });

    it('pag. 3.1.4, .5, .7 und pag. 3.1.4, 5 und 7 f.', () => {
        expect(find('(pag. 3.1.4, .5, .7)')).toEqual([['pag. 3.1.4', 'pag. 3.1.4'], ['pag. 3.1.5', '.5'], ['pag. 3.1.7', '.7']]);
        expect(find('pag. 3.1.4, 5 und 7 f.').map(h => h[0])).toEqual(['pag. 3.1.4', 'pag. 3.1.5', 'pag. 3.1.7']);
        expect(find('pag. 3.1.4-6, .8-9').map(h => h[0])).toEqual(['pag. 3.1.4', 'pag. 3.1.8']);
    });

    it('kurze Nummern beziehen sich auf die letzte volle', () => {
        expect(find('pag. 10.1.3, 10.2.1, .4').map(h => h[0])).toEqual(['pag. 10.1.3', 'pag. 10.2.1', 'pag. 10.2.4']);
    });

    it('Zusätze unterbrechen die Aufzählung nicht: «ff.», «Ziff.», «S.», «Z.»', () => {
        expect(find('(Reg. 12 Bel. 56 ff., Bel. 94, Bel. 106 ff.)').map(h => h[0])).toEqual(['Reg. 12 Bel. 56', 'Reg. 12 Bel. 94', 'Reg. 12 Bel. 106']);
        expect(find('(pag. 3.1.4 ff., .7, 10.2.1 S. 3, 10.2.4)').map(h => h[0])).toEqual(['pag. 3.1.4', 'pag. 3.1.7', 'pag. 10.2.1', 'pag. 10.2.4']);
        expect(find('R4B5 f., 7').map(h => h[0])).toEqual(['Reg. 4 Bel. 5', 'Reg. 4 Bel. 7']);
    });

    it('nach «Ziff. 8» oder «S. 3» ist eine blosse Zahl kein Beleg', () => {
        expect(find('(Reg. 4 Bel. 5 Ziff. 8, 9, Bel. 12)').map(h => h[0])).toEqual(['Reg. 4 Bel. 5', 'Reg. 4 Bel. 12']);
        expect(find('pag. 10.2.1 S. 3, 4').map(h => h[0])).toEqual(['pag. 10.2.1']);
    });

    it('keine falschen Treffer', () => {
        expect(find('pag. 10.1.7, 3 Personen waren dabei').map(h => h[0])).toEqual(['pag. 10.1.7']);
        expect(find('pag. 10.1.7, 12.3.2024').map(h => h[0])).toEqual(['pag. 10.1.7']);
        expect(find('Reg. 4 Bel. 5, 2 Zeugen').map(h => h[0])).toEqual(['Reg. 4 Bel. 5']);
    });
});
