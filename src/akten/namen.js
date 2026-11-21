// Kurznamen der Akten und Links auf eine Belegstelle. Ohne Browser-Abhängigkeiten (Tests).
//
// Ein Link hat die Form https://beleg.einfuegen.ch/#akte=ST.2026.123&b=pag.10.1.7
// Alles steht hinter dem "#": Diesen Teil schickt der Browser nie an den Server, auch nicht, wenn
// Word einen Link vor dem Öffnen prüft. Der Server erfährt also nie, welche Akte oder Belegstelle
// aufgerufen wird.

import { parseBelegstelle } from './belegstelle.js';

/** Ein freier Kurzname: "ST.2026.123", sonst "ST.2026.123 (2)" usw. */
export function uniqueName(wanted, taken, exceptId = null) {
    const base = String(wanted ?? '').replace(/\s+/g, ' ').trim() || 'Akte';
    const used = new Set(taken.filter(a => a.id !== exceptId).map(a => a.name.toLocaleLowerCase('de')));
    if (!used.has(base.toLocaleLowerCase('de'))) return base;
    for (let i = 2; ; i++) {
        const name = `${base} (${i})`;
        if (!used.has(name.toLocaleLowerCase('de'))) return name;
    }
}

/** Kurzname aus dem Namen des Ordners oder der ZIP-Datei. */
export function nameFromHandle(handle) {
    return String(handle?.name ?? '').replace(/\.zip$/i, '');
}

/**
 * Kurze, lesbare Form einer Belegstelle für Links: "pag.10.1.7", "R2B205".
 * @param {{series: string, n: number}} beleg von parseBelegstelle
 */
export function compactBeleg({ series, n }) {
    const [kind, rest] = series.split(':');
    if (kind === 'reg') return `R${rest}B${n}`;
    return `pag.${rest ? `${rest}.` : ''}${n}`;
}

/**
 * Link auf eine Belegstelle.
 * @param {string} base Adresse der App, z. B. window.location.origin
 * @param {string|null} akte Kurzname der Akte (ohne: die gerade gewählte Akte)
 * @param {{series: string, n: number}} beleg
 */
export function belegLink(base, akte, beleg) {
    const params = new URLSearchParams();
    if (akte) params.set('akte', akte);
    params.set('b', compactBeleg(beleg));
    // URLSearchParams schreibt Leerzeichen als "+"; %20 ist in Word und E-Mails robuster
    return `${base.replace(/\/+$/, '')}/#${params.toString().replace(/\+/g, '%20')}`;
}

/**
 * Liest einen Link bzw. dessen "#…"-Teil.
 * @param {string} url ganze Adresse oder nur der Hash
 * @returns {{akte: string|null, text: string, beleg: object|null}|null} null ohne Belegstelle
 */
export function parseBelegLink(url) {
    const hash = String(url ?? '').replace(/^[^#]*#?/, '');
    if (!hash) return null;
    const params = new URLSearchParams(hash);
    const text = params.get('b') ?? params.get('beleg');
    if (!text) return null;
    return { akte: params.get('akte')?.trim() || null, text, beleg: parseEingabe(text) };
}

// Zusätze nach einer Belegstelle, die für das Öffnen keine Rolle spielen: "f.", "ff.", "Ziff. 8",
// "S. 3", "Z. 12", "Rz. 4", "N. 2", "Frage 15" (auch mehrere), dazu Klammern und Satzzeichen.
const SUFFIX_RE = /(?:\s*(?:ff?\.?|(?:Ziff|S|Z|Rz|N)\.?\s*\d+(?:\s*ff?\.)?|Frage\s*\d+))+\s*$/i;

/**
 * Liest eine Eingabe im Suchfeld oder eine kopierte Belegstelle: "R3B4", "3.1.205",
 * "(pag. 3.1.4 ff.)", "Reg. 4 Bel. 5 Ziff. 8".
 * @returns {{series: string, n: number, label: string}|null}
 */
export function parseEingabe(text) {
    const clean = String(text ?? '').replace(/[\s ]+/g, ' ').trim()
        .replace(/^[(\[]\s*/, '').replace(/[\s.,;:)\]]+$/, '');
    return parseBelegstelle(clean) ?? parseBelegstelle(clean.replace(SUFFIX_RE, ''));
}
