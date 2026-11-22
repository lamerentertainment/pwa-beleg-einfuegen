// Liest eine PDF in dasselbe Modell wie readDocx.js: aus der Textebene (pdf.js) werden Zeilen,
// aus den Zeilen Absätze. Kein OCR: Eine gescannte PDF ohne Textebene ergibt keinen Text.
//
// - Zeilen: Textstücke mit (fast) gleicher Höhe, von links nach rechts
// - Absatz: neue Zeile mit deutlich grösserem Abstand als üblich, oder Seitenwechsel
// - Worttrennung am Zeilenende («Beschul-» / «digte») wird zusammengefügt
// - Überschrift: kurze Zeile in deutlich grösserer Schrift als der Fliesstext
// - vor jeder Seite ab der zweiten ein grauer Vermerk «Seite N»

import { DocxError } from './readDocx.js';

/** Zeilen einer Seite: [{text, y, size}] von oben nach unten (für Tests getrennt). */
export function pageLines(items) {
    const rows = [];
    const sizeOf = it => Math.abs(it.transform[3]) || it.height || 10;
    // Grosse Schrift zuerst: so bilden die normalen Zeilen die Reihen, und kleine, hochgestellte
    // Zeichen (Fussnotenzeichen «¹») kommen zur nächsten Reihe statt eine eigene Zeile zu bilden
    const sorted = items.filter(it => typeof it.str === 'string' && it.str.trim()).sort((a, b) => sizeOf(b) - sizeOf(a));
    for (const it of sorted) {
        const x = it.transform[4];
        const y = it.transform[5];
        const size = sizeOf(it);
        let row = null;
        let best = Infinity;
        for (const r of rows) {
            const d = Math.abs(r.y - y);
            if (d <= Math.max(2, Math.max(r.size, size) * 0.45) && d < best) {
                row = r;
                best = d;
            }
        }
        if (!row) rows.push(row = { y, size: 0, items: [] });
        row.size = Math.max(row.size, size);
        row.items.push({ x, end: x + (it.width ?? 0), str: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map(row => {
        row.items.sort((a, b) => a.x - b.x);
        let text = '';
        let end = null;
        for (const it of row.items) {
            if (end !== null && it.x - end > 0.5 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
            text += it.str;
            end = it.end;
        }
        return { text: text.replace(/\s+/g, ' ').trim(), y: row.y, size: row.size };
    });
}

const quantile = (values, q) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length * q)] : 0;
};
const median = values => quantile(values, 0.5);

/** Zwei Zeilen desselben Absatzes zusammenfügen (Worttrennung, Bindestrich, Leerzeichen). */
export function joinLines(a, b) {
    if (/[A-Za-zÄÖÜäöüß]-$/.test(a) && /^[a-zäöüß]/.test(b)) return a.slice(0, -1) + b; // Beschul- | digte
    if (/[-–/]$/.test(a)) return a + b; // 10.1.7- | 12
    return `${a} ${b}`;
}

const ROMAN_RE = /^([IVXLC]+)\.\s+\p{Lu}/u;
const LETTER_RE = /^([A-Z])\.\s+\p{Lu}/u;
const DECIMAL_RE = /^(\d{1,3}(?:\.\d{1,3}){0,3})\.?\s+\p{Lu}/u;
const DATE_RE = /^\d{1,2}\.\d{1,2}\.\d{2,4}\b/;

/** Ebene einer Zeile mit Gliederungsnummer, oder 0 (keine Überschrift). */
export function outlineLevel(text) {
    if (text.length > 80 || /[.,;:)]$/.test(text) || DATE_RE.test(text)) return 0;
    if (ROMAN_RE.test(text) || LETTER_RE.test(text)) return 1;
    const m = DECIMAL_RE.exec(text);
    return m ? Math.min(m[1].split('.').length + 1, 4) : 0;
}

/**
 * Baut das Dokument aus den Zeilen aller Seiten (für Tests ohne pdf.js).
 * @param {Array<Array<{text: string, y: number, size: number}>>} pages
 */
