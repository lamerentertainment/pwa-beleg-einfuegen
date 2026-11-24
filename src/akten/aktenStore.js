// Die verknüpften Akten: je ein Ordner oder eine ZIP-Datei mit den Original-PDF, unter einem
// selbst gewählten Kurznamen. Zugriff über die File System Access API (nur Chrome/Edge).
//
// Die Dateien bleiben, wo sie sind: Der Browser behält nur die Erlaubnis, sie zu lesen (ein
// FileSystemDirectoryHandle bzw. FileSystemFileHandle in IndexedDB), nie eine Kopie. Von einer
// ZIP-Datei wird nur das Inhaltsverzeichnis gelesen; eine PDF wird erst beim Öffnen im Speicher
// entpackt. Nach einem Neustart des Browsers muss die Erlaubnis mit einem Klick bestätigt werden.
//
// Grundlage: iusable_anonymization src/utils/aktenOrdner.js (dort eine Akte pro Fall).

import { markRaw, reactive } from 'vue';
import { buildIndex, findBeleg } from './belegstelle.js';
import { findVerzeichnisFiles, mergeVerzeichnisse, pdfLines, readVerzeichnis, selectVerzeichnisse } from './aktenverzeichnis.js';
import { extractZipEntry, readZipDirectory } from './zipReader.js';
import { nameFromHandle, parseEingabe, uniqueName } from './namen.js';

const DB_NAME = 'akten';
const STORE = 'akten';
const ACTIVE_KEY = 'akten.aktiv';

// --- IndexedDB -------------------------------------------------------------------------------

let dbPromise = null;

function openDb() {
    dbPromise ||= new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
}

async function run(mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = action(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
    });
}

function save(akte) {
    if (akte.temporary) return Promise.resolve();
    const { id, name, handle, addedAt, copy = null } = akte;
    // copy ist im reaktiven Objekt ein Proxy, den IndexedDB nicht speichern kann
    return run('readwrite', s => s.put({ id, name, handle, addedAt, copy: copy ? { ...copy } : null }));
}

// --- Zustand ---------------------------------------------------------------------------------

/**
 * @typedef {object} Akte
 * @property {string} id
 * @property {string} name Kurzname, unter dem Links die Akte finden ("ST.2026.123")
 * @property {FileSystemDirectoryHandle|FileSystemFileHandle} handle Ordner oder ZIP-Datei
 * @property {number} addedAt
 * @property {{source: string, bytes: number, files: number, at: number}|null} [copy] Kopie im
 *   App-Speicher (OPFS) statt Verknüpfung; `handle` zeigt dann auf die Kopie
 * @property {'granted'|'prompt'|'denied'|null} permission
 * @property {boolean} reading
 * @property {{entries: Array, unrecognized: string[], excerpts: string[]}|null} index
 * @property {string|null} error
 */

// --- Zugriff auf Laufwerke ------------------------------------------------------------------
//
// «Lokal» heisst: kein Internet. Ordner und ZIP-Dateien auf diesem Rechner und auf Netzlaufwerken
// im Intranet liest der Browser über das Betriebssystem, nicht über das Netz der App; der
// Torwächter sieht diese Zugriffe nicht. Wer auch das nicht will, sperrt sie hier: Dann gehen nur
// noch Kopien im App-Speicher und die Beispielakte. Ob ein Ordner auf einem Netzlaufwerk liegt,
// verrät der Browser nicht; gesperrt werden deshalb alle verknüpften Ordner und ZIP-Dateien.

const LAUFWERKE_KEY = 'akten.laufwerke';

function readLaufwerke() {
    try {
        return localStorage.getItem(LAUFWERKE_KEY) !== 'gesperrt';
    } catch {
        return true;
    }
}

export const laufwerke = reactive({ an: readLaufwerke() });

/** Akte liegt auf einem Laufwerk (nicht im App-Speicher) und der Zugriff ist gesperrt. */
export const laufwerkGesperrt = akte => !laufwerke.an && !!akte && !akte.copy && !akte.temporary;

