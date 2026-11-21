// Liest eine Word-Datei (.docx) in ein einfaches Modell für die Leseansicht.
//
// Warum kein fertiger Umwandler (mammoth o. ä.): Jede Stelle im Text muss ihrer Herkunft im
// Original zugeordnet bleiben (Absatz, Textstück, Position), damit später Ausschnitte gezeigt und
// Links in eine neue Word-Fassung eingefügt werden können. Word zerlegt Text oft mitten in einer
// Belegstelle in mehrere Textstücke («pa» | «g. 10.1.» | «7»); deshalb wird pro Absatz der ganze
// Text zusammengesetzt und jedes Textstück mit seinen Positionen darin festgehalten.
//
// Modell:
//   Doc       {blocks: Block[], notes: Map<"footnote:2", Note>, headings, paragraphs, warnings}
//   Block     Paragraph | {type: 'table', rows: [{cells: [{blocks, colSpan, rowSpan}]}]}
//   Paragraph {type: 'p', id, level, number, align, indent, firstLine, text, runs, note?}
//   Run       {text, start, end, fmt, ref?, href?, src}   src = Nummer des w:r im Absatz
//   Note      {kind, id, number, blocks}

import { extractZipEntry, readZipDirectory, ZipError } from '../akten/zipReader.js';
import { child, elements, parseXml, textOf } from './xml.js';
import { parsePPr, parseRPr, readStyles } from './styles.js';
import { createNumbering } from './numbering.js';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

export class DocxError extends Error {
    constructor(message) {
        super(message);
        this.name = 'DocxError';
    }
}

// Elemente in einem Absatz, deren Inhalt einfach durchlaufen wird
const TRANSPARENT = new Set([
    'w:hyperlink', 'w:smartTag', 'w:customXml', 'w:ins', 'w:moveTo', 'w:fldSimple', 'w:dir', 'w:bdo', 'w:sdtContent',
]);
// Gelöschter Text (Änderungsverfolgung), Eigenschaften, Marken: weglassen
const SKIPPED = new Set(['w:del', 'w:moveFrom', 'w:pPr', 'w:sdtPr', 'w:sdtEndPr', 'mc:AlternateContent']);

/**
 * Baut das Modell aus den bereits gelesenen Teilen (ohne ZIP, für Tests).
 * @param {{document: string, styles?: string, numbering?: string, footnotes?: string,
 *   endnotes?: string, rels?: string}} parts XML-Texte
 */
