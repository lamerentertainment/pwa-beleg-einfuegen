// Übernommen aus iusable_anonymization (src/utils/belegstelle.js, Stand 36e93a6). Änderungen dort
// und hier bewusst nachführen; die Tests (tests/belegstelle.test.js) sind mitkopiert.
// Hier erweitert (0.6.0): Aufzählungen «Reg. 4 Bel. 56, Bel. 67, 70» und «pag. 3.1.4, .5, 7».

// Finds the file and page of a Belegstelle ("pag. 10.1.7", "Reg. 2 Bel. 205") in a case's folder
// of original files. The files are recognised by their names (actPagination.js); this module
// only works on the list of names, so it runs without a folder or a browser (tests).

import { parseActPagination, parseExcerpt } from './actPagination.js';

/**
 * Sorts the PDF files of a folder into an index of the Belege they hold.
 * @param {Array<{path: string, handle?: any}>} files every file in the folder, path relative to it
 * @returns {{entries: Array<{path: string, handle: any, pagination: object}>,
 *   unrecognized: string[], excerpts: string[]}}
 *   `unrecognized`: PDFs whose name follows no convention; `excerpts`: pages dragged out of
 *   PDF-XChange ("Seiten 4 bis 5 von R2.pdf"), left out because they repeat pages of the original
 */
export function buildIndex(files) {
    const entries = [];
    const unrecognized = [];
    const excerpts = [];
    for (const file of files) {
        if (!/\.pdf$/i.test(file.path)) continue;
        const fileName = file.path.split('/').pop();
        if (parseExcerpt(fileName)) {
            excerpts.push(file.path);
            continue;
        }
        const pagination = parseActPagination(fileName);
        if (pagination) entries.push({ path: file.path, handle: file.handle, pagination });
        else unrecognized.push(file.path);
    }
    const byPath = (a, b) => a.localeCompare(b, 'de', { numeric: true });
    entries.sort((a, b) => byPath(a.path, b.path));
    unrecognized.sort(byPath);
    excerpts.sort(byPath);
    return { entries, unrecognized, excerpts };
}

// "Reg. 2 Bel. 205", "Register 2 Beleg 205", "R2B205", "R2 B 205", "R2/205"
// (without "B", a separator is needed: "R2205" stays unread)
const REG_RE = /^(?:Reg(?:ister)?\.?|R)\s*(\d+)(?:\s*(?:Bel(?:eg)?\.?|B)\s*|\s*[,/_-]\s*|\s+)(\d+)$/i;
// "10.1.7", "pag. 10.1.7", "Bel. 10.1.7", "act. 10.1.7"; a single number only with a prefix ("pag. 5")
const PAG_RE = /^(?:(pag|bel|act)\.?\s*)?(\d+(?:\.\d+)*)$/i;

/**
 * Reads a Belegstelle as typed or copied from a text.
 * @param {string} text
 * @returns {{series: string, n: number, label: string}|null} null if it is no Belegstelle
 */
export function parseBelegstelle(text) {
    const clean = String(text ?? '').replace(/[\s\u00a0]+/g, ' ').trim().replace(/[.,;:)]+$/, '');
    if (!clean) return null;

    const reg = REG_RE.exec(clean);
    if (reg) {
        const register = Number(reg[1]);
        const n = Number(reg[2]);
        return { series: `reg:${register}`, n, label: `Reg. ${register} Bel. ${n}` };
    }

    const pag = PAG_RE.exec(clean);
    if (pag) {
        const levels = pag[2].split('.');
        if (levels.length === 1 && !pag[1]) return null;
        const n = Number(levels.pop());
        const prefix = levels.map(l => `${Number(l)}.`).join('');
        return { series: `pag:${levels.map(Number).join('.')}`, n, label: `pag. ${prefix}${n}` };
    }
    return null;
}

