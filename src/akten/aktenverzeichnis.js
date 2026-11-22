// Aktenverzeichnis: die Datei «Aktenverzeichnis.pdf», die viele Akten der Staatsanwaltschaft im
// obersten Ordner mitbringen. Sie listet jede Aktenstelle mit Datum und Beschreibung:
//
//   Register 4 Einvernahmen STA / …                 ← Register (Titel kann umbrechen)
//   4.1                 A. B.                       ← Gruppe
//   4.1.1-24  13.01.2020  Einvernahme … Ziff. 1 – 152   ← Eintrag (Seiten von–bis, Datum, Text)
//   4.1.25-27             Beilagen 1 – 3 zur Einvernahme
//                         Fortsetzung einer langen Beschreibung
//
// Gelesen wird die Textebene der PDF (pdf.js). Ein gescanntes Verzeichnis ohne Text bleibt leer.

import { parseBelegstelle } from './belegstelle.js';

const DATE = String.raw`\d{1,2}\.\d{1,2}\.\d{4}`;
const SKIP_RE = new RegExp(String.raw`^(?:Akten-?\s?Nr\b|AKTEN-?\s?VERZEICHNIS\b|Seite\s+\d+\s*$|${DATE}\s*$)`, 'i');
const DATE_START_RE = new RegExp(String.raw`^${DATE}(?:\s|$)`);
const REGISTER_RE = /^Register\s+(\d+)\b\s*(.*)$/i;
// «4.1.1-24», «7.2.0a», «15.1.3a», «41.2.9-» (Ende fehlt), danach optional ein Datum
const ENTRY_RE = new RegExp(String.raw`^(\d+)\.(\d+)\.(\d+)([a-z]?)(?:\s*[-–]\s*(\d+)?[a-z]?)?(?=\s|$)\s*(?:(${DATE})(?=\s|$))?\s*(.*)$`);
const GROUP_RE = /^(\d+)\.(\d+)(?=\s|$)\s*(.*)$/;

const join = (a, b) => (a && b ? `${a} ${b}` : a || b);

/**
 * Zerlegt die Textzeilen eines Aktenverzeichnisses.
 * @param {string[]} lines
 * @returns {{registers: Array<{nr: number, title: string, groups: Array<{nr: string, title: string,
 *   entries: Array<{id: string, from: string, to: string|null, suffix: string, date: string|null,
 *   text: string, beleg: object|null}>}>}>, count: number}}
 */
export function parseVerzeichnis(lines) {
    const registers = [];
    let register = null;
    let group = null;
    let last = null; // zuletzt angelegt: {kind: 'register'|'group'|'entry', item}
    let count = 0;

    const registerOf = nr => {
        let r = registers.find(x => x.nr === nr);
        if (!r) {
            r = { nr, title: '', groups: [] };
            registers.push(r);
        }
        return r;
    };
    const groupOf = (reg, nr) => {
        let g = reg.groups.find(x => x.nr === nr);
        if (!g) {
            g = { nr, title: '', entries: [] };
            reg.groups.push(g);
        }
        return g;
    };

    for (const raw of lines) {
        const line = String(raw).replace(/[\s ]+/g, ' ').trim();
        if (!line || SKIP_RE.test(line)) continue;

        let m = REGISTER_RE.exec(line);
        if (m) {
            register = registerOf(Number(m[1]));
            register.title = join(register.title, m[2]);
            group = null;
            last = { kind: 'register', item: register };
            continue;
        }

        m = !DATE_START_RE.test(line) && ENTRY_RE.exec(line);
        if (m) {
            const [, r, g, n, suffix, end, date, text] = m;
            const reg = register?.nr === Number(r) ? register : registerOf(Number(r));
            const grp = group && reg === register && group.nr === `${r}.${g}` ? group : groupOf(reg, `${r}.${g}`);
            register = reg;
            group = grp;
            const from = `${r}.${g}.${n}`;
            const entry = {
                id: `${from}${suffix}`,
                from,
                to: end && end !== n ? `${r}.${g}.${end}` : null,
                suffix,
                date: date ?? null,
                text,
                beleg: parseBelegstelle(`pag. ${from}`),
            };
            grp.entries.push(entry);
            count++;
            last = { kind: 'entry', item: entry };
            continue;
        }

        m = !DATE_START_RE.test(line) && GROUP_RE.exec(line);
        if (m) {
            const reg = register?.nr === Number(m[1]) ? register : registerOf(Number(m[1]));
            register = reg;
            group = groupOf(reg, `${m[1]}.${m[2]}`);
            group.title = join(group.title, m[3]);
            last = { kind: 'group', item: group };
            continue;
        }

        // Fortsetzung der vorangehenden Zeile
        if (last?.kind === 'entry') last.item.text = join(last.item.text, line);
        else if (last) last.item.title = join(last.item.title, line);
    }

    registers.sort((a, b) => a.nr - b.nr);
    return { registers, count };
}