export function parseDocxParts(parts) {
    const xml = s => (s ? parseXml(s) : null);
    const styles = readStyles(xml(parts.styles));
    const numbering = createNumbering(xml(parts.numbering), id => styles.paragraphProps(id));
    const links = new Map();
    for (const rel of elements(xml(parts.rels))) {
        if (rel.attrs.TargetMode === 'External') links.set(rel.attrs.Id, rel.attrs.Target);
    }

    const warnings = new Set();
    const paragraphs = [];
    const noteNumbers = new Map(); // "footnote:2" → laufende Nummer
    const counter = { footnote: 0, endnote: 0 };

    function readParagraph(p, id, note = null) {
        const own = parsePPr(child(p, 'w:pPr'));
        const props = { ...styles.paragraphProps(own.style), ...own };
        const styleId = own.style ?? styles.defaultParagraph;
        const runs = [];
        let text = '';
        let src = 0;
        // Felder (Seitenzahl, Querverweis …): nur das Ergebnis zählt, nicht die Feldanweisung
        const fields = [];
        const inInstruction = () => fields.length > 0 && fields.at(-1) === 'instr';

        function addRun(r, href) {
            const index = src++;
            const rPr = parseRPr(child(r, 'w:rPr'));
            const fmt = { ...styles.runBase(styleId, rPr.style), ...rPr };
            delete fmt.style;
            if (fmt.hidden) return;
            let piece = '';
            let ref = null;
            for (const c of elements(r)) {
                switch (c.name) {
                    case 'w:fldChar': {
                        const type = c.attrs['w:fldCharType'];
                        if (type === 'begin') fields.push('instr');
                        else if (type === 'separate' && fields.length) fields[fields.length - 1] = 'result';
                        else if (type === 'end') fields.pop();
                        break;
                    }
                    case 'w:t':
                        if (!inInstruction()) piece += textOf(c);
                        break;
                    case 'w:tab':
                    case 'w:ptab':
                        if (!inInstruction()) piece += '\t';
                        break;
                    case 'w:br':
                    case 'w:cr':
                        if (!inInstruction()) piece += '\n';
                        break;
                    case 'w:noBreakHyphen':
                        piece += '‑';
                        break;
                    case 'w:sym': {
                        const code = parseInt(c.attrs['w:char'] ?? '', 16);
                        if (Number.isFinite(code)) piece += String.fromCharCode(code >= 0xf000 ? code - 0xf000 : code);
                        break;
                    }
                    case 'w:footnoteReference':
                    case 'w:endnoteReference': {
                        const kind = c.name === 'w:footnoteReference' ? 'footnote' : 'endnote';
                        const key = `${kind}:${c.attrs['w:id']}`;
                        if (!noteNumbers.has(key)) noteNumbers.set(key, ++counter[kind]);
                        ref = { kind, id: c.attrs['w:id'], key, number: noteNumbers.get(key) };
                        piece += kind === 'footnote' ? String(ref.number) : romanLower(ref.number);
                        break;
                    }
                    case 'w:drawing':
                    case 'w:pict':
                    case 'w:object':
                        warnings.add('Bilder und Grafiken werden nicht angezeigt.');
                        break;
                    default:
                }
            }
            if (!piece) return;
            const run = { text: piece, start: text.length, end: text.length + piece.length, fmt, src: index };
            if (ref) run.ref = ref;
            if (href) run.href = href;
            runs.push(run);
            text += piece;
        }

        function walk(node, href) {
            for (const c of elements(node)) {
                if (c.name === 'w:r') addRun(c, href);
                else if (c.name === 'w:hyperlink') walk(c, links.get(c.attrs['r:id']) ?? (c.attrs['w:anchor'] ? null : href));
                else if (c.name === 'w:sdt') walk(child(c, 'w:sdtContent'), href);
                else if (TRANSPARENT.has(c.name) && !SKIPPED.has(c.name)) walk(c, href);
            }
        }
        walk(p, null);

        let number = null;
        if (props.numPr?.numId) {
            const ilvl = own.numPr?.ilvl ?? props.numPr.ilvl ?? numbering.levelForStyle(props.numPr.numId, styleId);
            number = numbering.next(props.numPr.numId, ilvl);
        }
        const paragraph = {
            type: 'p',
            id,
            level: styles.headingLevel(own.style, props),
            style: styles.name(styleId),
            number,
            align: props.align ?? null,
            indent: props.indent ?? 0,
            firstLine: props.firstLine ?? 0,
            text,
            runs,
        };
        if (note) paragraph.note = note;
        paragraphs.push(paragraph);
        return paragraph;
    }

    function readTable(tbl, prefix, note) {
        const rows = [];
        const open = new Map(); // Spalte → Zelle, die nach unten weiterläuft (w:vMerge)
        for (const tr of elements(tbl)) {
            if (tr.name !== 'w:tr') continue;
            const cells = [];
            let col = 0;
            for (const tc of elements(tr)) {
                if (tc.name !== 'w:tc') continue;
                const tcPr = child(tc, 'w:tcPr');
                const colSpan = Number(child(tcPr, 'w:gridSpan')?.attrs['w:val'] ?? 1) || 1;
                const vMerge = child(tcPr, 'w:vMerge');
                if (vMerge && vMerge.attrs['w:val'] !== 'restart' && open.has(col)) {
                    open.get(col).rowSpan++;
                } else {
                    const cell = { blocks: readBlocks(tc, prefix, note), colSpan, rowSpan: 1 };
                    cells.push(cell);
                    if (vMerge) open.set(col, cell);
                    else open.delete(col);
                }
                col += colSpan;
            }
            rows.push({ cells });
        }
        return { type: 'table', rows };
    }

    function readBlocks(container, prefix, note = null) {
        const blocks = [];
        for (const c of elements(container)) {
            if (c.name === 'w:p') blocks.push(readParagraph(c, `${prefix}${paragraphs.length + 1}`, note));
            else if (c.name === 'w:tbl') blocks.push(readTable(c, prefix, note));
            else if (c.name === 'w:sdt') blocks.push(...readBlocks(child(c, 'w:sdtContent'), prefix, note));
            else if (c.name === 'w:customXml') blocks.push(...readBlocks(c, prefix, note));
        }
        return blocks;
    }

    const documentRoot = xml(parts.document);
    const body = child(documentRoot, 'w:body');
    if (!body) throw new DocxError('Die Datei enthält keinen Word-Text (w:body fehlt).');
    const blocks = readBlocks(body, 'p');

    // Fuss- und Endnoten, nummeriert nach ihrem ersten Verweis im Text
    const notes = new Map();
    for (const [kind, source] of [['footnote', parts.footnotes], ['endnote', parts.endnotes]]) {
        for (const n of elements(xml(source))) {
            if (n.name !== `w:${kind}`) continue;
            if (n.attrs['w:type'] && n.attrs['w:type'] !== 'normal') continue; // Trennlinien
            const key = `${kind}:${n.attrs['w:id']}`;
            if (!noteNumbers.has(key)) continue; // nirgends verwiesen
            const note = { kind, id: n.attrs['w:id'], key, number: noteNumbers.get(key) };
            notes.set(key, { ...note, blocks: readBlocks(n, `${kind[0]}n${note.id}-`, note) });
        }
    }

    const headings = paragraphs
        .filter(p => p.level > 0 && !p.note && p.text.trim())
        .map(p => ({ id: p.id, level: p.level, number: p.number, text: p.text.trim() }));

    return { blocks, notes, headings, paragraphs, warnings: [...warnings] };
}

