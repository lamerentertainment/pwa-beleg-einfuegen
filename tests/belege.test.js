import { describe, expect, it } from 'vitest';
import { findStellen, segment, stellenStatus } from '../src/docx/belege.js';
import { buildIndex } from '../src/akten/belegstelle.js';

const labels = text => findStellen(text).map(h => [text.slice(h.start, h.end), h.beleg.label]);

describe('Belegstellen in Zirkulationsblättern', () => {
    it.each([
        ['(pag. 10.1.7 f.)', [['pag. 10.1.7 f.', 'pag. 10.1.7']]],
        ['(act. 3.1.4 ff.)', [['act. 3.1.4 ff.', 'pag. 3.1.4']]],
        ['(Bel. 3.1.4)', [['Bel. 3.1.4', 'pag. 3.1.4']]],
        ['(Reg. 4 Bel. 5 Ziff. 8; Reg. 4 Bel. 7)', [['Reg. 4 Bel. 5 Ziff. 8', 'Reg. 4 Bel. 5'], ['Reg. 4 Bel. 7', 'Reg. 4 Bel. 7']]],
        ['(pag. 10.1.3, 10.1.9 und 10.2.1)', [['pag. 10.1.3', 'pag. 10.1.3'], ['10.1.9', 'pag. 10.1.9'], ['10.2.1', 'pag. 10.2.1']]],
        ['(R4B9)', [['R4B9', 'Reg. 4 Bel. 9']]],
        ['(pag. 10.1.1–6)', [['pag. 10.1.1–6', 'pag. 10.1.1']]],
        ['(pag. 10.1.7 S. 3)', [['pag. 10.1.7 S. 3', 'pag. 10.1.7']]],
    ])('%s', (text, expected) => {
        expect(labels(text)).toEqual(expected);
    });

    it('lässt Daten, Erwägungen und BGE in Ruhe', () => {
        expect(findStellen('am 15.03.2025 (E. 2.1; BGE 134 IV 189 E. 1.1)')).toEqual([]);
    });
});

describe('segment', () => {
    // "(pa" | "g. 10.1." | "7 f.) und" – die Stelle läuft über drei Textstücke
    const runs = [['(pa', 'a'], ['g. 10.1.', 'b'], ['7 f.) und', 'c']];
    let at = 0;
    const paragraph = { runs: runs.map(([text, id]) => ({ text, id, start: at, end: (at += text.length) })) };
    const text = runs.map(r => r[0]).join('');

    it('fasst eine Stelle über mehrere Textstücke zu einer Gruppe', () => {
        const groups = segment(paragraph, findStellen(text));
        expect(groups.map(g => [g.hit, g.pieces.map(p => `${p.run.id}:${p.text}`)])).toEqual([
            [null, ['a:(']],
            [0, ['a:pa', 'b:g. 10.1.', 'c:7 f.']],
            [null, ['c:) und']],
        ]);
    });

    it('lässt einen Absatz ohne Stelle unverändert', () => {
        expect(segment(paragraph, []).map(g => g.pieces[0].text)).toEqual(['(pa', 'g. 10.1.', '7 f.) und']);
    });
});

describe('stellenStatus', () => {
    const index = buildIndex([{ path: 'pag_10_1_1-12.pdf' }, { path: 'R4.pdf' }]);
    const beleg = text => findStellen(text)[0].beleg;

    it('prüft gegen die Akte', () => {
        expect(stellenStatus(index, beleg('pag. 10.1.7'))).toBe('ok');
        expect(stellenStatus(index, beleg('pag. 10.1.30'))).toBe('fehlt');
        expect(stellenStatus(index, beleg('Reg. 4 Bel. 9'))).toBe('ok');
        expect(stellenStatus(null, beleg('pag. 10.1.7'))).toBe('unbekannt');
    });
});
