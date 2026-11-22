// Zustand der PDF-Ansicht am rechten Rand (BelegViewer.vue), gemeinsam für alles, was eine
// Belegstelle öffnet: die Suche, die Aktenübersicht und Links (#akte=…&b=…).
//
// Grundlage: iusable_anonymization src/utils/belegViewer.js (dort pro Fall statt pro Akte).

import { reactive } from 'vue';
import { activeAkte, aktenError, belegUrl, findAkteByName, getAkte, locateBeleg } from './aktenStore.js';

export const belegViewer = reactive({
    open: false,
    // 'loading' | 'ok' | 'notABeleg' | 'unsupported' | 'noAkte' | 'unknownAkte' | 'needsPermission'
    // | 'notFound' | 'tooFewPages' | 'error'
    status: null,
    akteId: null,
    // Kurzname aus einem Link, der zu keiner Akte passt (status 'unknownAkte')
    akteName: '',
    text: '',
    label: '',
    beleg: null,
    path: '',
    page: 0,
    pages: 0,
    url: '',
    error: '',
    // Breite in px; App.vue macht dafür Platz, damit der Inhalt daneben sichtbar und klickbar bleibt
    width: 0,
});

let current = 0;

/**
 * Zeigt eine Belegstelle. Am besten aus einem Klick aufrufen: Dann wird eine fehlende Erlaubnis
 * für den Ordner gleich erfragt.
 * @param {string|null} akteId ohne: die gewählte Akte
 * @param {string} text "pag. 10.1.7", "Reg. 2 Bel. 205", …
 * @param {{refresh?: boolean}} [options] Akte zuerst neu einlesen
 */
export async function showBeleg(akteId, text, { refresh = false } = {}) {
    const call = ++current;
    const akte = akteId ? getAkte(akteId) : activeAkte();
    Object.assign(belegViewer, {
        open: true, status: 'loading', akteId: akte?.id ?? null, akteName: '', text, label: text, beleg: null,
        path: '', page: 0, pages: 0, url: '', error: '',
    });
    try {
        const found = await locateBeleg(akte, text, { request: true, refresh });
        if (call !== current) return;
        Object.assign(belegViewer, { label: found.beleg?.label ?? text, beleg: found.beleg ?? null });
        if (found.status !== 'ok') {
            belegViewer.status = found.status;
            return;
        }
        Object.assign(belegViewer, { path: found.hit.entry.path, page: found.hit.page });
        const file = await belegUrl(found.hit);
        if (call !== current) return;
        if (file.url) Object.assign(belegViewer, { status: 'ok', url: file.url });
        else Object.assign(belegViewer, { status: 'tooFewPages', pages: file.pages });
    } catch (err) {
        if (call !== current) return;
        Object.assign(belegViewer, { status: 'error', error: aktenError(err, belegViewer.path) });
        console.warn('[belegViewer]', err);
    }
}

/**
 * Zeigt eine ganze Datei der Akte ab Seite 1, etwa das Aktenverzeichnis.
 * @param {string} akteId
 * @param {{path: string, handle: object}} file
 * @param {string} label
 */
export async function showDatei(akteId, file, label) {
    const call = ++current;
    Object.assign(belegViewer, {
        open: true, status: 'loading', akteId, akteName: '', text: label, label, beleg: null,
        path: file.path, page: 1, pages: 0, url: '', error: '',
    });
    try {
        const { url } = await belegUrl({ entry: file, page: 1, checkPages: false });
        if (call === current) Object.assign(belegViewer, { status: 'ok', url });
    } catch (err) {
        if (call !== current) return;
        Object.assign(belegViewer, { status: 'error', error: aktenError(err, file.path) });
    }
}

/**
 * Öffnet einen Link (#akte=…&b=…). Ohne Klick kann die Erlaubnis für den Ordner nicht erfragt
 * werden; dann zeigt der Viewer einen Knopf dafür.
 * @param {{akte: string|null, text: string}} link von parseBelegLink
 */
export function showLink(link) {
    if (link.akte) {
        const akte = findAkteByName(link.akte);
        if (!akte) {
            current++;
            Object.assign(belegViewer, {
                open: true, status: 'unknownAkte', akteId: null, akteName: link.akte, text: link.text,
                label: link.beleg?.label ?? link.text, beleg: link.beleg, path: '', page: 0, url: '', error: '',
            });
            return;
        }
        return showBeleg(akte.id, link.text);
    }
    return showBeleg(null, link.text);
}

/** Dieselbe Belegstelle nochmals, etwa nach dem Erlauben oder Neu-Einlesen. */
export function retryBeleg(options) {
    return showBeleg(belegViewer.akteId, belegViewer.text, options);
}

export function closeBeleg() {
    current++;
    belegViewer.open = false;
}
