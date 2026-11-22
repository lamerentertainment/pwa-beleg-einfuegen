// Das geöffnete Dokument: eine Word- oder PDF-Datei oder eingefügter Text. Es lebt nur im Arbeitsspeicher.

import { markRaw, reactive } from 'vue';
import { readDocx, textDocument } from './readDocx.js';
import { readHtml } from './readHtml.js';
import { readPdf } from './readPdf.js';

export const dokument = reactive({
    /** Dateiname oder «Eingefügter Text» */
    name: '',
    /** 'docx' | 'pdf' | 'html' | 'text' */
    source: null,
    /** Modell aus readDocx.js (nicht reaktiv: gross und unveränderlich) */
    doc: null,
    loading: false,
    /** Was gerade läuft (Anzeige während loading) */
    loadingText: '',
    error: '',
    /** Fehler war eine gescannte PDF ohne Text (dann Hinweis auf pdf.einfuegen.ch) */
    errorScan: false,
});

/** Texterkennung für gescannte PDF (PDF einfügen, eigene App) */
export const OCR_URL = 'https://pdf.einfuegen.ch';

// Einen Frame zeichnen lassen, bevor gerechnet wird: sonst bleibt der Bildschirm stehen, bis alles
// fertig ist, und die App wirkt abgestürzt.
const paint = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

let current = 0;

/** Öffnet eine .docx-Datei (File/Blob). */
export async function openDocx(file, name = file.name) {
    const call = ++current;
    Object.assign(dokument, { loading: true, loadingText: 'Dokument wird gelesen …', error: '', errorScan: false });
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

/** Öffnet eine PDF-Datei (nur ihre Textebene; gescannte PDF ohne Text werden gemeldet). */
export async function openPdf(file, name = file.name) {
    const call = ++current;
    Object.assign(dokument, { loading: true, loadingText: 'PDF wird gelesen …', error: '', errorScan: false });
    try {
        const doc = await readPdf(file, (page, pages) => {
            if (call === current && pages > 3) dokument.loadingText = `PDF wird gelesen … Seite ${page} von ${pages}`;
        });
        if (call !== current) return;
        Object.assign(dokument, { name, source: 'pdf', doc: markRaw(doc) });
    } catch (err) {
        if (call !== current) return;
        dokument.error = err.name === 'DocxError' ? err.message : `Die PDF konnte nicht gelesen werden: ${err.message}`;
        dokument.errorScan = !!err.scan;
        console.warn('[dokument]', err);
    } finally {
        if (call === current) dokument.loading = false;
    }
}

export const isPdf = file => file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name ?? '');
export const isDocx = file => /\.docx$/i.test(file?.name ?? '') || file?.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Öffnet eine abgelegte oder gewählte Datei (.docx oder .pdf). */
export function openFile(file) {
    if (isPdf(file)) return openPdf(file);
    if (isDocx(file)) return openDocx(file);
    dokument.error = `«${file.name}» lässt sich nicht öffnen: nur Word-Dateien (.docx) und PDF.`;
    return Promise.resolve();
}

/** Zeigt eingefügten Text (Ctrl+V) als Dokument. */
export function openText(text) {
    current++;
    const doc = textDocument(text);
    if (!doc.paragraphs.length) return;
    Object.assign(dokument, { name: 'Eingefügter Text', source: 'text', doc: markRaw(doc), loading: false, error: '', errorScan: false });
}

/** Enthält die Zwischenablage etwas, das sich anzeigen lässt? (schnell, ohne zu lesen) */
export const hasClipboardText = ({ html = '', text = '' }) => !!(html?.trim() || text?.trim());

/**
 * Zeigt den Inhalt der Zwischenablage (Ctrl+V, Ziehen, Knopf). Aus Word kommt HTML mit Farben,
 * Nummern und Fussnoten; ohne brauchbares HTML gilt der reine Text. Zeigt zuerst «Text wird
 * verarbeitet …» und rechnet erst danach (langer Text braucht auf einem Büro-PC einige Sekunden).
 * @param {{html?: string, text?: string}} data
 * @returns {Promise<boolean>} ob etwas angezeigt wird
 */
export async function openClipboard({ html = '', text = '' }) {
    html ??= '';
    text ??= '';
    if (!hasClipboardText({ html, text })) return false;
    const call = ++current;
    const long = html.length + text.length > 300_000;
    Object.assign(dokument, {
        loading: true,
        loadingText: long ? 'Langer Text wird verarbeitet – das kann einige Sekunden dauern …' : 'Text wird verarbeitet …',
        error: '',
    });
    await paint();
    if (call !== current) return false;
    if (html.trim()) {
        try {
            const doc = readHtml(html);
            if (doc.paragraphs.some(p => p.text.trim())) {
                Object.assign(dokument, { name: 'Eingefügter Text', source: 'html', doc: markRaw(doc), loading: false, error: '', errorScan: false });
                return true;
            }
        } catch (err) {
            console.warn('[dokument] HTML aus der Zwischenablage', err);
        }
    }
    const doc = textDocument(text);
    if (!doc.paragraphs.length) {
        dokument.loading = false;
        return false;
    }
    Object.assign(dokument, { name: 'Eingefügter Text', source: 'text', doc: markRaw(doc), loading: false, error: '', errorScan: false });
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
    Object.assign(dokument, { name: '', source: null, doc: null, loading: false, error: '', errorScan: false });
}
