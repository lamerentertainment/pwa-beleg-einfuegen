// Nummerierung (word/numbering.xml): die Nummern vor Absätzen, etwa die Erwägungen «2.3.1».
// Word speichert sie nicht als Text, sondern zählt beim Anzeigen; hier wird gleich gezählt.

import { child, childrenNamed, elements, val } from './xml.js';

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

function roman(n) {
    let out = '';
    for (const [value, letters] of ROMAN) {
        while (n >= value) {
            out += letters;
            n -= value;
        }
    }
    return out;
}

function letters(n) {
    // a … z, aa … zz (so zählt Word)
    const letter = String.fromCharCode(97 + ((n - 1) % 26));
    return letter.repeat(Math.floor((n - 1) / 26) + 1);
}

export function formatNumber(n, fmt) {
    switch (fmt) {
        case 'lowerLetter': return letters(n);
        case 'upperLetter': return letters(n).toUpperCase();
        case 'lowerRoman': return roman(n);
        case 'upperRoman': return roman(n).toUpperCase();
        case 'decimalZero': return n < 10 ? `0${n}` : String(n);
        case 'none': return '';
        default: return String(n);
    }
}

// Aufzählungszeichen aus Symbol- und Wingdings-Schriften
const BULLETS = { '': '•', '': '▪', '': '➢', '': '✓', '': '❖', '': '◦', o: '◦', '-': '–' };

function parseLevel(node) {
    return {
        start: Number(val(node, 'w:start') ?? 1),
        fmt: val(node, 'w:numFmt') ?? 'decimal',
        text: val(node, 'w:lvlText') ?? '',
        legal: child(node, 'w:isLgl') !== null,
        pStyle: val(node, 'w:pStyle') ?? null,
    };
}

/**
 * Liest word/numbering.xml und gibt einen Zähler zurück.
 * @param {object|null} root
 * @param {(styleId: string) => {numPr?: object}} styleProps Absatzeigenschaften einer Vorlage
 *   (für w:numStyleLink)
 */
export function createNumbering(root, styleProps = () => ({})) {
    const abstracts = new Map();
    const nums = new Map();
    for (const node of elements(root)) {
        if (node.name === 'w:abstractNum') {
            const levels = [];
            for (const lvl of childrenNamed(node, 'w:lvl')) levels[Number(lvl.attrs['w:ilvl'] ?? 0)] = parseLevel(lvl);
            abstracts.set(node.attrs['w:abstractNumId'], { levels, styleLink: val(node, 'w:numStyleLink') ?? null });
        } else if (node.name === 'w:num') {
            const overrides = new Map();
            for (const o of childrenNamed(node, 'w:lvlOverride')) {
                const start = val(o, 'w:startOverride');
                const lvl = child(o, 'w:lvl');
                overrides.set(Number(o.attrs['w:ilvl'] ?? 0), {
                    start: start !== undefined ? Number(start) : null,
                    level: lvl ? parseLevel(lvl) : null,
                });
            }
            nums.set(node.attrs['w:numId'], { abstractId: val(node, 'w:abstractNumId'), overrides });
        }
    }

    // w:numStyleLink: die Liste ist in einer Formatvorlage definiert
    function abstractOf(numId, depth = 0) {
        const num = nums.get(numId);
        const abstract = num && abstracts.get(num.abstractId);
        if (abstract?.styleLink && depth < 3) {
            const linked = styleProps(abstract.styleLink).numPr?.numId;
            if (linked && linked !== numId) return abstractOf(linked, depth + 1);
        }
        return abstract ? { id: num.abstractId, abstract } : null;
    }

    const counters = new Map(); // abstractId → Zählerstände je Ebene
    const started = new Set(); // numIds, deren startOverride schon gilt

    /**
     * Nummer des nächsten Absatzes einer Liste, z. B. "2.3.1" oder "a)" oder "•".
     * @param {string} numId
     * @param {number} ilvl
     * @returns {string|null} null ohne Nummerierung
     */
    function next(numId, ilvl) {
        if (!numId || numId === '0') return null;
        const found = abstractOf(numId);
        if (!found) return null;
        const num = nums.get(numId);
        const levelOf = l => num.overrides.get(l)?.level ?? found.abstract.levels[l];
        const level = levelOf(ilvl);
        if (!level) return null;

        let counts = counters.get(found.id);
        if (!counts) counters.set(found.id, counts = []);
        if (!started.has(numId)) {
            started.add(numId);
            for (const [l, o] of num.overrides) {
                if (o.start !== null) counts[l] = o.start - 1;
            }
        }
        counts[ilvl] = (counts[ilvl] ?? level.start - 1) + 1;
        counts.length = ilvl + 1; // tiefere Ebenen beginnen von vorn

        if (level.fmt === 'bullet') return BULLETS[level.text] ?? (level.text || '•');
        return level.text.replace(/%(\d)/g, (_, d) => {
            const l = Number(d) - 1;
            const lv = levelOf(l);
            const n = counts[l] ?? lv?.start ?? 1;
            return formatNumber(n, level.legal ? 'decimal' : lv?.fmt);
        });
    }

    /** Ebene, die eine Absatzvorlage in einer Liste einnimmt (w:lvl/w:pStyle), oder 0. */
    function levelForStyle(numId, styleId) {
        const levels = abstractOf(numId)?.abstract.levels ?? [];
        const at = levels.findIndex(l => l?.pStyle === styleId);
        return at >= 0 ? at : 0;
    }

    return { next, levelForStyle };
}