/** Zugriff auf Laufwerke an- oder abstellen (gemerkt). */
export async function setLaufwerke(an) {
    laufwerke.an = an;
    try {
        localStorage.setItem(LAUFWERKE_KEY, an ? 'an' : 'gesperrt');
    } catch {
        // gilt bis zum Neuladen
    }
    for (const akte of akten.list) {
        if (akte.copy || akte.temporary) continue;
        if (!an) {
            // Eingelesenes vergessen: nichts mehr aus dem Laufwerk anzeigen oder öffnen
            Object.assign(akte, { index: null, verzeichnis: undefined, error: null });
            indexes.delete(akte.id);
        } else {
            akte.permission = await permission(akte.handle).catch(() => 'prompt');
            if (akte.permission === 'granted') await readAkte(akte);
        }
    }
}

export const akten = reactive({
    supported: typeof window !== 'undefined' && 'showDirectoryPicker' in window,
    loaded: false,
    /** @type {Akte[]} */
    list: [],
    activeId: null,
});

function readActive() {
    try {
        return localStorage.getItem(ACTIVE_KEY);
    } catch {
        return null;
    }
}

function writeActive(id) {
    try {
        if (id) localStorage.setItem(ACTIVE_KEY, id);
        else localStorage.removeItem(ACTIVE_KEY);
    } catch {
        // Ohne Speicher gilt die Wahl nur bis zum Neuladen
    }
}

const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true });

function wrap(record) {
    return reactive({ ...record, permission: null, reading: false, index: null, error: null });
}

export function getAkte(id) {
    return akten.list.find(a => a.id === id) ?? null;
}

export function activeAkte() {
    return getAkte(akten.activeId);
}

/** Die Akte zu einem Kurznamen (gross/klein egal), oder null. */
export function findAkteByName(name) {
    const key = String(name ?? '').trim().toLocaleLowerCase('de');
    if (!key) return null;
    return akten.list.find(a => a.name.toLocaleLowerCase('de') === key) ?? null;
}

export function setActive(id) {
    akten.activeId = getAkte(id) ? id : (akten.list[0]?.id ?? null);
    writeActive(akten.activeId);
}

/** Liest die gespeicherten Akten; eine Akte mit noch gültiger Erlaubnis wird gleich eingelesen. */
export async function loadAkten() {
    if (!akten.supported) {
        akten.loaded = true;
        return;
    }
    const records = await run('readonly', s => s.getAll());
    akten.list = records.map(wrap).sort(byName);
    setActive(readActive());
    akten.loaded = true;
    await Promise.all(akten.list.map(async akte => {
        if (laufwerkGesperrt(akte)) return;
        akte.permission = await permission(akte.handle).catch(() => 'prompt');
        if (akte.permission === 'granted') await readAkte(akte);
    }));
}

// --- Verknüpfen ------------------------------------------------------------------------------

export function isZip(handle) {
    return handle?.kind === 'file';
}

async function pick(kind) {
    if (!laufwerke.an) {
        throw new Error('Der Zugriff auf Laufwerke ist gesperrt (oben «Laufwerke»). Zum Verknüpfen oder Kopieren zuerst wieder erlauben.');
    }
    if (kind === 'zip') {
        const [handle] = await window.showOpenFilePicker({
            id: 'akten',
            types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }],
        });
        return handle;
    }
    return window.showDirectoryPicker({ id: 'akten', mode: 'read' });
}

/**
 * Lässt einen Ordner ('ordner') oder eine ZIP-Datei ('zip') wählen und legt sie als neue Akte an.
 * Wirft AbortError, wenn der Dialog abgebrochen wird.
 */
export async function addAkte(kind) {
    return createAkte(await pick(kind));
}

/** Nur den Dialog zeigen (für den Ablauf mit Kopie: erst wählen, dann messen, dann anlegen). */
export const pickAkte = pick;

/**
 * Legt eine Akte zu einem gewählten Ordner bzw. einer ZIP-Datei an.
 * @param {FileSystemHandle} handle
 * @param {{copy?: {files: Array, bytes: number}, onProgress?: Function, signal?: AbortSignal}} [options]
 *   `copy`: vorher mit measureAkte ermittelt; dann wird der Inhalt in den App-Speicher kopiert
 */
export async function createAkte(handle, { copy = null, onProgress, signal } = {}) {
    const id = crypto.randomUUID();
    const record = { id, name: uniqueName(nameFromHandle(handle), akten.list), handle, addedAt: Date.now() };
    if (copy) {
        record.handle = await copyToStorage(id, handle, copy.files, { onProgress, signal });
        record.copy = { source: handle.name, bytes: copy.bytes, files: copy.files.length, at: Date.now() };
    }
    const akte = wrap(record);
    await save(akte);
    akten.list = [...akten.list, akte].sort(byName);
    setActive(akte.id);
    akte.permission = 'granted';
    await readAkte(akte);
    return akte;
}

