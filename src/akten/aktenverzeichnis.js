// Aktenverzeichnis: die Datei «Aktenverzeichnis.pdf», die viele Akten der Staatsanwaltschaft
// mitbringen. Zwei Aufbauten, passend zu den Dateinamen der Akten (actPagination.js):
//
// «pag»-Akten (pag_4_1_1-24.pdf), ein Verzeichnis im obersten Ordner:
//
//   Register 4 Einvernahmen STA / …                 ← Register (Titel kann umbrechen)
//   4.1                 A. B.                       ← Gruppe
//   4.1.1-24  13.01.2020  Einvernahme … Ziff. 1 – 152   ← Eintrag (Seiten von–bis, Datum, Text)
//   4.1.25-27             Beilagen 1 – 3 zur Einvernahme
//                         Fortsetzung einer langen Beschreibung
//
// «Register/Beleg»-Akten (R4B1-60.pdf), oft ein Verzeichnis je Ordner («Ordner 1», «Ordner 2»):
//
//   AKTEN-VERZEICHNIS                     Ordner 1
//   Register 7 Haftakten                            ← Register (Nummer fehlt in der Textebene
//                                                     mancher Verzeichnisse: wird erschlossen)
//                Sachbeschädigung — …               ← Untertitel vor «Nr. Bezeichnung»
//   Nr.          Bezeichnung
//   1-4          Rapport vorläufige Festnahme Polizei Musterhausen vom 03.01.2020   ← Belege 1–4
//   24           E-Mail Transportauftrag
//                Staatsanwaltschaft / Polizei Musterhausen vom 03.01.2020    ← Fortsetzung
//                Antrag zur DNA-Profilerstellung     ← Eintrag ohne Nummer: Belege aus den
//                Polizei Musterhausen vom 03.01.2020       Nachbarn erschlossen (`estimated`)
//
// Gelesen wird die Textebene der PDF (pdf.js); eine Texterkennung (OCR) braucht es nicht, sie
// liefert die fehlenden Nummern auch nicht zuverlässiger und streut einzelne Zeichen ein (diese
// werden übergangen). Ein gescanntes Verzeichnis ohne Text bleibt leer.

import { parseBelegstelle } from './belegstelle.js';
import { parseExcerpt } from './actPagination.js';

const DATE = String.raw`\d{1,2}\.\d{1,2}\.\d{4}`;
const SKIP_RE = new RegExp(String.raw`^(?:Akten-?\s?Nr\b|AKTEN-?\s?VERZEICHNIS\b|Seite\s+\d+\s*$|${DATE}\s*$)`, 'i');
const DATE_START_RE = new RegExp(String.raw`^${DATE}(?:\s|$)`);
const REGISTER_RE = /^Register\s+(\d+)\b\s*(.*)$/i;
// «4.1.1-24», «7.2.0a», «15.1.3a», «41.2.9-» (Ende fehlt), danach optional ein Datum
const ENTRY_RE = new RegExp(String.raw`^(\d+)\.(\d+)\.(\d+)([a-z]?)(?:\s*[-–]\s*(\d+)?[a-z]?)?(?=\s|$)\s*(?:(${DATE})(?=\s|$))?\s*(.*)$`);
const GROUP_RE = /^(\d+)\.(\d+)(?=\s|$)\s*(.*)$/;
// Kopfzeile der Spalten im Register/Beleg-Verzeichnis (bei OCR auch getrennt: «Bezeichnung», «Nr.»)
const COLUMNS_RE = /^(?:Nr\.?(?:\s+Bezeichnung)?|Bezeichnung)$/i;

const join = (a, b) => (a && b ? `${a} ${b}` : a || b);
const clean = raw => String(raw).replace(/[\s ]+/g, ' ').trim();

/**
 * Zerlegt die Textzeilen eines Aktenverzeichnisses (eine Datei).
 * @param {string[]} lines
 * @returns {{format: 'pag'|'reg', registers: Array<{nr: number, title: string, subtitle: string,
 *   inferred: boolean, groups: Array<{nr: string, title: string, series: string,
 *   entries: Array<{id: string, from: string|null, to: string|null, suffix: string,
 *   date: string|null, text: string, estimated: boolean, beleg: object|null}>}>}>,
 *   count: number, ordner: number[]}}
 *   `format` 'reg': eine Gruppe je Register (nr ''), Belege «Reg. 7 Bel. 1»; `inferred`: Nummer
 *   des Registers erschlossen; `estimated`: Belege des Eintrags erschlossen (Nummer fehlt)
 */
export function parseVerzeichnis(lines) {
    return mergeVerzeichnisse([readVerzeichnis(lines)]);
}

