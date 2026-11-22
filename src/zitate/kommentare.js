// Kommentare zu Gesetzesartikeln: Onlinekommentar (1. Priorität) und Glossagens (2. Priorität).
//
// Datenschutz: Die App fragt nie nach einzelnen Artikeln. Auf Wunsch lädt sie einmal die beiden
// öffentlichen Verzeichnisse aller Kommentare (Onlinekommentar: Schnittstelle /api/commentaries,
// Glossagens: sitemap.xml) und speichert sie in diesem Browser. Welche Artikel im Dokument stehen,
// verlässt den Rechner also nie; die Zuordnung geschieht lokal und funktioniert danach offline.
// Für das Laden wird kurz in den Modus «verbunden» gewechselt; der Torwächter lässt dabei nur
// genau diese zwei Adressen zu (public/sw-policy.js).

import { reactive } from 'vue';
import { connection, isBlocked, setMode } from '../net/connection.js';

const KEY = 'kommentare.verzeichnis';
export const OK_API = 'https://onlinekommentar.ch/api/commentaries';
export const GLOSSAGENS_SITEMAP = 'https://glossagens.ch/sitemap.xml';

function load() {
    try {
        const raw = localStorage.getItem(KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export const kommentare = reactive({
    /** {at, ok: {"stgb 123": url}, gl: {...}} oder null (noch nie geladen) */
    index: load(),
    status: 'idle', // 'idle' | 'laden' | 'fehler'
    progress: '',
    error: '',
});

/** Schlüssel «stgb 179quater» aus Erlass und Artikelnummer. */
export const kommentarKey = (law, article) => `${String(law).toLowerCase()} ${String(article).toLowerCase().replace(/^0+(?=\d)/, '')}`;

/**
 * Kommentar zu einem Artikel, Onlinekommentar vor Glossagens.
 * @returns {{quelle: 'Onlinekommentar'|'Glossagens', url: string}|null}
 */
export function kommentarFor(law, article, index = kommentare.index) {
    if (!index || !law || !article) return null;
    const key = kommentarKey(law, article);
    if (index.ok?.[key]) return { quelle: 'Onlinekommentar', url: index.ok[key] };
    if (index.gl?.[key]) return { quelle: 'Glossagens', url: index.gl[key] };
    return null;
}

// «Art. 321ter StGB», «Art. 2 Abs. 2 GwG», «Art. 85 und 86 ZGB», «Art. 1 CCC (Übereinkommen …)»;
// nicht: «Vorb. zu Art. 13-14a StHG», «Einleitung KGTG»
const OK_TITLE_RE = /^Art\.\s*(\d+[a-z]*)(?:\s+und\s+(\d+[a-z]*))?(.*?)\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöü]*)(?:\s*\(.*)?$/;

/** Einträge der Onlinekommentar-Schnittstelle → {"stgb 28": url}; ganze Artikel vor Teilen. */
export function parseOnlinekommentar(entries) {
    const out = {};
    const partial = new Set();
    for (const e of entries) {
        const m = OK_TITLE_RE.exec(String(e.title ?? '').trim());
        if (!m || !e.html_link) continue;
        const [, a, b, rest, law] = m;
        const isPart = /\S/.test(rest); // «Abs. 2», «lit. c»
        for (const art of [a, b].filter(Boolean)) {
            const key = kommentarKey(law, art);
            if (!out[key] || (partial.has(key) && !isPart)) {
                out[key] = e.html_link;
                if (isPart) partial.add(key);
                else partial.delete(key);
            }
        }
    }
    return out;
}

/** Glossagens-Sitemap → {"stgb 123": url} (nur Artikelseiten, nicht deren Unterseiten). */
export function parseGlossagens(xml) {
    const out = {};
    const re = /<loc>(https:\/\/glossagens\.ch\/kommentar\/([a-z0-9-]+)\/art-(\d+[a-z]*)\/)<\/loc>/g;
    for (const m of String(xml).matchAll(re)) out[kommentarKey(m[2], m[3])] = m[1];
    return out;
}

async function getJson(url) {
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit' });
    if (isBlocked(response)) throw new Error('Vom Torwächter blockiert.');
    if (!response.ok) throw new Error(`${new URL(url).host} antwortet mit ${response.status}.`);
    return response;
}

/**
 * Lädt die beiden Verzeichnisse (kurz im Modus «verbunden») und speichert sie im Browser.
 * War die App schon verbunden, bleibt sie es; sonst geht sie danach sofort zurück auf «lokal».
 */
export async function ladeKommentarVerzeichnisse() {
    if (kommentare.status === 'laden') return;
    Object.assign(kommentare, { status: 'laden', error: '', progress: 'Verbindung wird hergestellt …' });
    const wasConnected = connection.mode === 'verbunden';
    try {
        if (!wasConnected) await setMode('verbunden', { minutes: 5, reason: 'Kommentarverzeichnisse laden (Onlinekommentar, Glossagens)' });

        const entries = [];
        for (let page = 1, last = 1; page <= last && page <= 50; page++) {
            kommentare.progress = `Onlinekommentar: Seite ${page}${last > 1 ? ` von ${last}` : ''} …`;
            const data = await (await getJson(`${OK_API}?language=de&page=${page}`)).json();
            entries.push(...(data.data ?? []));
            last = data.meta?.last_page ?? 1;
        }
        kommentare.progress = 'Glossagens: Verzeichnis …';
        const xml = await (await getJson(GLOSSAGENS_SITEMAP)).text();

        const index = { at: Date.now(), ok: parseOnlinekommentar(entries), gl: parseGlossagens(xml) };
        kommentare.index = index;
        try {
            localStorage.setItem(KEY, JSON.stringify(index));
        } catch {
            // ohne Speicher gilt das Verzeichnis bis zum Neuladen
        }
        Object.assign(kommentare, { status: 'idle', progress: '' });
    } catch (err) {
        Object.assign(kommentare, { status: 'fehler', progress: '', error: err.message });
    } finally {
        if (!wasConnected) await setMode('lokal').catch(() => {});
    }
}

/** Gespeicherte Verzeichnisse löschen. */
export function vergissKommentarVerzeichnisse() {
    kommentare.index = null;
    try {
        localStorage.removeItem(KEY);
    } catch {
        // egal
    }
}
