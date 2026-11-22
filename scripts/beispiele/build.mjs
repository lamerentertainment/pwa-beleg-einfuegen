#!/usr/bin/env node
/**
 * Erzeugt die Beispiele in public/beispiele/:
 * - Zirkulationsblatt.docx: ein erfundenes Zirkulationsblatt so, wie Word es schreibt – Text
 *   mitten in Belegstellen in Textstücke zerlegt, Rechtschreibmarken dazwischen, Schriftfarben
 *   verschiedener Personen, nummerierte Erwägungen über Formatvorlagen, Fussnote, Tabelle, Feld,
 *   Link. Alle Namen und Vorgänge sind erfunden.
 * - akte/*.pdf: die passende Beispielakte, eine Seite je Beleg, mit der Belegstelle als Aufschrift.
 *
 * Aufruf: node scripts/beispiele/build.mjs (das Ergebnis wird eingecheckt; die Tests lesen es).
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeZip } from '../../src/docx/zipWriter.js';

const root = join(import.meta.dirname, '../..');
const out = join(root, 'public/beispiele');

// --- Word-Datei ------------------------------------------------------------------------------

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const COLORS = { gs: '0070C0', rb: 'C00000', rc: '00B050' };

/** Textstück; `o`: {b, i, color, hl, sup} */
function r(text, o = {}) {
    const props = [
        o.b && '<w:b/>',
        o.i && '<w:i/>',
        o.color && `<w:color w:val="${COLORS[o.color] ?? o.color}"/>`,
        o.hl && `<w:highlight w:val="${o.hl}"/>`,
    ].filter(Boolean).join('');
    const rPr = props ? `<w:rPr>${props}</w:rPr>` : '';
    return `<w:r w:rsidR="00A1B2C3">${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}
const proof = '<w:proofErr w:type="spellStart"/>';
const proofEnd = '<w:proofErr w:type="spellEnd"/>';
const bookmark = (id, name) => `<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`;

function p(content, { style, jc } = {}) {
    const pPr = [style && `<w:pStyle w:val="${style}"/>`, jc && `<w:jc w:val="${jc}"/>`].filter(Boolean).join('');
    return `<w:p w:rsidR="00A1B2C3" w:rsidRDefault="00A1B2C3">${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${content}</w:p>`;
}

const footnoteRef = id => `<w:r><w:rPr><w:rStyle w:val="Funotenzeichen"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`;

// Querverweis als Feld: Word speichert Anweisung und zuletzt angezeigtes Ergebnis
const refField = (bookmarkName, result) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
    + `<w:r><w:instrText xml:space="preserve"> REF ${bookmarkName} \\r \\h </w:instrText></w:r>`
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
    + `<w:r><w:t>${result}</w:t></w:r>`
    + '<w:r><w:fldChar w:fldCharType="end"/></w:r>';

function cell(content, { width = 3000, header = false } = {}) {
    return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${p(header ? r(content, { b: true }) : content)}</w:tc>`;
}

const tableRows = [
    ['Datum', 'Person', 'Fundstelle'],
    ['15.03.2025', 'Beschuldigter (polizeilich)', r('pag. 10.1.1–6')],
    ['16.03.2025', 'Privatklägerin (polizeilich)', r('Reg. 4 Bel. 1 ff.')],
    ['02.05.2025', 'Beschuldigter (Staatsanwaltschaft)', r('pag. ') + r('10.1.7', { color: 'gs' }) + r(' ff.')],
    ['09.05.2025', 'Zeuge D.', r('pag. 10.2.1–3')],
];
const table = '<w:tbl><w:tblPr><w:tblStyle w:val="Tabellenraster"/><w:tblW w:w="9000" w:type="dxa"/></w:tblPr>'
    + '<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="4000"/><w:gridCol w:w="3000"/></w:tblGrid>'
    + tableRows.map((row, i) => `<w:tr>${row.map((c, j) => cell(i === 0 || j < 2 ? (i === 0 ? c : r(c)) : c, {
        width: [2000, 4000, 3000][j], header: i === 0,
    })).join('')}</w:tr>`).join('')
    + '</w:tbl>';

const body = [
    p(r('Zirkulationsblatt', { b: true }), { style: 'Titel' }),
    p(r('Strafsache ST.2026.999 – Urteilsentwurf der Referentin vom 10. November 2026')),
    p(r('Farben: Referentin schwarz, ') + r('Gerichtsschreiber blau', { color: 'gs' }) + r(', ')
        + r('Richter B. rot', { color: 'rb' }) + r(', ') + r('Richterin C. grün', { color: 'rc' }) + r('.')),

    p(r('Sachverhalt'), { style: 'berschrift1' }),
    p(r('Am 15. März 2025 kam es in der Wohnung der Privatklägerin zu einer tätlichen Auseinandersetzung (')
        + r('pa') + proof + r('g. 10.1.') + proofEnd + r('7 f.).'), { jc: 'both' }),
    p(r('Der Beschuldigte bestritt den Vorwurf in allen Einvernahmen (pag. 10.1.3, 10.1.9 und 10.2.1). '
        + 'Er gab an, die Privatklägerin nur weggestossen zu haben (Bel. 10.1.4).'), { jc: 'both' }),
    // Aufzählungen: kurze Nummern beziehen sich auf die volle davor
    p(r('Die Privatklägerin schilderte den Vorfall bei der Polizei und vor der Staatsanwaltschaft (Reg. 4 Bel. 2, Bel. 3, 6). '
        + 'Der Arztbericht hält Prellungen am Oberarm und am Rücken fest (pag. 3.1.2, .3 und .5).'), { jc: 'both' }),
    table,

    p(r('Erwägungen'), { style: 'berschrift1' }),
    p(bookmark(1, '_Ref200000001') + r('Beweiswürdigung'), { style: 'berschrift2' }),
    p(r('Die Privatklägerin schilderte den Ablauf konstant und detailliert (Reg. 4 Bel. 5 Ziff. 8; '
        + 'Reg. 4 Bel. 7). Ihre Aussagen sind glaubhaft.') + footnoteRef(1), { jc: 'both' }),
    p(r('Gemäss Arztbericht erlitt sie Prellungen am linken Oberarm (act. 3.1.4 ff.).') + r(' Die Fotodokumentation '
        + 'bestätigt dies (R4B9).', { color: 'gs' }), { jc: 'both' }),
    p(r('→ RB: Hier noch auf die Aussagen des Zeugen D. eingehen (pag. 10.2.2).', { color: 'rb' })),
    p(r('Einverstanden; Datum der ersten Einvernahme prüfen (15.03.2025 oder 16.03.2025?).', { color: 'rc', hl: 'yellow' })),
    p(r('Rechtliche Würdigung'), { style: 'berschrift2' }),
    p(r('Gestützt auf die Beweiswürdigung (E. ') + refField('_Ref200000001', '1') + r(') ist der Tatbestand der '
        + 'einfachen Körperverletzung nach Art. 123 Ziff. 1 Abs. 1 StGB erfüllt. Zur Abgrenzung von den Tätlichkeiten '
        + '(Art. 126 StGB) siehe ')
        + '<w:hyperlink r:id="rId10" w:history="1">' + r('BGE 134 IV 189', { color: '0563C1' }) + '</w:hyperlink>'
        + r(' E. 1.1 ff.; zum Ermessen des Sachgerichts bei dieser Abgrenzung die Urteile 6B_966/2018 vom '
        + '10. Januar 2019 und 6B_6/2025 vom 23. April 2025.'), { jc: 'both' }),
    p(r('Bei der Strafzumessung sind Art. 47 und Art. 49 Abs. 1 StGB zu beachten; der Beschuldigte ist nicht '
        + 'vorbestraft (pag. 10.1.11 f.).'), { jc: 'both' }),
    p(r('→ RC: Unschuldsvermutung nach Art. 10 Abs. 3 StPO und Art. 32 Abs. 1 BV ausdrücklich ansprechen? '
        + 'Siehe auch Urteil 6B_6/2025.', { color: 'rc' })),
    p(r('Die Belege ausserhalb der Akte sind zu prüfen: pag. 10.1.30 gibt es nicht (Einvernahme hat 12 Seiten).',
        { color: 'gs' })),
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1134" w:left="1417"/></w:sectPr>`,
].join('');

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${NS}><w:body>${body}</w:body></w:document>`;

const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/><w:lang w:val="de-CH"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Titel"><w:name w:val="Title"/><w:basedOn w:val="Standard"/><w:rPr><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/><w:basedOn w:val="Standard"/><w:next w:val="Standard"/><w:pPr><w:keepNext/><w:numPr><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="berschrift2"><w:name w:val="heading 2"/><w:basedOn w:val="berschrift1"/><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="character" w:default="1" w:styleId="Absatz-Standardschriftart"><w:name w:val="Default Paragraph Font"/></w:style>
<w:style w:type="character" w:styleId="Funotenzeichen"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Funotentext"><w:name w:val="footnote text"/><w:basedOn w:val="Standard"/><w:rPr><w:sz w:val="18"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="Tabellenraster"><w:name w:val="Table Grid"/></w:style>
</w:styles>`;

const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>
<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:pStyle w:val="berschrift1"/><w:lvlText w:val="%1."/></w:lvl>
<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="berschrift2"/><w:lvlText w:val="%2."/></w:lvl>
</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;

const footnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes ${NS}>
<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>
<w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="Funotentext"/></w:pPr><w:r><w:rPr><w:rStyle w:val="Funotenzeichen"/></w:rPr><w:footnoteRef/></w:r>${r(' Vgl. auch die Aussage der Mutter der Privatklägerin (pag. 10.2.3).')}</w:p></w:footnote>
</w:footnotes>`;

const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
</Types>`;

const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://bger.li/134-IV-189" TargetMode="External"/>
</Relationships>`;

// --- PDF der Beispielakte --------------------------------------------------------------------

// Text in WinAnsi für die Standardschrift Helvetica (Umlaute als Oktal-Escape)
const WIN_ANSI = { '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '…': 0x85, '«': 0xab, '»': 0xbb };
const pdfText = s => [...s].map(c => {
    const code = WIN_ANSI[c] ?? c.charCodeAt(0);
    if (c === '(' || c === ')' || c === '\\') return `\\${c}`;
    return code < 128 ? c : `\\${(code & 0xff).toString(8).padStart(3, '0')}`;
}).join('');

function pdf(pages) {
    const objects = [];
    const add = body => objects.push(body) && objects.length;
    const catalog = add(null);
    const pagesId = add(null);
    const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const kids = pages.map(({ title, lines, items }) => {
        const text = items
            // frei gesetzter Text: [x, y, Grösse, Text]
            ? items.map(([x, y, size, t]) => `BT /F1 ${size} Tf ${x} ${y} Td (${pdfText(t)}) Tj ET`).join('\n')
            : [`BT /F1 28 Tf 72 740 Td (${pdfText(title)}) Tj ET`,
                ...lines.map((line, i) => `BT /F1 13 Tf 72 ${690 - i * 22} Td (${pdfText(line)}) Tj ET`)].join('\n');
        const content = add(`<< /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}\nendstream`);
        return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`);
    });
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const offsets = objects.map((body, i) => {
        const at = Buffer.byteLength(out, 'latin1');
        out += `${i + 1} 0 obj\n${body}\nendobj\n`;
        return at;
    });
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
}