/** Welcher Aufbau: Register/Beleg, wenn es die Spalten «Nr. Bezeichnung» und keine pag-Einträge gibt. */
export function detectFormat(lines) {
    let columns = 0;
    let pag = 0;
    for (const raw of lines) {
        const line = clean(raw);
        if (COLUMNS_RE.test(line)) columns++;
        else if (!DATE_START_RE.test(line) && ENTRY_RE.test(line)) pag++;
    }
    return columns && columns >= pag ? 'reg' : 'pag';
}

/**
 * Liest eine Datei, noch ohne erschlossene Nummern (für `mergeVerzeichnisse`).
 * @param {string[]} lines
 */
export function readVerzeichnis(lines) {
    return detectFormat(lines) === 'reg' ? readReg(lines) : readPag(lines);
}

function readPag(lines) {
    const registers = [];
    let register = null;
    let group = null;
    let last = null; // zuletzt angelegt: {kind: 'register'|'group'|'entry', item}

    const registerOf = nr => {
        let r = registers.find(x => x.nr === nr);
        if (!r) {
            r = { nr, title: '', subtitle: '', inferred: false, groups: [] };
            registers.push(r);
        }
        return r;
    };
    const groupOf = (reg, nr) => {
        let g = reg.groups.find(x => x.nr === nr);
        if (!g) {
            g = { nr, title: '', series: `pag:${nr}`, entries: [] };
            reg.groups.push(g);
        }
        return g;
    };

    for (const raw of lines) {
        const line = clean(raw);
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
                estimated: false,
                beleg: parseBelegstelle(`pag. ${from}`),
            };
            grp.entries.push(entry);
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
    return { format: 'pag', ordner: null, registers };
}

// --- Register/Beleg ----------------------------------------------------------------------------