/**
 * Finds the file holding a Beleg and its page in that file.
 * Without an end in the name ("ff", a whole register, "pag_10_1_7.pdf") a file reaches up to the
 * next file of the same series, so the file with the closest first Beleg is taken; its page count
 * has to be checked when opening (`checkPages`).
 * @param {{entries: Array}} index from buildIndex
 * @param {{series: string, n: number}} beleg from parseBelegstelle
 * @returns {{entry: object, page: number, checkPages: boolean}|null}
 */
export function findBeleg(index, beleg) {
    let best = null;
    for (const entry of index.entries) {
        const { series, first, last } = entry.pagination;
        if (series !== beleg.series || first > beleg.n) continue;
        if (last !== null && beleg.n > last) continue;
        if (!best || first > best.pagination.first) best = entry;
    }
    if (!best) return null;
    return { entry: best, page: beleg.n - best.pagination.first + 1, checkPages: best.pagination.last === null };
}

// Belegstellen in running text. Only with a prefix ("pag. 10.1.7", "Bel. 10.1.7", "act. 10.1.7",
// "Reg. 2 Bel. 205", "R2B205"): a bare "10.1.7" could be a date or an article. A range stays in
// the link ("pag. 10.1.7–12" opens 10.1.7); further numbers of a list are linked on their own:
//   "pag. 10.1.7, 10.1.9 und 10.2.3" (except dates "12.3.2024")
//   "pag. 3.1.4, .5, .7" and "pag. 3.1.4, 5, 7"      → 3.1.5, 3.1.7 (last level replaced)
//   "Reg. 4 Bel. 56, Bel. 67, 70" and "R4B56, 67"     → Reg. 4 Bel. 67, Reg. 4 Bel. 70
// A bare number ("5", "70") only counts when a separator, a bracket, "f."/"ff.", a full stop or the
// end follows,
// so "pag. 10.1.7, 3 Personen" stays as it is.
const NUM = String.raw`\d+(?:\.\d+)*`;
const RANGE = String.raw`(?:\s*[-–]\s*\d+(?:\.\d+)*)?`;
const SEP = String.raw`\s*(?:,|;|/|und|sowie|bzw\.|resp\.)\s*`;
const BARE_END = String.raw`(?=\s*(?:[,;:)\]/]|und\b|sowie\b|bzw\.|resp\.|ff?\.|$)|\.(?:\s|$))`;
const BARE = String.raw`\d+(?:\s*[-–]\s*\d+)?(?![\d.]*\d)${BARE_END}`;
// Zusätze nach einer Nummer, die eine Aufzählung nicht abbrechen: «ff.», «Ziff. 8», «S. 3», «Z. 12»
const SUF = String.raw`(?:\s*(?:ff?\.|(?:Ziff|Rz|S|Z|N)\.?\s*\d+(?:\s*[-–]\s*\d+)?(?:\s*ff?\.)?))*`;
const REG_LIST = String.raw`${SUF}(?:${SEP}(?:(?:Bel(?:eg)?\.?|B)\s*\d+(?:\s*[-–]\s*\d+)?|${BARE})${SUF})*`;
const PAG_LIST = String.raw`${SUF}(?:${SEP}(?:\d+(?:\.\d+)+${RANGE}|\.\d+(?:\s*[-–]\s*\.?\d+)?|${BARE})${SUF})*`;
const IN_TEXT_RE = new RegExp(
    String.raw`\b(?:(Reg(?:ister)?\.?\s*\d+\s*,?\s*Bel(?:eg)?\.?\s*\d+|R\d+\s*B\s*\d+)${RANGE}(${REG_LIST})`
    + String.raw`|(?:pag|Bel|act)\.?\s*(${NUM})${RANGE}(${PAG_LIST}))(?![\d.]*\d)`,
    'gi',
);
// Items of a list: full number | ".5" | bare "5" (with range); a suffix ("Ziff. 8") is its own
// token (group 1), so its number is not taken for a Beleg
const SUF_TOKEN = String.raw`\b((?:Ziff|Rz|S|Z|N)\.?\s*\d+(?:\s*[-–]\s*\d+)?)`;
const PAG_ITEM_RE = new RegExp(String.raw`${SUF_TOKEN}|(\d+(?:\.\d+)+)(?:\s*[-–]\s*\d+(?:\.\d+)*)?|\.(\d+)(?:\s*[-–]\s*\.?\d+)?|(\d+)(?:\s*[-–]\s*\d+)?`, 'g');
const REG_ITEM_RE = new RegExp(String.raw`${SUF_TOKEN}|((?:Bel(?:eg)?\.?|B)\s*)?(\d+)(?:\s*[-–]\s*\d+)?`, 'gi');
const DATE_RE = /^\d{1,2}\.\d{1,2}\.(?:19|20)\d\d$/;