/** Ordner bzw. ZIP-Datei einer Akte ersetzen (verschoben, neue Fassung). */
export async function replaceHandle(akte, kind) {
    akte.handle = await pick(kind);
    await save(akte);
    akte.permission = 'granted';
    await readAkte(akte, true);
}

/** Kurzname ändern; gibt den tatsächlich gesetzten (eindeutigen) Namen zurück. */
export async function renameAkte(akte, name) {
    akte.name = uniqueName(name, akten.list, akte.id);
    await save(akte);
    akten.list = [...akten.list].sort(byName);
    return akte.name;
}

/** Löst die Verknüpfung. Die Dateien selbst bleiben unberührt. */
export async function removeAkte(akte) {
    if (!akte.temporary) await run('readwrite', s => s.delete(akte.id));
    if (akte.copy) await deleteCopy(akte.id).catch(err => console.warn('[akten] Kopie löschen', err));
    indexes.delete(akte.id);
    akten.list = akten.list.filter(a => a.id !== akte.id);
    if (akten.activeId === akte.id) setActive(null);
}

// --- Kopie im App-Speicher ---------------------------------------------------------------------
//
// Für Akten auf Netzlaufwerken: Der Inhalt wird in den privaten Dateispeicher des Browsers
// (Origin Private File System) kopiert. Danach braucht die Akte weder das Laufwerk noch eine
// Erlaubnis; die Kopie bleibt auf diesem Rechner, bis die Akte entfernt wird. Aus einem Ordner
// werden nur die PDF kopiert (mit ihren Unterordnern), eine ZIP-Datei als Ganzes.

export const copySupported = typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory;

/** Ab dieser Grösse fragt die App vor dem Kopieren nochmals nach. */
export const COPY_CONFIRM_BYTES = 200 * 1024 * 1024;

/**
 * Was kopiert würde: Dateien und Grösse.
 * @returns {Promise<{files: Array<{path: string, handle: FileSystemFileHandle, size: number}>, bytes: number}>}
 */
export async function measureAkte(handle) {
    if (isZip(handle)) {
        const file = await handle.getFile();
        return { files: [{ path: handle.name, handle, size: file.size }], bytes: file.size };
    }
    const files = [];
    for (const f of await listFiles(handle)) {
        if (!/\.pdf$/i.test(f.path)) continue;
        files.push({ ...f, size: (await f.handle.getFile()).size });
    }
    return { files, bytes: files.reduce((n, f) => n + f.size, 0) };
}

/** Freier Platz für den App-Speicher (Schätzung des Browsers), oder null. */
export async function freeStorage() {
    const est = await navigator.storage?.estimate?.().catch(() => null);
    return est?.quota ? est.quota - (est.usage ?? 0) : null;
}

async function copyRoot(create = true) {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle('akten', { create });
}

async function copyToStorage(id, handle, files, { onProgress, signal } = {}) {
    // Darum bitten, dass der Browser die Kopie nicht bei Platzmangel von sich aus löscht
    await navigator.storage.persist?.().catch(() => false);
    const target = await (await copyRoot()).getDirectoryHandle(id, { create: true });
    const total = files.reduce((n, f) => n + f.size, 0);
    let done = 0;
    try {
        for (const [i, f] of files.entries()) {
            if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
            const parts = f.path.split('/');
            let dir = target;
            for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
            const out = await dir.getFileHandle(parts.at(-1), { create: true });
            const writable = await out.createWritable();
            // Fortschritt laufend (eine grosse ZIP-Datei ist nur eine Datei), etwa alle 2 MB
            const report = (bytes, count) => onProgress?.({ files: count, totalFiles: files.length, bytes, totalBytes: total, path: f.path });
            let shown = done;
            let current = done;
            const counter = new TransformStream({
                transform(chunk, controller) {
                    current += chunk.byteLength;
                    if (current - shown > 2 * 1024 * 1024) report(shown = current, i);
                    controller.enqueue(chunk);
                },
            });
            await (await f.handle.getFile()).stream().pipeThrough(counter).pipeTo(writable, { signal });
            done += f.size;
            report(done, i + 1);
        }
    } catch (err) {
        await deleteCopy(id).catch(() => {});
        throw err;
    }
    return isZip(handle) ? target.getFileHandle(handle.name) : target;
}