const page = (title, ...lines) => ({ title, lines: [...lines, '', 'Beispielakte – alle Angaben erfunden.'] });
const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i + 1));

// Aktenverzeichnis wie bei der Staatsanwaltschaft: Spalten Aktenstelle | Datum | Beschreibung,
// Register und Gruppen als Zwischentitel, lange Beschreibungen umbrochen (erfunden)
const VERZEICHNIS = [
    ['Akten-Nr. ST 25 999 / Beispiel', 'Seite 1'],
    ['AKTEN-VERZEICHNIS'],
    ['', '20.06.2025'],
    ['Register 1 Anklage (siehe separater Ordner)'],
    ['1.1'],
    ['Register 3 Gutachten'],
    ['3.1', '', 'Spital Beispielstadt'],
    ['3.1.1-6', '17.03.2025', 'Arztbericht Spital betr. Untersuchung der Privatklägerin'],
    ['Register 4 Akten betreffend Privatklägerschaft (siehe R4)'],
    ['4.1'],
    ['Register 5 Reserve'],
    ['5.1'],
    ['Register 10 Einvernahmen STA / durch die STA delegierte EV /'],
    ['', '', 'schriftliche Berichte nach Art. 145 StPO'],
    ['10.1', '', 'Beschuldigter A.'],
    ['10.1.1-6', '15.03.2025', 'Polizeiliche Einvernahme mit A. als beschuldigte Person, Ziff. 1 – 48'],
    ['10.1.7-12', '02.05.2025', 'Einvernahme Staatsanwaltschaft mit A. als beschuldigte Person,'],
    ['', '', 'Ziff. 1 – 65'],
    ['10.2', '', 'Zeuge D.'],
    ['10.2.1-3', '09.05.2025', 'Einvernahme Staatsanwaltschaft mit D. als Zeuge'],
    ['10.3', '', 'Zeugin E.'],
    ['10.3.1-4', '12.05.2025', 'Einvernahme Staatsanwaltschaft mit E. als Zeugin (fehlt in der Beispielakte)'],
    ['10.3.4a', '', 'Lesebestätigung'],
];
const verzeichnisPage = {
    items: VERZEICHNIS.flatMap((cols, i) => {
        const y = 790 - i * 17;
        if (cols.length === 2 && cols[0].startsWith('Akten-Nr.')) return [[50, y, 9, cols[0]], [500, y, 9, cols[1]]];
        if (cols.length === 1 && /^(Register|AKTEN)/.test(cols[0])) return [[50, y, cols[0].startsWith('AKTEN') ? 14 : 11, cols[0]]];
        return cols.map((t, c) => [[50, 140, 215][c], y, 9, t]).filter(it => it[3]);
    }),
};

