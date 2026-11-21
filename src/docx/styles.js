// Formatvorlagen (word/styles.xml) und Zeichenformat (w:rPr) einer Word-Datei.
//
// Wirksames Zeichenformat eines Textstücks = Standard des Dokuments ⊕ Absatzvorlage (mit ihren
// Grundlagen) ⊕ Zeichenvorlage ⊕ direkte Formatierung. Für die Leseansicht zählt vor allem die
// Schriftfarbe: In Zirkulationsblättern schreibt jede Person in ihrer eigenen Farbe.

import { child, elements, val } from './xml.js';

const OFF = new Set(['0', 'false', 'off', 'none']);
const onOff = node => !OFF.has(String(node.attrs['w:val'] ?? 'true').toLowerCase());

// w:highlight kennt nur benannte Farben
export const HIGHLIGHT = {
    yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000',
    darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
    darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff',
};

const hex = value => (/^[0-9a-f]{6}$/i.test(value ?? '') ? `#${value.toLowerCase()}` : null);

/**
 * Zeichenformat aus einem w:rPr. Nur gesetzte Eigenschaften erscheinen, damit sich Ebenen
 * überlagern lassen. `color: 'auto'` bzw. `bg: 'none'` setzen eine geerbte Farbe zurück.
 * @returns {{b?: boolean, i?: boolean, u?: boolean, s?: boolean, color?: string, bg?: string,
 *   shd?: string, va?: 'sup'|'sub'|null, caps?: boolean, smallCaps?: boolean, hidden?: boolean,
 *   style?: string}}
 */
export function parseRPr(rPr) {
    const fmt = {};
    for (const node of elements(rPr)) {
        switch (node.name) {
            case 'w:b': fmt.b = onOff(node); break;
            case 'w:i': fmt.i = onOff(node); break;
            case 'w:u': fmt.u = !OFF.has(String(node.attrs['w:val'] ?? 'single').toLowerCase()); break;
            case 'w:strike':
            case 'w:dstrike': fmt.s = onOff(node); break;
            case 'w:caps': fmt.caps = onOff(node); break;
            case 'w:smallCaps': fmt.smallCaps = onOff(node); break;
            case 'w:vanish': fmt.hidden = onOff(node); break;
            case 'w:color': fmt.color = hex(node.attrs['w:val']) ?? 'auto'; break;
            case 'w:highlight': fmt.bg = HIGHLIGHT[node.attrs['w:val']] ?? 'none'; break;
            case 'w:shd': {
                const fill = hex(node.attrs['w:fill']);
                if (fill) fmt.shd = fill;
                break;
            }
            case 'w:vertAlign': {
                const v = node.attrs['w:val'];
                fmt.va = v === 'superscript' ? 'sup' : v === 'subscript' ? 'sub' : null;
                break;
            }
            case 'w:rStyle': fmt.style = node.attrs['w:val']; break;
            default:
        }
    }
    return fmt;
}

/** Absatzeigenschaften, soweit die Leseansicht sie braucht. */
export function parsePPr(pPr) {
    const props = {};
    if (!pPr) return props;
    const style = val(pPr, 'w:pStyle');
    if (style) props.style = style;
    const outline = val(pPr, 'w:outlineLvl');
    if (outline !== undefined) props.outlineLvl = Number(outline);
    const jc = val(pPr, 'w:jc');
    if (jc) props.align = { both: 'justify', distribute: 'justify', start: 'left', end: 'right' }[jc] ?? jc;
    const numPr = child(pPr, 'w:numPr');
    if (numPr) {
        const numId = val(numPr, 'w:numId');
        const ilvl = val(numPr, 'w:ilvl');
        props.numPr = { numId: numId ?? null, ilvl: ilvl !== undefined ? Number(ilvl) : null };
    }
    const ind = child(pPr, 'w:ind');
    if (ind) {
        const left = ind.attrs['w:left'] ?? ind.attrs['w:start'];
        if (left !== undefined) props.indent = Number(left) || 0;
        const hanging = ind.attrs['w:hanging'];
        const firstLine = ind.attrs['w:firstLine'];
        if (hanging !== undefined) props.firstLine = -Number(hanging) || 0;
        else if (firstLine !== undefined) props.firstLine = Number(firstLine) || 0;
    }
    return props;
}

/**
 * Liest word/styles.xml.
 * @param {object|null} root geparstes XML oder null (Datei ohne Formatvorlagen)
 */
export function readStyles(root) {
    const styles = new Map();
    let defaultRun = {};
    let defaultParagraph = null;
    if (root) {
        const defaults = child(root, 'w:docDefaults');
        defaultRun = parseRPr(child(child(defaults, 'w:rPrDefault'), 'w:rPr'));
        for (const node of elements(root)) {
            if (node.name !== 'w:style') continue;
            const id = node.attrs['w:styleId'];
            const style = {
                id,
                type: node.attrs['w:type'],
                name: val(node, 'w:name') ?? id,
                basedOn: val(node, 'w:basedOn') ?? null,
                pPr: parsePPr(child(node, 'w:pPr')),
                rPr: parseRPr(child(node, 'w:rPr')),
            };
            styles.set(id, style);
            if (style.type === 'paragraph' && ['1', 'true'].includes(node.attrs['w:default'])) defaultParagraph = id;
        }
    }

    // Kette einer Vorlage, von der Grundlage zur Vorlage selbst (gegen Zyklen geschützt)
    function chain(id) {
        const out = [];
        const seen = new Set();
        for (let s = styles.get(id); s && !seen.has(s.id); s = styles.get(s.basedOn)) {
            seen.add(s.id);
            out.unshift(s);
        }
        return out;
    }

    /** Absatzeigenschaften einer Absatzvorlage inkl. Grundlagen. */
    function paragraphProps(id) {
        return Object.assign({}, ...chain(id ?? defaultParagraph).map(s => s.pPr));
    }

    /** Zeichenformat aus Dokumentstandard, Absatzvorlage und Zeichenvorlage. */
    function runBase(paragraphStyle, charStyle) {
        const layers = [defaultRun, ...chain(paragraphStyle ?? defaultParagraph).map(s => s.rPr)];
        if (charStyle) layers.push(...chain(charStyle).map(s => s.rPr));
        return Object.assign({}, ...layers);
    }

    /** Überschriftenebene 1–9 oder 0. */
    function headingLevel(paragraphStyle, props) {
        if (props.outlineLvl !== undefined && props.outlineLvl < 9) return props.outlineLvl + 1;
        for (const s of chain(paragraphStyle ?? defaultParagraph).reverse()) {
            const m = /^(?:heading|überschrift|titre|titolo)\s*(\d)$/i.exec(s.name);
            if (m) return Number(m[1]);
            if (/^(?:title|titel)$/i.test(s.name)) return 1;
        }
        return 0;
    }

    function name(id) {
        return styles.get(id)?.name ?? id ?? '';
    }

    return { styles, paragraphProps, runBase, headingLevel, name, defaultParagraph };
}