async function deleteCopy(id) {
    await (await copyRoot(false)).removeEntry(id, { recursive: true });
}

// --- Beispielakte ----------------------------------------------------------------------------

export const BEISPIEL_ID = 'beispiel';

// Ordner-Ersatz für die mitgelieferte Beispielakte (public/beispiele/akte): dieselben Methoden wie
// ein FileSystemDirectoryHandle, die Dateien kommen von der App selbst (offline aus dem Speicher).
function beispielHandle(paths) {
    const file = path => ({
        kind: 'file',
        name: path.split('/').pop(),
        async getFile() {
            const response = await fetch(`/beispiele/akte/${path.split('/').map(encodeURIComponent).join('/')}`);
            if (!response.ok) throw new Error(`Beispieldatei fehlt: ${path}`);
            return new File([await response.blob()], this.name, { type: 'application/pdf', lastModified: 1 });
        },
    });
    function dir(name, prefix) {
        return {
            kind: 'directory',
            name,
            async queryPermission() { return 'granted'; },
            async requestPermission() { return 'granted'; },
            async* entries() {
                const subdirs = new Set();
                for (const path of paths) {
                    if (!path.startsWith(prefix)) continue;
                    const rest = path.slice(prefix.length);
                    const slash = rest.indexOf('/');
                    if (slash < 0) yield [rest, file(path)];
                    else subdirs.add(rest.slice(0, slash));
                }
                for (const sub of subdirs) yield [sub, dir(sub, `${prefix}${sub}/`)];
            },
        };
    }
    return dir('Beispielakte', '');
}

/** Verknüpft die mitgelieferte Beispielakte (nur bis zum Neuladen, nichts wird gespeichert). */
export async function addBeispielAkte() {
    let akte = getAkte(BEISPIEL_ID);
    if (!akte) {
        const response = await fetch('/beispiele/akte/index.json');
        if (!response.ok) throw new Error('Die Beispielakte ist nicht verfügbar.');
        akte = wrap({ id: BEISPIEL_ID, name: 'Beispielakte', handle: beispielHandle(await response.json()), addedAt: Date.now() });
        akte.temporary = true;
        akten.list = [...akten.list, akte].sort(byName);
    }
    akten.activeId = akte.id; // nicht merken: nach dem Neuladen gibt es sie nicht mehr
    akte.permission = 'granted';
    if (!akte.index) await readAkte(akte);
    return akte;
}

// --- Erlaubnis und Einlesen ------------------------------------------------------------------

/**
 * 'granted', 'prompt' oder 'denied'. Mit `request` wird gefragt (geht nur aus einem Klick heraus).
 */
export async function permission(handle, request = false) {
    const opts = { mode: 'read' };
    let state = await handle.queryPermission(opts);
    if (state === 'prompt' && request) state = await handle.requestPermission(opts);
    return state;
}

/** Erlaubnis erfragen (aus einem Klick) und die Akte einlesen. */
export async function allowAkte(akte) {
    akte.error = null;
    if (laufwerkGesperrt(akte)) return;
    try {
        akte.permission = await permission(akte.handle, true);
        if (akte.permission === 'granted') await readAkte(akte);
    } catch (err) {
        akte.error = aktenError(err);
    }
}

/** Fehlertext beim Lesen der Akten. */
export function aktenError(err, path = '') {
    if (err?.name === 'NotFoundError') {
        return 'Der Ordner bzw. die ZIP-Datei wurde nicht mehr gefunden (verschoben oder umbenannt?). Bitte neu wählen.';
    }
    if (err?.name === 'NotAllowedError') return 'Der Zugriff ist abgelaufen. Bitte erneut erlauben.';
    if (err?.name === 'ZipError') {
        return {
            notZip: `«${path || 'Die Datei'}» ist keine ZIP-Datei (oder beschädigt).`,
            corrupt: 'Die ZIP-Datei ist beschädigt.',
            encrypted: `«${path}» ist in der ZIP-Datei verschlüsselt und kann nicht geöffnet werden.`,
            method: `«${path}» ist in der ZIP-Datei mit einem nicht unterstützten Verfahren komprimiert.`,
        }[err.code] ?? err.message;
    }
    return err?.message ?? String(err);
}

// Eingelesene Akten, damit nicht jeder Aufruf den Ordner erneut durchgeht
const indexes = new Map();

