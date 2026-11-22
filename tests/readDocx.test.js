import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DocxError, parseDocxParts, readDocx, textDocument } from '../src/docx/readDocx.js';
import { parseXml } from '../src/docx/xml.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const doc = body => `<?xml version="1.0"?><w:document ${NS}><w:body>${body}</w:body></w:document>`;
const parse = (body, parts = {}) => parseDocxParts({ document: doc(body), ...parts });

describe('XML', () => {
    it('liest Elemente, Attribute, Text und Entitäten', () => {
        const root = parseXml('<?xml version="1.0"?><!-- x --><a k="1 &amp; 2" j=\'>\'><b>x &lt; y &#228;&#xE4;</b><c/></a>');
        expect(root.attrs).toEqual({ k: '1 & 2', j: '>' });
        expect(root.children[0].children).toEqual(['x < y ää']);
        expect(root.children[1].name).toBe('c');
    });

    it('behält Leerzeichen in w:t', () => {
        const root = parseXml(`<w:p ${NS}><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>`);
        expect(root.children[0].children[0].children).toEqual([' ']);
    });

    it('meldet kaputtes XML', () => {
        expect(() => parseXml('<a><b></a>')).toThrow();
    });
});

describe('Absätze', () => {
    it('setzt zerstückelten Text zusammen und merkt sich die Textstücke', () => {
        const d = parse('<w:p><w:r><w:t>(pa</w:t></w:r><w:proofErr w:type="spellStart"/><w:r><w:t>g. 10.1.</w:t></w:r>'
            + '<w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>7)</w:t></w:r></w:p>');
        const [p] = d.paragraphs;
        expect(p.text).toBe('(pag. 10.1.7)');
        expect(p.runs.map(r => [r.text, r.start, r.end, r.src])).toEqual([['(pa', 0, 3, 0], ['g. 10.1.', 3, 11, 1], ['7)', 11, 13, 2]]);
        expect(p.runs[2].fmt.color).toBe('#0070c0');
    });

    it('zeigt Feldergebnisse, nicht Feldanweisungen', () => {
        const d = parse('<w:p><w:r><w:t xml:space="preserve">E. </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r>'
            + '<w:r><w:instrText> REF _Ref1 \\r </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
            + '<w:r><w:t>2.1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>');
        expect(d.paragraphs[0].text).toBe('E. 2.1');
    });

    it('nimmt Änderungen an: eingefügt ja, gelöscht nein; versteckter Text fehlt', () => {
        const d = parse('<w:p><w:r><w:t xml:space="preserve">a </w:t></w:r><w:ins><w:r><w:t>neu</w:t></w:r></w:ins>'
            + '<w:del><w:r><w:delText>alt</w:delText></w:r></w:del><w:r><w:rPr><w:vanish/></w:rPr><w:t>weg</w:t></w:r></w:p>');
        expect(d.paragraphs[0].text).toBe('a neu');
    });

    it('liest Tabulator, Zeilenumbruch, Links und Inhaltssteuerelemente', () => {
        const d = parse('<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/></w:r>'
            + '<w:hyperlink r:id="rId5"><w:r><w:t>BGE</w:t></w:r></w:hyperlink>'
            + '<w:sdt><w:sdtContent><w:r><w:t>X</w:t></w:r></w:sdtContent></w:sdt></w:p>', {
            rels: '<Relationships><Relationship Id="rId5" Target="https://bger.li/1" TargetMode="External"/></Relationships>',
        });
        const [p] = d.paragraphs;
        expect(p.text).toBe('a\tb\nBGEX');
        expect(p.runs.find(r => r.text === 'BGE').href).toBe('https://bger.li/1');
    });

    it('erbt das Format aus Vorlagen, direkte Formatierung gewinnt', () => {
        const styles = `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:color w:val="333333"/></w:rPr></w:rPrDefault></w:docDefaults>`
            + '<w:style w:type="paragraph" w:default="1" w:styleId="S"><w:name w:val="Normal"/></w:style>'
            + '<w:style w:type="paragraph" w:styleId="F"><w:name w:val="Fett"/><w:basedOn w:val="S"/><w:rPr><w:b/></w:rPr></w:style></w:styles>';
        const d = parse('<w:p><w:pPr><w:pStyle w:val="F"/></w:pPr><w:r><w:t>a</w:t></w:r>'
            + '<w:r><w:rPr><w:b w:val="0"/><w:color w:val="auto"/></w:rPr><w:t>b</w:t></w:r></w:p>', { styles });
        const [a, b] = d.paragraphs[0].runs;
        expect(a.fmt).toMatchObject({ b: true, color: '#333333' });
        expect(b.fmt).toMatchObject({ b: false, color: 'auto' });
    });

    it('liest Tabellen mit verbundenen Zellen', () => {
        const tc = (t, pr = '') => `<w:tc><w:tcPr>${pr}</w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
        const d = parse(`<w:tbl><w:tr>${tc('a', '<w:gridSpan w:val="2"/>')}${tc('b', '<w:vMerge w:val="restart"/>')}</w:tr>`
            + `<w:tr>${tc('c')}${tc('d')}<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>`);
        const [table] = d.blocks;
        expect(table.rows.map(r => r.cells.map(c => [c.blocks[0].text, c.colSpan, c.rowSpan])))
            .toEqual([[['a', 2, 1], ['b', 1, 2]], [['c', 1, 1], ['d', 1, 1]]]);
    });
});

describe('Beispiel-Zirkulationsblatt', async () => {
    const file = new Blob([readFileSync(new URL('../public/beispiele/Zirkulationsblatt.docx', import.meta.url))]);
    const d = await readDocx(file);
    const texts = d.paragraphs.map(p => p.text);

    it('liest den Text samt zerstückelter Belegstelle', () => {
        expect(texts).toContain('Am 15. März 2025 kam es in der Wohnung der Privatklägerin zu einer tätlichen Auseinandersetzung (pag. 10.1.7 f.).');
        expect(texts.some(t => t.includes('(E. 1)'))).toBe(true);
    });

    it('nummeriert die Überschriften wie Word', () => {
        expect(d.headings.map(h => [h.level, h.number, h.text])).toEqual([
            [1, null, 'Zirkulationsblatt'],
            [1, 'I.', 'Sachverhalt'],
            [1, 'II.', 'Erwägungen'],
            [2, '1.', 'Beweiswürdigung'],
            [2, '2.', 'Rechtliche Würdigung'],
        ]);
    });

    it('behält die Schriftfarben der Personen', () => {
        const colors = new Set(d.paragraphs.flatMap(p => p.runs.map(r => r.fmt.color)).filter(Boolean));
        expect([...colors]).toEqual(expect.arrayContaining(['#0070c0', '#c00000', '#00b050']));
        const marked = d.paragraphs.find(p => p.text.startsWith('Einverstanden'));
        expect(marked.runs[0].fmt.bg).toBe('#ffff00');
    });

    it('zeigt den ganzen Funktionsumfang: Aufzählungen, Gesetzesartikel, Entscheide', async () => {
        const { findStellen } = await import('../src/docx/belege.js');
        const { findCitationHits } = await import('../src/zitate/citations.js');
        const belege = d.paragraphs.flatMap(p => findStellen(p.text).map(h => [p.text.slice(h.start, h.end), h.beleg.label]));
        expect(belege).toEqual(expect.arrayContaining([['Bel. 3', 'Reg. 4 Bel. 3'], ['6', 'Reg. 4 Bel. 6'], ['.3', 'pag. 3.1.3'], ['.5', 'pag. 3.1.5']]));
        const kinds = new Set(d.paragraphs.flatMap(p => findCitationHits(p.text).map(h => h.kind)));
        expect([...kinds].sort()).toEqual(['artikel', 'bge', 'entscheid']);
    });

    it('liest Fussnote und Tabelle', () => {
        const note = d.notes.get('footnote:1');
        expect(note.number).toBe(1);
        expect(note.blocks[0].text.trim()).toBe('Vgl. auch die Aussage der Mutter der Privatklägerin (pag. 10.2.3).');
        const ref = d.paragraphs.flatMap(p => p.runs).find(r => r.ref);
        expect(ref).toMatchObject({ text: '1', fmt: { va: 'sup' }, ref: { key: 'footnote:1' } });
        const table = d.blocks.find(b => b.type === 'table');
        expect(table.rows).toHaveLength(5);
        expect(table.rows[3].cells[2].blocks[0].text).toBe('pag. 10.1.7 ff.');
    });
});

describe('Fehler und eingefügter Text', () => {
    it('erkennt, wenn es keine .docx ist', async () => {
        await expect(readDocx(new Blob(['kein zip']))).rejects.toBeInstanceOf(DocxError);
    });

    it('macht aus eingefügtem Text Absätze', () => {
        const d = textDocument('\r\nErste Zeile (pag. 1.2.3)\r\n\r\nZweite\n\n');
        expect(d.paragraphs.map(p => p.text)).toEqual(['Erste Zeile (pag. 1.2.3)', '', 'Zweite']);
        expect(d.paragraphs[0].runs[0]).toMatchObject({ start: 0, end: 24 });
    });
});