const AKTE = {
    'Aktenverzeichnis.pdf': [verzeichnisPage],
    '10_Einvernahmen/pag_10_1_1-12 Einvernahmen Beschuldigter.pdf': range(12, n => page(`pag. 10.1.${n}`,
        n <= 6 ? 'Polizeiliche Einvernahme des Beschuldigten, 15.03.2025' : 'Einvernahme Staatsanwaltschaft, 02.05.2025',
        `Seite ${n <= 6 ? n : n - 6}`)),
    '10_Einvernahmen/pag_10_2_1-3 Zeuge.pdf': range(3, n => page(`pag. 10.2.${n}`, 'Einvernahme Zeuge D., 09.05.2025')),
    '03_Gutachten/pag_3_1_1-6 Arztbericht.pdf': range(6, n => page(`pag. 3.1.${n}`, 'Arztbericht Spital, 17.03.2025')),
    'R4.pdf': range(10, n => page(`Reg. 4 Bel. ${n}`, n <= 8 ? 'Einvernahme der Privatklägerin, 16.03.2025' : 'Fotodokumentation Polizei')),
    'Notizen Referentin.pdf': [page('Notizen', 'Folgt keinem Aktenschema – wird nicht gefunden.')],
};

// --- Schreiben -------------------------------------------------------------------------------

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const docx = await writeZip([
    { path: '[Content_Types].xml', data: contentTypes },
    { path: '_rels/.rels', data: rootRels },
    { path: 'word/document.xml', data: documentXml },
    { path: 'word/_rels/document.xml.rels', data: documentRels },
    { path: 'word/styles.xml', data: stylesXml },
    { path: 'word/numbering.xml', data: numberingXml },
    { path: 'word/footnotes.xml', data: footnotesXml },
]);
await writeFile(join(out, 'Zirkulationsblatt.docx'), docx);

for (const [path, pages] of Object.entries(AKTE)) {
    const file = join(out, 'akte', path);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, pdf(pages));
}
await writeFile(join(out, 'akte/index.json'), `${JSON.stringify(Object.keys(AKTE), null, 2)}\n`);
console.log(`Beispiele: Zirkulationsblatt.docx (${docx.length} Bytes), ${Object.keys(AKTE).length} PDF → public/beispiele/`);