async function listFiles(dir, prefix = '', out = []) {
    for await (const [name, handle] of dir.entries()) {
        // Versteckte Dateien und Office-Sperrdateien ("~$Akte.docx")
        if (name.startsWith('.') || name.startsWith('~$')) continue;
        const path = prefix + name;
        if (handle.kind === 'directory') await listFiles(handle, `${path}/`, out);
        else out.push({ path, handle });
    }
    return out;
}

// Dateien einer ZIP-Datei; `handle` ist jeweils {zip, entry} für extractZipEntry
async function listZip(handle, zipFile) {
    return (await readZipDirectory(zipFile))
        // macOS legt Ressourcen-Dateien bei ("__MACOSX/…", "._Akte.pdf")
        .filter(entry => !entry.path.startsWith('__MACOSX/') && !/(^|\/)\./.test(entry.path))
        .map(entry => ({ path: entry.path, handle: { zip: handle, entry } }));
}

/**
 * Liest Ordner (mit Unterordnern) oder ZIP-Datei in ein Verzeichnis der Belege. Zwischengespeichert
 * bis `refresh`, bei einer ZIP-Datei auch, bis sie sich auf der Festplatte ändert (die Positionen
 * der Einträge würden sonst nicht mehr stimmen).
 */
async function indexOf(akte, refresh = false) {
    const zipFile = isZip(akte.handle) ? await akte.handle.getFile() : null;
    const cached = indexes.get(akte.id);
    if (!refresh && cached && cached.handle === akte.handle
        && (!zipFile || cached.zipModified === zipFile.lastModified)) return cached.index;
    const files = zipFile ? await listZip(akte.handle, zipFile) : await listFiles(akte.handle);
    const index = buildIndex(files);
    index.verzeichnisFiles = findVerzeichnisFiles(files);
    indexes.set(akte.id, { handle: akte.handle, index, zipModified: zipFile?.lastModified });
    return index;
}

/** Akte (neu) einlesen; Fehler landen in `akte.error`. */
export async function readAkte(akte, refresh = false) {
    if (laufwerkGesperrt(akte)) return;
    akte.reading = true;
    akte.error = null;
    try {
        akte.index = await indexOf(akte, refresh);
        loadVerzeichnis(akte);
    } catch (err) {
        akte.error = aktenError(err);
        if (err?.name === 'NotAllowedError') akte.permission = 'prompt';
    } finally {
        akte.reading = false;
    }
}

// --- Belegstelle finden und öffnen -----------------------------------------------------------

/**
 * Sucht eine Belegstelle in einer Akte.
 * @param {Akte|null} akte
 * @param {string} text die Belegstelle ("pag. 10.1.7")
 * @param {{request?: boolean, refresh?: boolean}} [options] `request`: Erlaubnis erfragen (nur aus
 *   einem Klick); `refresh`: Akte neu einlesen
 * @returns {Promise<{status: 'ok'|'notABeleg'|'unsupported'|'noAkte'|'needsPermission'|'notFound',
 *   beleg?: object, hit?: object}>} wirft, wenn die Akte nicht gelesen werden kann
 */
export async function locateBeleg(akte, text, { request = false, refresh = false } = {}) {
    const beleg = parseEingabe(text);
    if (!beleg) return { status: 'notABeleg' };
    if (!akten.supported) return { status: 'unsupported', beleg };
    if (!akte) return { status: 'noAkte', beleg };
    if (laufwerkGesperrt(akte)) return { status: 'laufwerkGesperrt', beleg };
    // Ohne Klick wirft requestPermission (SecurityError): dann mit einem Knopf fragen
    akte.permission = await permission(akte.handle, request).catch(() => 'prompt');
    if (akte.permission !== 'granted') return { status: 'needsPermission', beleg };
    const index = await indexOf(akte, refresh);
    akte.index = index;
    if (akte.verzeichnis === undefined) loadVerzeichnis(akte);
    const hit = findBeleg(index, beleg);
    return hit ? { status: 'ok', beleg, hit } : { status: 'notFound', beleg };
}

// --- Aktenverzeichnis ------------------------------------------------------------------------

const verzeichnisse = new Map(); // akte.id → {key, value}