export function pdfDocumentFromLines(pages) {
    const all = pages.flat();
    const body = median(all.map(l => l.size)) || 10;
    // üblicher Zeilenabstand: die meisten Abstände sind Zeilen innerhalb eines Absatzes, die grösseren
    // Absatzabstände; deshalb ein tiefes Quantil statt des Medians
    const gaps = pages.flatMap(lines => lines.slice(1).map((l, i) => lines[i].y - l.y)).filter(g => g > 0);
    const step = quantile(gaps, 0.3) || body * 1.2;

    const paragraphs = [];
    const blocks = [];
    let current = null;
    const push = (text, extra = {}) => {
        const p = {
            type: 'p', id: `pdf${paragraphs.length + 1}`, level: 0, style: '', number: null, align: null, indent: 0,
            firstLine: 0, text, runs: text ? [{ text, start: 0, end: text.length, fmt: extra.fmt ?? {}, src: 0 }] : [], ...extra,
        };
        delete p.fmt;
        paragraphs.push(p);
        blocks.push(p);
        return p;
    };
    const flush = () => {
        if (current) push(current.text, { single: current.lines === 1 });
        current = null;
    };

    pages.forEach((lines, pageIndex) => {
        flush();
        if (pageIndex > 0 && lines.length) push(`Seite ${pageIndex + 1}`, { align: 'center', fmt: { color: '#9ca3af' }, seite: pageIndex + 1 });
        let prev = null;
        for (const line of lines) {
            const big = line.size >= body * 1.25 && line.text.length <= 120;
            if (big) {
                flush();
                push(line.text, { level: line.size >= body * 1.6 ? 1 : 2 });
                prev = null;
                continue;
            }
            const newParagraph = !current || !prev || prev.y - line.y > step * 1.45;
            if (newParagraph) {
                flush();
                current = { text: line.text, lines: 1 };
            } else {
                current.text = joinLines(current.text, line.text);
                current.lines++;
            }
            prev = line;
        }
    });
    flush();

    // Überschriften ohne grössere Schrift (oft nur fett): eine einzeln stehende, kurze Zeile mit
    // Gliederungsnummer und ohne Schlusszeichen, z. B. «II. Erwägungen», «1. Beweiswürdigung»
    for (const p of paragraphs) {
        if (p.level || p.seite || !p.single) continue;
        const level = outlineLevel(p.text);
        if (level) p.level = level;
    }
    for (const p of paragraphs) delete p.single;

    const headings = paragraphs.filter(p => p.level > 0).map(p => ({ id: p.id, level: p.level, number: null, text: p.text }));
    const warnings = ['Aus einer PDF gelesen: Absätze und Überschriften sind aus dem Seitenbild abgeleitet, Farben und Fussnoten fehlen.'];
    return { blocks, notes: new Map(), headings, paragraphs, warnings };
}

/**
 * Liest eine PDF-Datei.
 * @param {Blob} blob
 * @param {(page: number, pages: number) => void} [onPage] Fortschritt
 */
export async function readPdf(blob, onPage) {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `/vendor/pdfjs-${pdfjsLib.version}/pdf.worker.min.mjs`;
    const task = pdfjsLib.getDocument({ data: await blob.arrayBuffer() });
    try {
        let doc;
        try {
            doc = await task.promise;
        } catch (err) {
            if (err?.name === 'PasswordException') throw new DocxError('Die PDF ist mit einem Passwort geschützt.');
            throw new DocxError(`Die Datei ist keine lesbare PDF (${err?.message ?? err}).`);
        }
        const pages = [];
        for (let i = 1; i <= doc.numPages; i++) {
            onPage?.(i, doc.numPages);
            const page = await doc.getPage(i);
            pages.push(pageLines((await page.getTextContent()).items));
        }
        if (!pages.some(lines => lines.length)) {
            const err = new DocxError('Diese PDF enthält nur Bilder der Seiten (gescannt), keinen Text. Zuerst eine '
                + 'Texterkennung (OCR) machen, z. B. auf pdf.einfuegen.ch, und den erkannten Text dann hier einfügen.');
            err.scan = true;
            throw err;
        }
        return pdfDocumentFromLines(pages);
    } finally {
        task.destroy();
    }
}
