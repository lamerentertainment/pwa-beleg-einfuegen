// Belegstellen in einem Absatz finden und die Textstücke daran auftrennen, damit eine Stelle, die
// über mehrere Textstücke (und Farben) läuft, als ein anklickbares Ganzes erscheint.

import { findBeleg, findBelegstellen } from '../akten/belegstelle.js';

// Zusätze, die zur Stelle gehören, aber für das Öffnen keine Rolle spielen:
// "pag. 10.1.7 f.", "Reg. 4 Bel. 5 Ziff. 8", "pag. 10.1.7 S. 3", "… Frage 15"
const SUFFIX_RE = /^(?:\s*(?:ff?\.|(?:Ziff|Rz|S|Z|N)\.\s*\d+(?:\s*ff?\.)?|Frage\s+\d+))+/;

/**
 * @param {string} text
 * @returns {Array<{start: number, end: number, beleg: {series: string, n: number, label: string}}>}
 */
export function findStellen(text) {
    return findBelegstellen(text).map(hit => {
        const suffix = SUFFIX_RE.exec(text.slice(hit.end));
        return suffix ? { ...hit, end: hit.end + suffix[0].length } : hit;
    });
}

/**
 * Zerlegt die Textstücke eines Absatzes an den Grenzen der Belegstellen.
 * @param {{runs: Array<{text: string, start: number, end: number}>}} paragraph
 * @param {Array<{start: number, end: number}>} hits
 * @returns {Array<{hit: number|null, pieces: Array<{text: string, run: object}>}>} Gruppen in
 *   Textreihenfolge; aufeinanderfolgende Teile derselben Stelle bilden eine Gruppe
 */
export function segment(paragraph, hits) {
    const cuts = new Set();
    for (const h of hits) cuts.add(h.start).add(h.end);
    const hitAt = pos => {
        const i = hits.findIndex(h => pos >= h.start && pos < h.end);
        return i >= 0 ? i : null;
    };
    const groups = [];
    for (const run of paragraph.runs) {
        const points = [run.start, ...[...cuts].filter(c => c > run.start && c < run.end).sort((a, b) => a - b), run.end];
        for (let i = 0; i < points.length - 1; i++) {
            const from = points[i];
            const to = points[i + 1];
            const hit = hitAt(from);
            const piece = { text: run.text.slice(from - run.start, to - run.start), run };
            const last = groups.at(-1);
            if (last && last.hit === hit && hit !== null) last.pieces.push(piece);
            else groups.push({ hit, pieces: [piece] });
        }
    }
    return groups;
}

/**
 * Zustand einer Stelle in einer Akte: 'ok', 'fehlt' (keine Datei enthält den Beleg) oder
 * 'unbekannt' (Akte nicht eingelesen).
 */
export function stellenStatus(index, beleg) {
    if (!index) return 'unbekannt';
    return findBeleg(index, beleg) ? 'ok' : 'fehlt';
}

/**
 * Umgebung einer Stelle für eine Vorschau: wenige Wörter davor und danach.
 * @param {string} text
 * @param {{start: number, end: number}} hit
 * @returns {{vor: string, stelle: string, nach: string}} mit «…», wo gekürzt ist
 */
export function kontext(text, hit, woerter = 6) {
    const flat = s => s.replace(/[\s\u00a0]+/g, ' ');
    const before = flat(text.slice(0, hit.start)).split(' ');
    const after = flat(text.slice(hit.end)).split(' ');
    const vor = before.slice(-woerter - 1).join(' ');
    const nach = after.slice(0, woerter + 1).join(' ');
    return {
        vor: (before.length > woerter + 1 ? '… ' : '') + vor.trimStart(),
        stelle: flat(text.slice(hit.start, hit.end)),
        nach: nach.trimEnd() + (after.length > woerter + 1 ? ' …' : ''),
    };
}