/**
 * Liest die Aktenverzeichnisse einer Akte (falls vorhanden) nach `akte.verzeichnis`:
 * null (keines) oder {status: 'loading'|'ok'|'empty'|'error', path, files?, data?, error?}.
 * `path` nennt die gelesenen Dateien, `files` die verwendeten.
 */
export async function loadVerzeichnis(akte) {
    const files = akte.index?.verzeichnisFiles ?? [];
    if (!files.length) {
        akte.verzeichnis = null;
        return;
    }
    let path = files.map(f => f.path).join(', ');
    try {
        const outers = await Promise.all(files.map(f => (f.handle.zip ?? f.handle).getFile()));
        const key = files.map((f, i) => `${f.path}@${outers[i].lastModified}`).join('|');
        const cached = verzeichnisse.get(akte.id);
        if (cached?.key === key) {
            akte.verzeichnis = cached.value;
            return;
        }
        if (akte.verzeichnis?.status !== 'ok') akte.verzeichnis = { status: 'loading', path };
        const parts = [];
        for (const [i, file] of files.entries()) {
            const source = file.handle;
            const blob = source.zip ? await extractZipEntry(outers[i], source.entry, 'application/pdf') : outers[i];
            parts.push(readVerzeichnis(await pdfLines(blob)));
        }
        const used = selectVerzeichnisse(parts);
        const data = mergeVerzeichnisse(used.map(i => parts[i]));
        if (used.length) path = used.map(i => files[i].path).join(', ');
        const value = {
            status: data.count ? 'ok' : 'empty',
            path,
            files: markRaw(used.length ? used.map(i => files[i]) : files.slice(0, 1)),
            data: markRaw(data),
        };
        verzeichnisse.set(akte.id, { key, value });
        akte.verzeichnis = value;
    } catch (err) {
        console.warn('[aktenverzeichnis]', err);
        akte.verzeichnis = { status: 'error', path, error: aktenError(err, path) };
    }
}

/** Seitenzahl einer PDF. */
export async function pageCount(blob) {
    // pdf.js erst laden, wenn es gebraucht wird (nur bei Dateien ohne Endbeleg im Namen)
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `/vendor/pdfjs-${pdfjsLib.version}/pdf.worker.min.mjs`;
    const loadingTask = pdfjsLib.getDocument({ data: await blob.arrayBuffer() });
    try {
        return (await loadingTask.promise).numPages;
    } finally {
        // pdf.js 6: nur die Ladeaufgabe gibt den Worker frei (das Dokument hat kein destroy())
        loadingTask.destroy();
    }
}

// Geöffnete PDF je Eintrag: {url, lastModified, blob, pages}. Aus einem Ordner ist der Blob die
// Datei selbst (keine Kopie); aus einer ZIP-Datei wird er im Speicher entpackt, davon bleiben nur
// die letzten paar. Wiederverwendet, solange die Datei (bzw. ZIP) unverändert ist.
const opened = new WeakMap();
const unpacked = [];
const MAX_UNPACKED = 4;

function keepUnpacked(entry) {
    const at = unpacked.indexOf(entry);
    if (at >= 0) unpacked.splice(at, 1);
    unpacked.push(entry);
    while (unpacked.length > MAX_UNPACKED) {
        const old = unpacked.shift();
        URL.revokeObjectURL(opened.get(old)?.url);
        opened.delete(old);
    }
}

/**
 * Blob-URL der Datei, die einen Beleg enthält, für den PDF-Viewer (`#page=` anhängen).
 * @param {{entry: object, page: number, checkPages: boolean}} hit von findBeleg
 * @returns {Promise<{url: string}|{pages: number}>} `pages`, wenn die Datei zu wenige Seiten hat
 */
export async function belegUrl(hit) {
    const source = hit.entry.handle;
    const file = await (source.zip ?? source).getFile();
    let pdf = opened.get(hit.entry);
    if (pdf?.lastModified !== file.lastModified) {
        if (pdf) URL.revokeObjectURL(pdf.url);
        const blob = source.zip ? await extractZipEntry(file, source.entry, 'application/pdf') : file;
        pdf = { url: URL.createObjectURL(blob), lastModified: file.lastModified, blob, pages: null };
        opened.set(hit.entry, pdf);
    }
    if (source.zip) keepUnpacked(hit.entry);
    if (hit.checkPages) {
        pdf.pages ??= await pageCount(pdf.blob);
        if (hit.page > pdf.pages) return { pages: pdf.pages };
    }
    return { url: pdf.url };
}
