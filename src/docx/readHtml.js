// Liest HTML aus der Zwischenablage (Ctrl+V aus Word, LibreOffice, Google Docs, Webseiten) in
// dasselbe Modell wie readDocx.js: Absätze mit Textstücken samt Farben, Hervorhebungen,
// Nummern, Überschriften, Tabellen und Fussnoten.
//
// Wozu: Kopieren und Einfügen ist der schnellste Weg in die App. Word legt beim Kopieren HTML mit Inline-Stilen in die
// Zwischenablage (color:#0070C0, background:yellow, mso-list:Ignore für Nummern, _ftn1 für
// Fussnoten); daraus lässt sich fast alles zurückgewinnen, was für das Lesen zählt.
//
// Übergeben wird ein geparstes Document (DOMParser im Browser), damit der Leser ohne eigenen
// HTML-Parser auskommt.

const BLOCK = new Set(['P', 'DIV', 'LI', 'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN',
    'ASIDE', 'NAV', 'PRE', 'DD', 'DT', 'DL', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'CENTER',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'HR', 'FORM', 'FIELDSET', 'BODY']);
const SKIP = new Set(['STYLE', 'SCRIPT', 'HEAD', 'TITLE', 'META', 'LINK', 'TEMPLATE', 'NOSCRIPT', 'SVG',
    'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'XML', 'OBJECT', 'IFRAME', 'CANVAS']);

// Verweis im Text → Fussnote: Word (_ftn1/_edn1), Google Docs (ftnt1), LibreOffice (sdfootnote1sym)
const REF_RE = /^#(_ftn|_edn|ftnt|sdfootnote|sdendnote)(\d+)(sym)?$/i;
// Rückverweis in der Fussnote (wird nicht als Text übernommen)
const BACK_RE = /^#(_ftnref|_ednref|ftnt_ref|sdfootnote\d+anc|sdendnote\d+anc)\d*$/i;
// Behälter einer Fussnote
const NOTE_ID_RE = /^(ftn|edn|sdfootnote|sdendnote)\d+$/i;

const DEFAULT_COLORS = new Set(['windowtext', 'black', '#000', '#000000', 'auto', 'inherit', 'initial',
    'currentcolor', 'rgb(0, 0, 0)', 'rgb(0,0,0)', 'text']);
const NO_BG = new Set(['transparent', 'white', '#fff', '#ffffff', 'none', 'inherit', 'initial', 'window',
    'rgb(255, 255, 255)', 'rgba(0, 0, 0, 0)', 'auto']);

// Sprungziel eines Links («#_ftn1»). Browser und Word machen daraus oft eine ganze Adresse
// («http://…/#_ftn1», «file:///C:/…/Blatt.docx#_ftn1»); zählt nur der Teil nach «#».
function fragment(href) {
    const at = String(href ?? '').lastIndexOf('#');
    return at >= 0 ? String(href).slice(at) : '';
}

function parseStyle(el) {
    const out = {};
    const raw = el.getAttribute?.('style');
    if (!raw) return out;
    for (const part of raw.split(';')) {
        const at = part.indexOf(':');
        if (at < 0) continue;
        const key = part.slice(0, at).trim().toLowerCase();
        const value = part.slice(at + 1).replace(/!important/i, '').trim();
        if (key) out[key] = value;
    }
    return out;
}

function cleanColor(value, ignore) {
    const v = String(value ?? '').trim().replace(/^["']|["']$/g, '');
    if (!v || ignore.has(v.toLowerCase())) return null;
    return /^[0-9a-f]{6}$/i.test(v) ? `#${v}` : v;
}

/** Länge (pt, cm, mm, in, px) → Twips, wie im Word-Modell */
function twips(value) {
    const m = /^(-?[\d.]+)\s*(pt|cm|mm|in|px|em)?$/i.exec(String(value ?? '').trim());
    if (!m) return 0;
    const n = Number(m[1]);
    const unit = (m[2] ?? 'px').toLowerCase();
    return Math.round(n * { pt: 20, cm: 567, mm: 56.7, in: 1440, px: 15, em: 240 }[unit]);
}

/** Formatierung eines Elements, aufbauend auf der des Elternelements */
function formatOf(el, base) {
    const fmt = { ...base };
    const tag = el.tagName;
    if (tag === 'B' || tag === 'STRONG') fmt.b = true;
    if (tag === 'I' || tag === 'EM' || tag === 'CITE') fmt.i = true;
    if (tag === 'U' || tag === 'INS') fmt.u = true;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') fmt.s = true;
    if (tag === 'SUP') fmt.va = 'sup';
    if (tag === 'SUB') fmt.va = 'sub';
    if (tag === 'MARK') fmt.bg = 'yellow';
    if (tag === 'FONT' && el.getAttribute('color')) fmt.color = cleanColor(el.getAttribute('color'), DEFAULT_COLORS) ?? undefined;

    const s = parseStyle(el);
    if ('color' in s) {
        const c = cleanColor(s.color, DEFAULT_COLORS);
        if (c) fmt.color = c;
        else delete fmt.color;
    }
    const bg = s['mso-highlight'] ?? s['background-color'] ?? s.background;
    if (bg !== undefined) {
        const c = cleanColor(bg.split(/\s+/)[0], NO_BG);
        if (c) fmt.bg = c;
        else delete fmt.bg;
    }
    const weight = s['font-weight'];
    if (weight) fmt.b = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
    const style = s['font-style'];
    if (style) fmt.i = style === 'italic' || style === 'oblique';
    const deco = s['text-decoration'] ?? s['text-decoration-line'];
    if (deco) {
        if (/none/.test(deco)) {
            fmt.u = false;
            fmt.s = false;
        }
        if (/underline/.test(deco)) fmt.u = true;
        if (/line-through/.test(deco)) fmt.s = true;
    }
    if (s['text-underline'] && s['text-underline'] !== 'none') fmt.u = true; // Word
    const va = s['vertical-align'];
    if (va === 'super') fmt.va = 'sup';
    else if (va === 'sub') fmt.va = 'sub';
    else if (va === 'baseline') delete fmt.va;
    if (s['text-transform'] === 'uppercase') fmt.caps = true;
    if (s['font-variant'] === 'small-caps') fmt.smallCaps = true;
    for (const key of Object.keys(fmt)) {
        if (fmt[key] === undefined || fmt[key] === false) delete fmt[key];
    }
    return fmt;
}

function isHidden(el) {
    const s = parseStyle(el);
    return s.display === 'none' || s['mso-hide'] === 'all' || s.visibility === 'hidden' || el.hasAttribute?.('hidden');
}

function headingLevel(el) {
    const m = /^H([1-6])$/.exec(el.tagName);
    if (m) return Number(m[1]);
    const cls = el.getAttribute('class') ?? '';
    if (/\bMsoTitle\b/i.test(cls)) return 1;
    const h = /\bMsoHeading([1-6])\b/i.exec(cls);
    if (h) return Number(h[1]);
    const role = el.getAttribute('role') === 'heading' && Number(el.getAttribute('aria-level'));
    return role || 0;
}

function alignOf(el) {
    const a = (parseStyle(el)['text-align'] ?? el.getAttribute('align') ?? '').toLowerCase();
    return { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', justify: 'both' }[a] ?? null;
}

/**
 * @param {Document} dom geparstes HTML (DOMParser, 'text/html')
 * @returns Doc wie readDocx.js
 */
export function htmlDocument(dom) {
    const body = dom.body ?? dom.documentElement;
    const paragraphs = [];
    const warnings = new Set();
    const notes = new Map();
    const noteNumbers = new Map(); // "footnote:3" → laufende Nummer
    const counter = { footnote: 0, endnote: 0 };

    // Fussnoten: Ziele der Verweise suchen und deren Behälter vom Fliesstext ausnehmen
    const byId = id => dom.getElementById?.(id) ?? dom.querySelector?.(`[name="${CSS_escape(id)}"]`);
    const noteBoxes = new Map(); // Element → {kind, key}
    for (const a of body.querySelectorAll('a[href*="#"]')) {
        const hash = fragment(a.getAttribute('href'));
        const m = REF_RE.exec(hash);
        if (!m) continue;
        const kind = /edn|endnote/i.test(m[1]) ? 'endnote' : 'footnote';
        const target = byId(hash.slice(1));
        const box = target && noteBox(target);
        if (box && !box.contains(a)) {
            const key = `${kind}:${m[2]}`;
            if (![...noteBoxes.values()].some(v => v.key === key)) noteBoxes.set(box, { kind, key, id: m[2] });
            a.dataset.noteKey = key;
            a.dataset.noteKind = kind;
        }
    }
    // Word legt die Fussnoten in einen Behälter mit Trennlinie
    const listBoxes = new Set([...body.querySelectorAll('div')].filter(d => /mso-element:\s*(foot|end)note-list/i.test(d.getAttribute('style') ?? '')));

    function noteBox(target) {
        for (let el = target; el && el !== body; el = el.parentElement) {
            if (el.tagName === 'DIV' && (NOTE_ID_RE.test(el.id) || /mso-element:\s*(foot|end)note\b/i.test(el.getAttribute('style') ?? ''))) return el;
        }
        // Google Docs: die Fussnote ist ein Absatz oder ein div mit dem Ziel als erstem Link
        for (let el = target.parentElement; el && el !== body; el = el.parentElement) {
            if (BLOCK.has(el.tagName)) return el.parentElement !== body && el.parentElement?.tagName === 'DIV' && el.parentElement.children.length === 1 ? el.parentElement : el;
        }
        return null;
    }

    function readBlocks(container, prefix, note) {
        const blocks = [];
        let current = null; // Absatz im Aufbau
        let pending = { level: 0, align: null, indent: 0, number: null }; // Eigenschaften des nächsten Absatzes
        const stack = [];

        function open() {
            if (!current) {
                current = { type: 'p', id: `${prefix}${paragraphs.length + 1}`, level: pending.level, style: '',
                    number: pending.number, align: pending.align, indent: pending.indent, firstLine: 0, text: '', runs: [] };
                if (note) current.note = note;
                paragraphs.push(current);
                blocks.push(current);
                pending = { ...pending, number: null };
            }
            return current;
        }

        function add(text, fmt, extra = {}) {
            if (!text) return;
            const p = open();
            const last = p.runs.at(-1);
            if (last && !extra.ref && !last.ref && last.href === extra.href && sameFmt(last.fmt, fmt)) {
                last.text += text;
                last.end += text.length;
            } else {
                p.runs.push({ text, start: p.text.length, end: p.text.length + text.length, fmt, src: p.runs.length, ...extra });
            }
            p.text += text;
        }

        function addText(raw, fmt, extra) {
            let text = raw.replace(/[ \t\n\r\f]+/g, ' ');
            if (!current || !current.text || /[ \n]$/.test(current.text)) text = text.replace(/^ /, '');
            add(text, fmt, extra);
        }

        function flush() {
            if (!current) return;
            // Leerzeichen am Ende des Absatzes weglassen
            while (current.runs.length) {
                const last = current.runs.at(-1);
                const trimmed = last.text.replace(/[ \t]+$/, '');
                const cut = last.text.length - trimmed.length;
                if (!cut) break;
                last.text = trimmed;
                last.end -= cut;
                current.text = current.text.slice(0, current.text.length - cut);
                if (!trimmed) current.runs.pop();
                else break;
            }
            // geschützte Leerzeichen am Anfang (Word: «&nbsp;Text» nach dem Fussnotenzeichen)
            const lead = /^[\s\u00a0]+/.exec(current.text)?.[0].length ?? 0;
            if (lead && lead < current.text.length && current.runs[0] && !current.runs[0].ref && lead < current.runs[0].text.length) {
                current.runs[0].text = current.runs[0].text.slice(lead);
                current.runs[0].end -= lead;
                for (const r of current.runs.slice(1)) {
                    r.start -= lead;
                    r.end -= lead;
                }
                current.text = current.text.slice(lead);
            }
            current = null;
        }

        function walk(node, fmt, href) {
            for (const c of [...node.childNodes]) {
                if (c.nodeType === 3) {
                    addText(c.nodeValue, fmt, href ? { href } : {});
                    continue;
                }
                if (c.nodeType !== 1) continue;
                const tag = c.tagName.toUpperCase();
                if (SKIP.has(tag) || isHidden(c) || listBoxes.has(c)) continue;
                if (noteBoxes.has(c)) continue;
                if (tag === 'IMG' || tag === 'PICTURE' || tag === 'VIDEO') {
                    warnings.add('Bilder und Grafiken werden nicht angezeigt.');
                    continue;
                }
                if (tag === 'BR') {
                    add('\n', fmt);
                    continue;
                }
                if (tag === 'TABLE') {
                    flush();
                    blocks.push(readTable(c, prefix, note));
                    continue;
                }
                const style = parseStyle(c);
                // Word: Nummer einer Liste oder Überschrift («1.», «I.», «a)», «•»)
                if (/ignore/i.test(style['mso-list'] ?? '')) {
                    const number = c.textContent.replace(/[\s\u00a0]+/g, ' ').trim();
                    if (number) {
                        if (current && !current.text) current.number = number;
                        else pending.number = number;
                    }
                    continue;
                }
                if (tag === 'A') {
                    const h = c.getAttribute('href') ?? '';
                    if (c.dataset?.noteKey) {
                        const key = c.dataset.noteKey;
                        const kind = c.dataset.noteKind;
                        if (!noteNumbers.has(key)) noteNumbers.set(key, ++counter[kind]);
                        const number = noteNumbers.get(key);
                        const ref = { kind, id: key.split(':')[1], key, number };
                        add(kind === 'footnote' ? String(number) : romanLower(number), { ...formatOf(c, fmt), va: 'sup' }, { ref });
                        continue;
                    }
                    if (BACK_RE.test(fragment(h))) continue;
                    const external = /^(https?:|mailto:)/i.test(h) ? h : null;
                    walk(c, formatOf(c, fmt), external ?? href);
                    continue;
                }
                if (!BLOCK.has(tag) && !/^(TR|TD|TH|TBODY|THEAD|TFOOT|CAPTION)$/.test(tag)) {
                    walk(c, formatOf(c, fmt), href);
                    continue;
                }
                if (tag === 'HR') {
                    flush();
                    continue;
                }

                // Blockelement: eigener Absatz
                flush();
                stack.push(pending);
                const level = headingLevel(c);
                const margin = twips(style['margin-left'] ?? style['padding-left'] ?? '');
                pending = {
                    level: level || pending.level,
                    align: alignOf(c) ?? pending.align,
                    indent: Math.max(0, level ? 0 : margin + (pending.indent ?? 0)),
                    number: pending.number,
                };
                if (tag === 'LI') pending.number = listNumber(c) ?? pending.number;
                if (tag === 'UL' || tag === 'OL') pending.indent += 360;
                if (tag === 'PRE') {
                    for (const line of c.textContent.replace(/\r\n?/g, '\n').split('\n')) {
                        add(line, formatOf(c, fmt));
                        flush();
                    }
                } else {
                    walk(c, formatOf(c, fmt), href);
                }
                flush();
                const leftover = pending.number;
                pending = stack.pop();
                if (leftover && tag !== 'LI') pending.number = leftover;
            }
        }

        walk(container, {}, null);
        flush();
        return blocks;
    }

    function readTable(table, prefix, note) {
        const rows = [];
        const rowEls = [...table.querySelectorAll('tr')].filter(tr => tr.closest('table') === table);
        for (const tr of rowEls) {
            const cells = [];
            for (const td of tr.children) {
                if (td.tagName !== 'TD' && td.tagName !== 'TH') continue;
                cells.push({
                    blocks: readBlocks(td, prefix, note),
                    colSpan: Number(td.getAttribute('colspan')) || 1,
                    rowSpan: Number(td.getAttribute('rowspan')) || 1,
                });
            }
            if (cells.length) rows.push({ cells });
        }
        return { type: 'table', rows };
    }

    const blocks = readBlocks(body, 'h', null);

    // Fussnoten in der Reihenfolge ihrer Verweise
    for (const [box, { kind, key, id }] of noteBoxes) {
        if (!noteNumbers.has(key)) continue;
        const note = { kind, id, key, number: noteNumbers.get(key) };
        notes.set(key, { ...note, blocks: readBlocks(box, `hn${id}-`, note) });
    }

    // Leere Absätze am Anfang und Ende weglassen
    while (blocks.length && blocks[0].type === 'p' && !blocks[0].text.trim()) blocks.shift();
    while (blocks.length && blocks.at(-1).type === 'p' && !blocks.at(-1).text.trim()) blocks.pop();

    const headings = paragraphs
        .filter(p => p.level > 0 && !p.note && p.text.trim())
        .map(p => ({ id: p.id, level: p.level, number: p.number, text: p.text.trim() }));

    return { blocks, notes, headings, paragraphs, warnings: [...warnings] };
}

function listNumber(li) {
    const list = li.parentElement;
    if (!list) return null;
    if (list.tagName === 'UL') return '•';
    if (list.tagName !== 'OL') return null;
    const items = [...list.children].filter(c => c.tagName === 'LI');
    const start = Number(list.getAttribute('start')) || 1;
    const value = Number(li.getAttribute('value'));
    const n = value || start + items.indexOf(li);
    const type = list.getAttribute('type');
    if (type === 'a') return `${String.fromCharCode(96 + n)})`;
    if (type === 'A') return `${String.fromCharCode(64 + n)}.`;
    if (type === 'i') return `${romanLower(n)}.`;
    if (type === 'I') return `${romanLower(n).toUpperCase()}.`;
    return `${n}.`;
}

function sameFmt(a, b) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k]);
}

function romanLower(n) {
    const table = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'],
        [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let out = '';
    for (const [v, l] of table) {
        while (n >= v) {
            out += l;
            n -= v;
        }
    }
    return out;
}

function CSS_escape(s) {
    return String(s).replace(/["\\]/g, '\\$&');
}

/** Parst HTML mit dem DOMParser des Browsers (oder dem übergebenen) und liest es. */
export function readHtml(html, Parser = globalThis.DOMParser) {
    const dom = new Parser().parseFromString(String(html ?? ''), 'text/html');
    return htmlDocument(dom);
}