// «Register 7 Haftakten», «Register Entscheid / Anklage» (Nummer fehlt), OCR: «Register 5; …»,
// «Register 9−Akten …», «Register 9Akten …»
const REG_HEADER_RE = /^Register(?![\p{L}])\s*(\d+)?\s*[:;,.−–-]?\s*(.*)$/iu;
const CONTINUED_RE = /\s*\(Fortsetzung\)\s*$/i;
// «1-4 Rapport …», «11 Medikamenten-Abgabeliste …», «59»
const REG_ENTRY_RE = /^(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?(?:\s+(.*))?$/;
// Fusszeile «19.01.2020/abc/def»
const FOOTER_RE = new RegExp(String.raw`^${DATE}\s*/`);
const ORDNER_RE = /\bOrdner\s+(\d+)\b/i;
const EMPTY_RE = /^keine Dokumente in diesem Register$/i;
// Ein Eintrag ist fertig, wenn er mit «… vom 03.01.2020» (auch «vom 04.01.2020 / 06.01.2020») oder
// einem Betrag («Fr. 1'420.65») endet; eine Zeile ohne Nummer danach ist ein neuer Eintrag
const COMPLETE_RE = new RegExp(String.raw`(?:\bvom\s+${DATE}(?:\s*/\s*${DATE})*|\bFr\.\s*[\d'’‘.,–-]+)$`);
// Von der Texterkennung eingestreut: ein einzelner Buchstabe am linken Rand («O», «D   Staats…»)
const NOISE_RE = /^\p{L}(?:\s{2,}|\s*$)/u;

function readReg(lines) {
    const registers = [];
    let ordner = null;
    let register = null;
    let mode = 'preamble'; // 'preamble': vor «Nr. Bezeichnung» (Untertitel), 'entries'
    let last = null;

    const newRegister = (nr, title) => {
        const r = { nr, title, subtitle: '', inferred: false, entries: [] };
        registers.push(r);
        return r;
    };

    for (const raw of lines) {
        const line = clean(String(raw).replace(/^\s+/, '').replace(NOISE_RE, ''));
        if (!line) continue;
        if (/^AKTEN-?\s?VERZEICHNIS\b/i.test(line)) {
            ordner ??= Number(ORDNER_RE.exec(line)?.[1]) || null;
            mode = 'preamble';
            continue;
        }
        if (/^Akten-?\s?Nr\b/i.test(line)) {
            mode = 'preamble';
            continue;
        }
        if (/^Seite\s+\d+$/i.test(line) || new RegExp(String.raw`^${DATE}$`).test(line) || FOOTER_RE.test(line)
            || EMPTY_RE.test(line)) continue;
        if (COLUMNS_RE.test(line)) {
            mode = 'entries';
            continue;
        }

        let m = REG_HEADER_RE.exec(line);
        if (m) {
            const continued = CONTINUED_RE.test(m[2]);
            const title = m[2].replace(CONTINUED_RE, '').trim();
            const nr = m[1] !== undefined ? Number(m[1]) : null;
            const before = register;
            if (nr !== null) {
                register = registers.findLast(r => r.nr === nr) ?? newRegister(nr, title);
                register.title ||= title;
            } else if (!(register && (continued || title === register.title))) {
                register = newRegister(null, title);
            }
            // Ein Eintrag kann über den Seitenwechsel hinweg weitergehen
            if (register !== before) last = null;
            mode = 'preamble';
            continue;
        }

        m = !DATE_START_RE.test(line) && REG_ENTRY_RE.exec(line);
        // Belege zählen ab 1; eine «0» hat die Texterkennung eingestreut
        if (m && Number(m[1]) === 0) continue;
        if (m) {
            register ??= newRegister(null, '');
            const from = Number(m[1]);
            const to = m[2] !== undefined ? Number(m[2]) : null;
            last = { from, to: to !== null && to > from ? to : null, text: m[3] ?? '' };
            register.entries.push(last);
            mode = 'entries';
            continue;
        }

        if (!register) continue;
        // Untertitel, auf einer Folgeseite ohne Kopf wiederholt
        if (register.subtitle.includes(line)) continue;
        if (mode === 'preamble') {
            register.subtitle = join(register.subtitle, line);
        } else if (last && !COMPLETE_RE.test(last.text)) {
            last.text = join(last.text, line);
        } else {
            last = { from: null, to: null, text: line };
            register.entries.push(last);
        }
    }
    return { format: 'reg', ordner, registers };
}

/**
 * Fügt die Verzeichnisse einer Akte zusammen (eines je Ordner), in der Reihenfolge der Ordner;
 * doppelte Dateien zählen einmal. Fehlende Registernummern werden erschlossen: rückwärts von der
 * nächsten bekannten («Register 7» folgt auf sechs Register ohne Nummer → 1–6), sonst vorwärts.
 * @param {Array<ReturnType<typeof readVerzeichnis>>} parts
 * @returns {ReturnType<typeof parseVerzeichnis>}
 */
export function mergeVerzeichnisse(parts) {
    const seen = new Set();
    const unique = parts.filter(p => {
        const key = JSON.stringify(p.registers);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    if (unique.every(p => p.ordner)) unique.sort((a, b) => a.ordner - b.ordner);

    const sequence = unique.flatMap(p => p.registers);
    sequence.forEach((reg, i) => {
        if (reg.nr !== null) return;
        const next = sequence.findIndex((r, j) => j > i && r.nr !== null);
        const prev = sequence.findLastIndex((r, j) => j < i && r.nr !== null);
        const back = next >= 0 ? sequence[next].nr - (next - i) : null;
        const fwd = prev >= 0 ? sequence[prev].nr + (i - prev) : null;
        reg.nr = back !== null && back >= 1 && (fwd === null || back > sequence[prev].nr) ? back : fwd ?? i + 1;
        reg.inferred = true;
    });

    const registers = [];
    for (const reg of sequence) {
        let target = registers.find(r => r.nr === reg.nr);
        if (!target) {
            target = { nr: reg.nr, title: '', subtitle: '', inferred: reg.inferred, groups: [], raw: [] };
            registers.push(target);
        }
        target.title ||= reg.title;
        target.subtitle ||= reg.subtitle;
        target.inferred &&= reg.inferred;
        if (reg.entries) target.raw.push(...reg.entries);
        else for (const g of reg.groups) {
            const into = target.groups.find(x => x.nr === g.nr);
            if (into) {
                into.title ||= g.title;
                into.entries.push(...g.entries);
            } else target.groups.push({ ...g, entries: [...g.entries] });
        }
    }
    for (const reg of registers) {
        if (reg.raw.length || !reg.groups.length) {
            if (unique.some(p => p.format === 'reg')) reg.groups = [regGroup(reg.nr, reg.raw)];
        }
        delete reg.raw;
    }
    registers.sort((a, b) => a.nr - b.nr);
    const count = registers.reduce((n, r) => n + r.groups.reduce((m, g) => m + g.entries.length, 0), 0);
    return {
        format: unique.some(p => p.format === 'reg') ? 'reg' : 'pag',
        registers,
        count,
        ordner: unique.map(p => p.ordner).filter(Boolean),
    };
}

// Einträge eines Registers: Belege der Einträge ohne Nummer aus den Nachbarn erschliessen.
// Passen so viele Einträge in die Lücke, wie Belege fehlen, erhält jeder einen; sonst teilen sie
// sich die Lücke. Ohne Lücke waren es Fortsetzungszeilen des vorangehenden Eintrags.
function regGroup(nr, raw) {
    const list = raw.map(e => ({ ...e }));
    for (let i = 0; i < list.length; i++) {
        if (list[i].from !== null || list[i].estimated) continue;
        let j = i;
        while (j < list.length && list[j].from === null) j++;
        const run = list.slice(i, j);
        const prev = list[i - 1];
        const prevEnd = prev ? prev.to ?? prev.from : 0;
        const nextStart = j < list.length ? list[j].from : null;
        if (nextStart !== null) {
            const gap = nextStart - prevEnd - 1;
            if (gap <= 0 && prev) {
                prev.text = join(prev.text, run.map(e => e.text).join(' '));
                list.splice(i, run.length);
                i--;
                continue;
            }
            run.forEach((e, k) => {
                e.estimated = true;
                if (gap === run.length) [e.from, e.to] = [prevEnd + 1 + k, null];
                else if (gap > 0) [e.from, e.to] = [prevEnd + 1, gap > 1 ? nextStart - 1 : null];
            });
        } else {
            // Am Ende des Registers: nur der erste Beginn ist sicher
            run.forEach((e, k) => {
                e.estimated = true;
                if (k === 0) e.from = prevEnd + 1;
            });
        }
        i = j - 1;
    }
    return {
        nr: '',
        title: '',
        series: `reg:${nr}`,
        entries: list.map((e, i) => ({
            id: `${nr}:${i}`,
            from: e.from !== null ? String(e.from) : null,
            to: e.to !== null && e.to !== e.from ? String(e.to) : null,
            suffix: '',
            date: null,
            text: e.text,
            estimated: !!e.estimated,
            beleg: e.from !== null ? parseBelegstelle(`Reg. ${nr} Bel. ${e.from}`) : null,
        })),
    };
}

// --- Dateien ----------------------------------------------------------------------------------

// «Aktenverzeichnis.pdf», «Akten-Verzeichnis ST 25 999.pdf», «Ordner 2/Aktenverzeichnis.pdf»; die
// am wenigsten tief liegenden zuerst. Auszüge («Seite 1 von Aktenverzeichnis.pdf») zählen nicht.
export function findVerzeichnisFiles(files) {
    const depth = f => f.path.split('/').length;
    return files
        .filter(f => /\.pdf$/i.test(f.path) && /akten[\s_-]?z?verzeichnis/i.test(f.path.split('/').pop())
            && !parseExcerpt(f.path.split('/').pop()))
        .sort((a, b) => depth(a) - depth(b) || a.path.localeCompare(b.path, 'de', { numeric: true }));
}

/**
 * Welche Verzeichnisse gelten: bei pag-Akten das oberste (weitere sind meist Kopien oder ältere
 * Stände), bei Register/Beleg-Akten alle (eines je Ordner).
 * @param {Array<{format: string}>} parts readVerzeichnis, in der Reihenfolge von findVerzeichnisFiles
 */
export function selectVerzeichnisse(parts) {
    const first = parts.findIndex(p => p.registers.length);
    if (first < 0) return [];
    if (parts[first].format === 'pag') return [first];
    return parts.map((p, i) => (p.format === 'reg' && p.registers.length ? i : -1)).filter(i => i >= 0);
}

/** Ein Register ohne Einträge (Reserve, leere Gruppen). */
export const isEmptyRegister = reg => reg.groups.every(g => !g.entries.length);

const firstN = e => Number(e.from.split('.').pop());
const lastN = e => Number((e.to ?? e.from).split('.').pop());

/**
 * Eintrag, zu dem eine Belegstelle gehört («pag. 4.1.30» → «4.1.28-38 Einvernahme …»,
 * «Reg. 7 Bel. 30» → «26-38 Hafteinvernahme …»).
 * @returns {object|null}
 */
export function findEintrag(verzeichnis, beleg) {
    if (!verzeichnis || !beleg?.series) return null;
    const entries = verzeichnis.registers.flatMap(r => r.groups.filter(g => g.series === beleg.series))
        .flatMap(g => g.entries).filter(e => e.from !== null && beleg.n >= firstN(e) && beleg.n <= lastN(e));
    return entries.find(e => !e.suffix && !e.estimated) ?? entries.find(e => !e.estimated) ?? entries[0] ?? null;
}

/** Bezeichnung der Seiten eines Eintrags: «4.1.1–24», «7.2.0a», «26–38», erschlossen «(7)». */
export const eintragLabel = e => {
    if (e.from === null) return '';
    const label = `${e.from}${e.suffix}${e.to ? `–${e.to.split('.').pop()}` : ''}`;
    return e.estimated ? `(${label})` : label;
};

/** Belegstelle eines Eintrags ausgeschrieben: «pag. 4.1.1», «Reg. 7 Bel. 26». */
export const eintragBeleg = e => e.beleg?.label ?? '';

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