/**
 * @param {string} text
 * @returns {Array<{start: number, end: number, beleg: {series: string, n: number, label: string}}>}
 *   in order of the text; `start`/`end` cover what is shown as link
 */
export function findBelegstellen(text) {
    const found = [];
    for (const match of String(text ?? '').matchAll(IN_TEXT_RE)) {
        const [whole, reg, regList = '', first, pagList = ''] = match;
        const list = reg ? regList : pagList;
        const listStart = match.index + whole.length - list.length;
        const head = whole.slice(0, whole.length - list.length);
        const beleg = parseBelegstelle(reg ?? `pag. ${first}`);
        if (!beleg) continue;
        found.push({ start: match.index, end: match.index + head.length, beleg });
        const add = (item, listBeleg) => {
            const start = listStart + item.index;
            if (listBeleg) found.push({ start, end: start + item[0].length, beleg: listBeleg });
        };
        // After «Ziff. 8», «S. 3» or «Z. 5» a bare number («, 9») continues that (next Ziffer, page, line),
        // it is no Beleg; with «Bel.» or a full number it is one
        let afterSuffix = false;
        if (reg) {
            const register = beleg.series.slice(4);
            for (const item of list.matchAll(REG_ITEM_RE)) {
                const [, suffix, prefix, n] = item;
                if (suffix) {
                    afterSuffix = true;
                    continue;
                }
                if (!prefix && afterSuffix) continue;
                afterSuffix = false;
                add(item, parseBelegstelle(`Reg. ${register} Bel. ${n}`));
            }
            continue;
        }
        // Base for ".5" and "5": the last full number of the list
        let base = first.split('.');
        for (const item of list.matchAll(PAG_ITEM_RE)) {
            const [, suffix, full, dotted, bare] = item;
            if (suffix) {
                afterSuffix = true;
                continue;
            }
            if (bare && afterSuffix) continue;
            afterSuffix = false;
            if (full) {
                if (DATE_RE.test(full)) continue;
                base = full.split('.');
                add(item, parseBelegstelle(`pag. ${full}`));
            } else {
                add(item, parseBelegstelle(`pag. ${[...base.slice(0, -1), dotted ?? bare].join('.')}`));
            }
        }
    }
    return found;
}

const TOKEN_RE = /([-])/g;
const MAX_TOKENS = 0xF00;

/**
 * Replaces the Belegstellen of a text by private-use tokens, so later replacements (entity
 * badges, Negativliste marks) cannot reach into them, and turns the tokens into links at the end.
 * @param {string} text already HTML-escaped if it ends up in v-html
 * @returns {{text: string, restore: (html: string) => string}}
 *   `restore` gives each Belegstelle as <span class="beleg-link" data-beleg="pag. 10.1.7">
 */
export function protectBelegstellen(text) {
    const source = String(text ?? '');
    const hits = findBelegstellen(source).slice(0, MAX_TOKENS);
    let out = '';
    let pos = 0;
    hits.forEach((hit, i) => {
        out += `${source.slice(pos, hit.start)}${String.fromCharCode(0xE100 + i)}`;
        pos = hit.end;
    });
    out += source.slice(pos);
    const restore = html => html.replace(TOKEN_RE, (_, c) => {
        const hit = hits[c.charCodeAt(0) - 0xE100];
        return `<span class="beleg-link" data-beleg="${hit.beleg.label}">${source.slice(hit.start, hit.end)}</span>`;
    });
    return { text: out, restore };
}