function romanLower(n) {
    const table = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let out = '';
    for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
    return out;
}

// --- Datei lesen -----------------------------------------------------------------------------

function resolve(base, target) {
    if (target.startsWith('/')) return target.slice(1);
    const parts = base.split('/').slice(0, -1);
    for (const seg of target.split('/')) {
        if (seg === '..') parts.pop();
        else if (seg !== '.') parts.push(seg);
    }
    return parts.join('/');
}

function relsPath(part) {
    const at = part.lastIndexOf('/');
    return `${part.slice(0, at + 1)}_rels/${part.slice(at + 1)}.rels`;
}

/**
 * Liest eine .docx-Datei.
 * @param {Blob} file
 * @returns {Promise<ReturnType<typeof parseDocxParts>>}
 */
export async function readDocx(file) {
    let entries;
    try {
        entries = await readZipDirectory(file);
    } catch (err) {
        if (err instanceof ZipError) {
            throw new DocxError('Das ist keine .docx-Datei. Ältere .doc-Dateien und passwortgeschützte Dokumente '
                + 'lassen sich nicht lesen; in Word «Speichern unter → Word-Dokument (.docx)» wählen.');
        }
        throw err;
    }
    const byPath = new Map(entries.map(e => [e.path, e]));
    const read = async path => {
        const entry = byPath.get(path);
        return entry ? (await extractZipEntry(file, entry)).text() : null;
    };

    // Hauptteil laut _rels/.rels, sonst der übliche Ort
    let main = 'word/document.xml';
    const rootRels = await read('_rels/.rels');
    if (rootRels) {
        const office = elements(parseXml(rootRels)).find(r => r.attrs.Type === `${REL}officeDocument`
            || r.attrs.Type?.endsWith('/officeDocument'));
        if (office) main = resolve('', office.attrs.Target);
    }
    const document = await read(main);
    if (!document) throw new DocxError('Die Datei enthält keinen Word-Text (word/document.xml fehlt).');

    const relsXml = await read(relsPath(main));
    const parts = { document, rels: relsXml };
    if (relsXml) {
        for (const rel of elements(parseXml(relsXml))) {
            const kind = rel.attrs.Type?.split('/').pop();
            if (['styles', 'numbering', 'footnotes', 'endnotes'].includes(kind) && rel.attrs.TargetMode !== 'External') {
                parts[kind] = await read(resolve(main, rel.attrs.Target));
            }
        }
    }
    return parseDocxParts(parts);
}

/**
 * Eingefügter Text (Ctrl+V) im selben Modell: ein Absatz je Zeile, Leerzeilen trennen nichts
 * Zusätzliches ab.
 * @param {string} text
 */
export function textDocument(text) {
    const paragraphs = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
        .map((line, i) => ({
            type: 'p', id: `t${i + 1}`, level: 0, style: '', number: null, align: null, indent: 0, firstLine: 0,
            text: line, runs: line ? [{ text: line, start: 0, end: line.length, fmt: {}, src: 0 }] : [],
        }));
    // Leere Zeilen am Anfang und Ende weglassen
    while (paragraphs.length && !paragraphs[0].text.trim()) paragraphs.shift();
    while (paragraphs.length && !paragraphs.at(-1).text.trim()) paragraphs.pop();
    return { blocks: paragraphs, notes: new Map(), headings: [], paragraphs, warnings: [] };
}
