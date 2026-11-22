import { describe, expect, it } from 'vitest';
import { joinLines, pageLines, pdfDocumentFromLines } from '../src/docx/readPdf.js';

const item = (str, x, y, size = 10) => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.5, height: size });

describe('readPdf', () => {
    it('setzt Zeilen aus Textstücken zusammen', () => {
        expect(pageLines([item('pag. 10.1.7', 120, 700), item('Bestritten', 50, 700.5), item('Titel', 50, 740, 16)]).map(l => [l.text, l.size]))
            .toEqual([['Titel', 16], ['Bestritten pag. 10.1.7', 10]]);
    });

    it('fügt Worttrennungen und Bereiche zusammen', () => {
        expect(joinLines('Der Beschul-', 'digte bestritt')).toBe('Der Beschuldigte bestritt');
        expect(joinLines('(pag. 10.1.7-', '12)')).toBe('(pag. 10.1.7-12)');
        expect(joinLines('Die Straf-', 'Anzeige')).toBe('Die Straf-Anzeige'); // Grossbuchstabe: Bindestrich bleibt
        expect(joinLines('Satz.', 'Neuer')).toBe('Satz. Neuer');
    });

    it('bildet Absätze, Überschriften und Seitenvermerke', () => {
        const line = (text, y, size = 10) => ({ text, y, size });
        const doc = pdfDocumentFromLines([
            [line('Erwägungen', 780, 16), line('Der Beschuldigte bestritt den', 740), line('Vorwurf (pag. 10.1.7 f.).', 728),
                line('Die Privatklägerin schilderte', 700), line('es konstant.', 688)],
            [line('Fortsetzung (R4B5).', 780)],
        ]);
        expect(doc.paragraphs.map(p => [p.level, p.text])).toEqual([
            [1, 'Erwägungen'],
            [0, 'Der Beschuldigte bestritt den Vorwurf (pag. 10.1.7 f.).'],
            [0, 'Die Privatklägerin schilderte es konstant.'],
            [0, 'Seite 2'],
            [0, 'Fortsetzung (R4B5).'],
        ]);
        expect(doc.headings).toEqual([{ id: doc.paragraphs[0].id, level: 1, number: null, text: 'Erwägungen' }]);
        const p = doc.paragraphs[1];
        expect(p.runs).toEqual([{ text: p.text, start: 0, end: p.text.length, fmt: {}, src: 0 }]);
    });

    it('nimmt hochgestellte Fussnotenzeichen in ihre Zeile', () => {
        const lines = pageLines([item('(Reg. 4', 300, 713), item('Bel. 7). Glaubhaft.', 50, 700), item('1', 160, 704, 6)]);
        expect(lines.map(l => l.text)).toEqual(['(Reg. 4', 'Bel. 7). Glaubhaft. 1']);
    });

    it('erkennt nummerierte Überschriften ohne grössere Schrift', async () => {
        const { outlineLevel } = await import('../src/docx/readPdf.js');
        expect(['II. Erwägungen', '1. Beweiswürdigung', '2.3 Strafzumessung', 'A. Prozessgeschichte'].map(outlineLevel)).toEqual([1, 2, 3, 1]);
        expect(['15.03.2025 Beschuldigter (polizeilich)', '1. Der Beschuldigte ist schuldig.', 'Erwägungen'].map(outlineLevel)).toEqual([0, 0, 0]);
    });
});
