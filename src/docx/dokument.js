// Das geöffnete Dokument: eine Word-Datei oder eingefügter Text. Es lebt nur im Arbeitsspeicher.

import { markRaw, reactive } from 'vue';
import { readDocx, textDocument } from './readDocx.js';

export const dokument = reactive({
    /** Dateiname oder «Eingefügter Text» */
    name: '',
    /** 'docx' | 'text' */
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