/** Ein Register ohne Einträge (Reserve, leere Gruppen). */
export const isEmptyRegister = reg => reg.groups.every(g => !g.entries.length);

/**
 * Eintrag, zu dem eine Belegstelle gehört («pag. 4.1.30» → «4.1.28-38 Einvernahme …»).
 * @returns {object|null}
 */
export function findEintrag(verzeichnis, beleg) {
    if (!verzeichnis || !beleg?.series?.startsWith('pag:')) return null;
    const groupNr = beleg.series.slice(4);
    const register = verzeichnis.registers.find(r => r.nr === Number(groupNr.split('.')[0]));
    const group = register?.groups.find(g => g.nr === groupNr);
    if (!group) return null;
    const last = e => Number((e.to ?? e.from).split('.').pop());
    const first = e => Number(e.from.split('.').pop());
    return group.entries.find(e => !e.suffix && beleg.n >= first(e) && beleg.n <= last(e))
        ?? group.entries.find(e => beleg.n >= first(e) && beleg.n <= last(e))
        ?? null;
}

/** Bezeichnung der Seiten eines Eintrags: «4.1.1–24», «7.2.0a». */
export const eintragLabel = e => `${e.from}${e.suffix}${e.to ? `–${e.to.split('.').pop()}` : ''}`;

/**
 * Textzeilen einer PDF mit pdf.js: Textstücke mit (fast) gleicher Höhe bilden eine Zeile, von
 * links nach rechts. Grössere Lücken (Spalten) werden zu mehreren Leerzeichen.
 * @param {Blob} blob
 * @returns {Promise<string[]>}
 */
export async function pdfLines(blob) {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `/vendor/pdfjs-${pdfjsLib.version}/pdf.worker.min.mjs`;
    const task = pdfjsLib.getDocument({ data: await blob.arrayBuffer() });
    try {
        const doc = await task.promise;
        const lines = [];
        for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const { items } = await page.getTextContent();
            lines.push(...groupLines(items.filter(it => typeof it.str === 'string' && it.str.trim())));
        }
        return lines;
    } finally {
        task.destroy();
    }
}

/** Textstücke ({str, transform, width, height}) zu Zeilen (für Tests getrennt). */
export function groupLines(items) {
    const rows = [];
    for (const it of items) {
        const x = it.transform[4];
        const y = it.transform[5];
        const tolerance = Math.max(2, (it.height || Math.abs(it.transform[3]) || 10) * 0.4);
        let row = rows.find(r => Math.abs(r.y - y) <= tolerance);
        if (!row) rows.push(row = { y, items: [] });
        row.items.push({ x, end: x + (it.width ?? 0), str: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map(row => {
        row.items.sort((a, b) => a.x - b.x);
        let out = '';
        let end = null;
        for (const it of row.items) {
            if (end !== null) out += it.x - end > 8 ? '   ' : it.x - end > 0.5 && !/\s$/.test(out) && !/^\s/.test(it.str) ? ' ' : '';
            out += it.str;
            end = it.end;
        }
        return out;
    });
}
