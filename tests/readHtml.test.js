// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { readHtml } from '../src/docx/readHtml.js';
import { findStellen } from '../src/docx/belege.js';

// So legt Word (Windows) einen kopierten Ausschnitt in die Zwischenablage (gekürzt)
const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset=utf-8>
<style>p.MsoNormal{margin:0cm;font-family:"Arial"}</style></head>
<body lang=DE-CH style='tab-interval:35.4pt'>
<!--StartFragment-->
<h1 style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>I.<span
style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>Sachverhalt</h1>
<p class=MsoNormal style='text-align:justify'>Der Beschuldigte bestritt den Vorwurf (pag.
10.1.7 f.).<a style='mso-footnote-id:ftn1' href="#_ftn1" name="_ftnref1" title=""><span
class=MsoFootnoteReference><span style='mso-special-character:footnote'><![if !supportFootnotes]><span
class=MsoFootnoteReference>[1]</span><![endif]></span></span></a> <span style='color:#0070C0'>GS: Siehe
aber Reg. 4 Bel. 5 Ziff. 8.</span> <span style='color:#C00000;background:yellow;mso-highlight:yellow'>RB:
einverstanden</span><o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<table class=MsoTableGrid border=1><tr><td colspan=2><p class=MsoNormal>act. 3.1.4 ff.</p></td></tr>
<tr><td><p class=MsoNormal>a</p></td><td><p class=MsoNormal>b</p></td></tr></table>
<p class=MsoListParagraph style='margin-left:36.0pt;text-indent:-18.0pt;mso-list:l1 level1 lfo2'><![if !supportLists]><span
style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;
</span></span></span><![endif]>Punkt eins</p>
<div style='mso-element:footnote-list'><![if !supportFootnotes]><br clear=all><hr align=left size=1 width="33%"><![endif]>
<div style='mso-element:footnote' id=ftn1><p class=MsoFootnoteText><a style='mso-footnote-id:ftn1'
href="#_ftnref1" name="_ftn1" title=""><span class=MsoFootnoteReference><span style='mso-special-character:footnote'><![if !supportFootnotes]><span
class=MsoFootnoteReference>[1]</span><![endif]></span></span></a> Vgl. pag. 10.2.3.</p></div></div>
<!--EndFragment-->
</body></html>`;

describe('readHtml (Word)', () => {
    const doc = readHtml(WORD);

    it('liest Überschrift mit Nummer', () => {
        expect(doc.headings).toEqual([{ id: doc.blocks[0].id, level: 1, number: 'I.', text: 'Sachverhalt' }]);
    });

    it('setzt Text über Zeilenumbrüche zusammen und behält Farben', () => {
        const p = doc.blocks[1];
        expect(p.align).toBe('both');
        expect(p.text).toBe('Der Beschuldigte bestritt den Vorwurf (pag. 10.1.7 f.).1 GS: Siehe aber Reg. 4 Bel. 5 Ziff. 8. RB: einverstanden');
        const gs = p.runs.find(r => r.text.startsWith('GS'));
        expect(gs.fmt.color).toBe('#0070C0');
        const rb = p.runs.find(r => r.text.startsWith('RB'));
        expect(rb.fmt).toMatchObject({ color: '#C00000', bg: 'yellow' });
        for (const r of p.runs) expect(p.text.slice(r.start, r.end)).toBe(r.text);
        expect(findStellen(p.text).map(h => h.beleg.label)).toEqual(['pag. 10.1.7', 'Reg. 4 Bel. 5']);
    });

    it('liest Fussnoten mit Verweis', () => {
        const ref = doc.blocks[1].runs.find(r => r.ref);
        expect(ref).toMatchObject({ text: '1', ref: { kind: 'footnote', key: 'footnote:1', number: 1 } });
        const note = doc.notes.get('footnote:1');
        expect(note.blocks[0].text).toBe('Vgl. pag. 10.2.3.');
        expect(note.blocks[0].note.key).toBe('footnote:1');
        // nicht zusätzlich im Fliesstext
        expect(doc.paragraphs.filter(p => !p.note).some(p => p.text.includes('10.2.3'))).toBe(false);
    });

    it('liest Tabellen und Listen', () => {
        const table = doc.blocks.find(b => b.type === 'table');
        expect(table.rows[0].cells[0]).toMatchObject({ colSpan: 2 });
        expect(table.rows[0].cells[0].blocks[0].text).toBe('act. 3.1.4 ff.');
        expect(table.rows[1].cells.map(c => c.blocks[0].text)).toEqual(['a', 'b']);
        const item = doc.blocks.find(b => b.text === 'Punkt eins');
        expect(item.number).toBe('·');
        expect(item.indent).toBe(720);
    });

    it('lässt Stile, Kommentare und leere Ränder weg', () => {
        expect(doc.paragraphs.some(p => p.text.includes('MsoNormal'))).toBe(false);
        expect(doc.blocks.at(-1).type).toBe('p');
        expect(doc.blocks.at(-1).text).toBe('Punkt eins');
    });
});

describe('readHtml (andere Quellen)', () => {
    it('Google Docs: Fussnoten über #ftnt', () => {
        const doc = readHtml(`<body><p>Text<sup><a href="#ftnt1" id="ftnt_ref1">[1]</a></sup> weiter</p>
<hr><div><p><a href="#ftnt_ref1" id="ftnt1">[1]</a>&nbsp;act. 5.1.2</p></div></body>`);
        expect(doc.blocks.map(b => b.text)).toEqual(['Text1 weiter']);
        expect(doc.notes.get('footnote:1').blocks[0].text).toBe('act. 5.1.2');
    });

    it('Chrome: Fussnoten-Verweise als ganze Adresse', () => {
        const doc = readHtml(`<p>Text<a href="http://localhost/#_ftn1" name="_ftnref1">[1]</a></p>
<div style="mso-element:footnote" id="ftn1"><p><a href="file:///C:/Akten/Blatt.docx#_ftnref1" name="_ftn1">[1]</a> R2B205</p></div>`);
        expect(doc.blocks.map(b => b.text)).toEqual(['Text1']);
        expect(doc.notes.get('footnote:1').blocks[0].text).toBe('R2B205');
    });

    it('Listen, fett, kursiv, Links', () => {
        const doc = readHtml('<ol start="3"><li><b>fett</b> und <i>kursiv</i></li><li><a href="https://bger.ch">BGer</a></li></ol><ul><li>x</li></ul>');
        expect(doc.blocks.map(b => [b.number, b.text])).toEqual([['3.', 'fett und kursiv'], ['4.', 'BGer'], ['•', 'x']]);
        expect(doc.blocks[0].runs[0].fmt).toEqual({ b: true });
        expect(doc.blocks[1].runs[0].href).toBe('https://bger.ch');
    });

    it('Zeilenumbrüche und Text ohne Absätze', () => {
        const doc = readHtml('vorne<br>hinten (R3B4)');
        expect(doc.blocks[0].text).toBe('vorne\nhinten (R3B4)');
        expect(doc.blocks[0].runs).toHaveLength(1);
    });
});
