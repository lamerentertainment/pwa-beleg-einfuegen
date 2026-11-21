// Kleiner XML-Parser für die Teile einer Word-Datei. Office schreibt wohlgeformtes XML ohne DTD;
// ein eigener Parser verhält sich im Browser und in den Tests (Node, ohne DOMParser) gleich.
//
// Ergebnis: {name, attrs, children} mit Namen samt Präfix ("w:p"); Text steht als String in
// `children`. Kommentare, Verarbeitungsanweisungen und die XML-Deklaration fallen weg.

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeEntities(text) {
    if (!text.includes('&')) return text;
    return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, ref) => {
        if (ref[0] === '#') {
            const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
        }
        return ENTITIES[ref] ?? whole;
    });
}

const ATTR_RE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseAttrs(source) {
    const attrs = {};
    for (const m of source.matchAll(ATTR_RE)) attrs[m[1]] = decodeEntities(m[2] ?? m[3]);
    return attrs;
}

/**
 * @param {string} source
 * @returns {{name: string, attrs: object, children: Array}} das Wurzelelement
 */
export function parseXml(source) {
    const root = { name: '#document', attrs: {}, children: [] };
    const stack = [root];
    let pos = 0;
    const len = source.length;
    while (pos < len) {
        const lt = source.indexOf('<', pos);
        if (lt < 0) {
            pushText(stack, source.slice(pos));
            break;
        }
        if (lt > pos) pushText(stack, source.slice(pos, lt));
        if (source.startsWith('<!--', lt)) {
            pos = source.indexOf('-->', lt) + 3;
            if (pos < 3) throw new Error('XML: Kommentar ohne Ende');
            continue;
        }
        if (source.startsWith('<![CDATA[', lt)) {
            const end = source.indexOf(']]>', lt);
            if (end < 0) throw new Error('XML: CDATA ohne Ende');
            stack.at(-1).children.push(source.slice(lt + 9, end));
            pos = end + 3;
            continue;
        }
        if (source[lt + 1] === '?' || source[lt + 1] === '!') {
            pos = source.indexOf('>', lt) + 1;
            if (pos === 0) throw new Error('XML: Anweisung ohne Ende');
            continue;
        }
        const gt = findTagEnd(source, lt);
        if (source[lt + 1] === '/') {
            const name = source.slice(lt + 2, gt).trim();
            const open = stack.pop();
            if (!open || open.name !== name) throw new Error(`XML: </${name}> passt nicht zu <${open?.name}>`);
            pos = gt + 1;
            continue;
        }
        const selfClosing = source[gt - 1] === '/';
        const inner = source.slice(lt + 1, selfClosing ? gt - 1 : gt);
        const space = inner.search(/\s/);
        const name = space < 0 ? inner : inner.slice(0, space);
        const node = { name, attrs: space < 0 ? {} : parseAttrs(inner.slice(space)), children: [] };
        stack.at(-1).children.push(node);
        if (!selfClosing) stack.push(node);
        pos = gt + 1;
    }
    if (stack.length !== 1) throw new Error(`XML: <${stack.at(-1).name}> nicht geschlossen`);
    const element = root.children.find(c => typeof c !== 'string');
    if (!element) throw new Error('XML: kein Element');
    return element;
}

// ">" kann in Attributwerten vorkommen
function findTagEnd(source, from) {
    let quote = null;
    for (let i = from + 1; i < source.length; i++) {
        const c = source[i];
        if (quote) {
            if (c === quote) quote = null;
        } else if (c === '"' || c === "'") {
            quote = c;
        } else if (c === '>') {
            return i;
        }
    }
    throw new Error('XML: Tag ohne Ende');
}

function pushText(stack, raw) {
    // Leerraum zwischen Elementen ist bedeutungslos; Text zählt nur in w:t, w:instrText usw.
    if (!raw.trim() && stack.at(-1).name !== 'w:t') return;
    stack.at(-1).children.push(decodeEntities(raw));
}

// --- Hilfen ----------------------------------------------------------------------------------

export const elements = node => (node?.children ?? []).filter(c => typeof c !== 'string');

export function child(node, name) {
    return node?.children?.find(c => typeof c !== 'string' && c.name === name) ?? null;
}

export function childrenNamed(node, name) {
    return elements(node).filter(c => c.name === name);
}

export function textOf(node) {
    return (node?.children ?? []).map(c => (typeof c === 'string' ? c : textOf(c))).join('');
}

/** Attribut "w:val" eines Kindelements, oder undefined. */
export function val(node, name, attr = 'w:val') {
    return child(node, name)?.attrs[attr];
}
