// Das geöffnete Dokument: eine Word-Datei oder eingefügter Text. Es lebt nur im Arbeitsspeicher.

import { markRaw, reactive } from 'vue';
import { readDocx, textDocument } from './readDocx.js';
import { readHtml } from './readHtml.js';

export const dokument = reactive({
    /** Dateiname oder «Eingefügter Text» */
    name: '',
    /** 'docx' | 'html' | 'text' */
    source: null,
    /** Modell aus readDocx.js (nicht reaktiv: gross und unveränderlich) */
    doc: null,
    loading: false,
    error: '',
});

let current = 0;

/** Öffnet eine .docx-Datei (File/Blob). */
export async function openDocx(file, name = file.name) {
    const call = ++current;
    Object.assign(dokument, { loading: true, error: '' });
    try {
        const doc = await readDocx(file);
        if (call !== current) return;
        Object.assign(dokument, { name, source: 'docx', doc: markRaw(doc) });
    } catch (err) {
        if (call !== current) return;
        dokument.error = err.name === 'DocxError' ? err.message : `Die Datei konnte nicht gelesen werden: ${err.message}`;
        console.warn('[dokument]', err);
    } finally {
        if (call === current) dokument.loading = false;
    }
}

/** Zeigt eingefügten Text (Ctrl+V) als Dokument. */
export function openText(text) {
    current++;
    const doc = textDocument(text);
    if (!doc.paragraphs.length) return;
    Object.assign(dokument, { name: 'Eingefügter Text', source: 'text', doc: markRaw(doc), loading: false, error: '' });
}

/**
 * Zeigt den Inhalt der Zwischenablage (Ctrl+V, Ziehen, Knopf). Aus Word kommt HTML mit Farben,
 * Nummern und Fussnoten; ohne brauchbares HTML gilt der reine Text.
 * @param {{html?: string, text?: string}} data
 * @returns {boolean} ob etwas angezeigt wird
 */
export function openClipboard({ html = '', text = '' }) {
    if (html.trim()) {
        try {
            const doc = readHtml(html);
            if (doc.paragraphs.some(p => p.text.trim())) {
                current++;
                Object.assign(dokument, { name: 'Eingefügter Text', source: 'html', doc: markRaw(doc), loading: false, error: '' });
                return true;
            }
        } catch (err) {
            console.warn('[dokument] HTML aus der Zwischenablage', err);
        }
    }
    if (!text.trim()) return false;
    openText(text);
    return true;
}

/** Lädt das mitgelieferte Beispiel-Zirkulationsblatt. */
export async function openBeispiel() {
    const response = await fetch('/beispiele/Zirkulationsblatt.docx');
    if (!response.ok) {
        dokument.error = 'Das Beispiel ist nicht verfügbar.';
        return;
    }
    await openDocx(await response.blob(), 'Zirkulationsblatt (Beispiel).docx');
}

export function closeDokument() {
    current++;
    Object.assign(dokument, { name: '', source: null, doc: null, loading: false, error: '' });
}
