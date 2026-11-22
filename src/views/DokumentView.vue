<script setup>
// Word- oder PDF-Datei oder eingefügten Text lesen, Belegstellen anklicken (Etappen 2–4).
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { ClipboardDocumentIcon, DocumentTextIcon, XMarkIcon } from '@heroicons/vue/24/outline';
import DocBlocks from '../components/DocBlocks.vue';
import TocTree from '../components/TocTree.vue';
import { activeAkte, addBeispielAkte, akten, laufwerkGesperrt, setActive } from '../akten/aktenStore.js';
import { showBeleg } from '../akten/belegViewer.js';
import { closeDokument, dokument, hasClipboardText, isDocx, isPdf, OCR_URL, openBeispiel, openClipboard, openFile } from '../docx/dokument.js';
import { findStellen, kontext, segment, stellenStatus } from '../docx/belege.js';
import { eintragLabel, findEintrag } from '../akten/aktenverzeichnis.js';
import { findCitationHits } from '../zitate/citations.js';
import { kommentare, kommentarFor, ladeKommentarVerzeichnisse } from '../zitate/kommentare.js';

const emit = defineEmits(['navigate']);
const fileInput = ref(null);
const dragging = ref(false);
const mode = ref('ganz'); // 'ganz' | 'ausschnitte'
const openNote = ref(null);
const pasteError = ref('');
const pasteZone = ref(null);

const doc = computed(() => dokument.doc);
const akte = computed(() => activeAkte());

// Belegstellen je Absatz (auch in Fussnoten und Tabellen), dazu Fundstellen (Bundesgerichtsentscheide,
// Gesetzesartikel; wie in pwa-pdf-einfuegen). Eine Fundstelle hat `url` statt `beleg`; wo sie eine
// Belegstelle überlappen würde, gilt die Belegstelle.
const marks = computed(() => {
    const out = {};
    for (const p of doc.value?.paragraphs ?? []) {
        const belege = findStellen(p.text);
        const zitate = findCitationHits(p.text).filter(z => !belege.some(b => z.start < b.end && b.start < z.end));
        const hits = [...belege, ...zitate].sort((a, b) => a.start - b.start);
        if (hits.length) out[p.id] = { hits, groups: segment(p, hits) };
    }
    return out;
});

const status = hit => (hit.beleg ? stellenStatus(akte.value?.index ?? null, hit.beleg) : 'zitat');

// Urteile und Gesetzesartikel im ganzen Dokument, je einmal mit Anzahl, in der Reihenfolge des Textes
const zitatGruppen = computed(() => {
    const paras = new Map((doc.value?.paragraphs ?? []).map(p => [p.id, p]));
    const byLabel = new Map();
    for (const [id, { hits }] of Object.entries(marks.value)) {
        hits.forEach((hit, i) => {
            if (!hit.url) return;
            const entry = byLabel.get(hit.label) ?? { ...hit, stellen: [] };
            entry.stellen.push({ key: `${id}:${i}`, note: Boolean(paras.get(id)?.note), ...kontext(paras.get(id)?.text ?? '', hit) });
            byLabel.set(hit.label, entry);
        });
    }
    const all = [...byLabel.values()];
    return { urteile: all.filter(z => z.kind !== 'artikel'), artikel: all.filter(z => z.kind === 'artikel') };
});

const SEKTIONEN = [
    { id: 'urteile', title: 'Urteile', site: 'bger.li', was: 'das Urteil auf bger.li' },
    { id: 'artikel', title: 'Gesetzesartikel', site: 'fedlex.admin.ch', was: 'den Artikel in der Fedlex-Suche' },
];
// Je Abschnitt: Vorschau (aus) und Hervorheben im Text (an); im Browser gemerkt
const zitatPrefs = reactive(Object.fromEntries(SEKTIONEN.map(({ id }) => [id, {
    vorschau: readPref(`dok.vorschau.${id}`) === '1',
    hl: readPref(`dok.hervorheben.${id}`) !== '0',
}])));
watch(zitatPrefs, prefs => {
    for (const [id, { vorschau, hl }] of Object.entries(prefs)) {
        writePref(`dok.vorschau.${id}`, vorschau ? '1' : '0');
        writePref(`dok.hervorheben.${id}`, hl ? '1' : '0');
    }
}, { deep: true });
const zitatAn = hit => zitatPrefs[hit.kind === 'artikel' ? 'artikel' : 'urteile'].hl;
// Kommentare zu den Artikeln (Verzeichnisse auf Wunsch einmal geladen, Suche lokal)
const kommentarFrage = ref(false);
async function kommentareLaden() {
    kommentarFrage.value = false;
    await ladeKommentarVerzeichnisse();
}
const kommentarStand = computed(() => (kommentare.index ? new Date(kommentare.index.at).toLocaleDateString('de-CH') : ''));
const kommentarAnzahl = computed(() => zitatGruppen.value.artikel.filter(z => kommentarFor(z.law, z.article)).length);

// Beschreibung aus dem Aktenverzeichnis der Akte (Tooltip über der Stelle)
function describe(hit) {
    const v = akte.value?.verzeichnis;
    const e = v?.status === 'ok' ? findEintrag(v.data, hit.beleg) : null;
    return e ? `${[eintragLabel(e), e.date, e.text].filter(Boolean).join(' · ')}` : '';
}

// Alle Belegstellen, je Beleg einmal, in Aktenreihenfolge; dazu jede Fundstelle im Text
const belegliste = computed(() => {
    const paras = new Map((doc.value?.paragraphs ?? []).map(p => [p.id, p]));
    const byLabel = new Map();
    for (const [id, { hits }] of Object.entries(marks.value)) {
        hits.forEach((hit, i) => {
            if (!hit.beleg) return;
            const entry = byLabel.get(hit.beleg.label) ?? { beleg: hit.beleg, stellen: [] };
            entry.stellen.push({ key: `${id}:${i}`, note: Boolean(paras.get(id)?.note), ...kontext(paras.get(id)?.text ?? '', hit) });
            byLabel.set(hit.beleg.label, entry);
        });
    }
    const key = b => `${b.series.startsWith('reg') ? 1 : 0} ${b.series.replace(/\d+/g, d => d.padStart(5, '0'))} ${String(b.n).padStart(6, '0')}`;
    const list = [...byLabel.values()]; // Reihenfolge der ersten Nennung im Text
    return belegSort.value === 'text' ? list : list.sort((a, b) => key(a.beleg).localeCompare(key(b.beleg)));
});

const vorschau = ref(readPref('dok.vorschau') === '1');
// Belegliste nach Aktennummer (Standard) oder nach Reihenfolge im Text
const belegSort = ref(readPref('dok.belegSort') === 'text' ? 'text' : 'nummer');
watch(belegSort, v => writePref('dok.belegSort', v));
const belegUeberschriften = ref(readPref('dok.belegUeberschriften') !== '0');
watch(belegUeberschriften, on => writePref('dok.belegUeberschriften', on ? '1' : '0'));

// Überschriftenpfad je Absatz («II. Erwägungen › 1. Beweiswürdigung»), auch in Tabellen; Absätze
// in Fussnoten gehören zu «Fussnoten»
const abschnittOf = computed(() => {
    const map = new Map();
    const path = [];
    let heading = null;
    const walk = blocks => {
        for (const b of blocks) {
            if (b.type === 'table') {
                b.rows.forEach(r => r.cells.forEach(c => walk(c.blocks)));
                continue;
            }
            if (b.level > 0) {
                path.length = b.level - 1;
                path[b.level - 1] = [b.number, b.text.trim()].filter(Boolean).join(' ');
                heading = b.id;
                continue;
            }
            const parts = path.filter(Boolean);
            map.set(b.id, { label: parts.join(' › '), last: parts.at(-1) ?? '', id: heading });
        }
    };
    walk(doc.value?.blocks ?? []);
    return map;
});

// Bei «Im Text»: vor dem ersten Beleg eines neuen Abschnitts dessen Überschrift (Beleg-Label → {label, id})
const belegUeberschrift = computed(() => {
    const out = new Map();
    if (belegSort.value !== 'text' || !belegUeberschriften.value || !doc.value?.headings.length) return out;
    let last = null;
    for (const entry of belegliste.value) {
        const pid = entry.stellen[0].key.split(':')[0];
        const sec = abschnittOf.value.get(pid) ?? { label: 'Fussnoten', last: 'Fussnoten', id: null };
        const path = sec.label || 'Vor der ersten Überschrift';
        // Angezeigt wird die letzte (zutreffendste) Überschrift, der ganze Pfad im Tooltip
        if (path !== last) out.set(entry.beleg.label, { ...sec, label: path, short: sec.last || path });
        last = path;
    }
    return out;
});
watch(vorschau, on => writePref('dok.vorschau', on ? '1' : '0'));
function readPref(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}
function writePref(key, value) {
    try { localStorage.setItem(key, value); } catch { /* egal */ }
}

// Klick auf die Zeile: zur nächsten Fundstelle springen (beim nächsten Klick zur übernächsten)
const cursor = new Map();
function nextStelle(entry) {
    const label = entry.beleg?.label ?? entry.label;
    const i = cursor.get(label) ?? 0;
    cursor.set(label, (i + 1) % entry.stellen.length);
    gotoStelle(entry.stellen[i].key);
}

let flashTimer = null;
async function gotoStelle(key) {
    const find = () => document.querySelector(`article [data-stelle="${key}"]`);
    let el = find();
    if (!el && mode.value !== 'ganz') {
        mode.value = 'ganz';
        await nextTick();
        el = find();
    }
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.querySelectorAll('.beleg-flash').forEach(e => e.classList.remove('beleg-flash'));
    void el.offsetWidth; // Animation neu starten
    el.classList.add('beleg-flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => el.classList.remove('beleg-flash'), 2200);
}

const counts = computed(() => {
    const all = Object.values(marks.value).flatMap(m => m.hits).filter(h => h.beleg);
    return { total: all.length, fehlt: all.filter(h => status(h) === 'fehlt').length };
});

// Ausschnitte: Absätze (und Tabellen) mit Belegstellen, je mit dem Pfad der Überschriften darüber.
// Ein Absatz zählt auch, wenn erst seine Fussnote eine Belegstelle enthält.
function hasStelle(block) {
    if (block.type === 'table') return block.rows.some(r => r.cells.some(c => c.blocks.some(hasStelle)));
    if (marks.value[block.id]?.hits.some(h => h.beleg)) return true;
    return block.runs.some(r => r.ref && doc.value.notes.get(r.ref.key)?.blocks.some(hasStelle));
}

const ausschnitte = computed(() => {
    if (!doc.value) return [];
    const path = [];
    const out = [];
    for (const block of doc.value.blocks) {
        if (block.type === 'p' && block.level > 0) {
            path.length = block.level - 1;
            path[block.level - 1] = [block.number, block.text.trim()].filter(Boolean).join(' ');
            continue;
        }
        if (!hasStelle(block)) continue;
        const label = path.filter(Boolean).join(' › ');
        const last = out.at(-1);
        if (last && last.label === label && last.next === block) last.blocks.push(block);
        else out.push({ label, blocks: [block] });
        out.at(-1).next = doc.value.blocks[doc.value.blocks.indexOf(block) + 1];
    }
    return out;
});

// Inhaltsverzeichnis als Baum (Ebenen aus den Überschriften); Unterabschnitte zu Beginn zugeklappt
const toc = computed(() => {
    const root = [];
    const stack = [];
    for (const h of doc.value?.headings ?? []) {
        const node = { ...h, children: [] };
        while (stack.length && stack.at(-1).level >= h.level) stack.pop();
        (stack.at(-1)?.children ?? root).push(node);
        stack.push(node);
    }
    return root;
});
const tocOpen = reactive(new Set());
watch(doc, () => tocOpen.clear());
const tocHasChildren = computed(() => toc.value.some(n => n.children.length));
function tocAlle(open) {
    tocOpen.clear();
    if (!open) return;
    const walk = nodes => nodes.forEach(n => { if (n.children.length) { tocOpen.add(n.id); walk(n.children); } });
    walk(toc.value);
}

const notes = computed(() => [...(doc.value?.notes.values() ?? [])].sort((a, b) => a.number - b.number));

function onBeleg(hit) {
    showBeleg(akten.activeId, hit.beleg.label);
}

function jump(id) {
    mode.value = 'ganz';
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
}

// --- Öffnen ----------------------------------------------------------------------------------

function pickFile() {
    fileInput.value.value = '';
    fileInput.value.click();
}

function onFile(event) {
    const file = event.target.files?.[0];
    if (file) openFile(file);
}

function onDrop(event) {
    dragging.value = false;
    const file = [...(event.dataTransfer?.files ?? [])][0];
    if (file) {
        openFile(file);
        return;
    }
    openClipboard({ html: event.dataTransfer?.getData('text/html'), text: event.dataTransfer?.getData('text/plain') });
}

async function beispiel() {
    await Promise.all([openBeispiel(), akten.supported ? addBeispielAkte().catch(() => {}) : null]);
}

// Ctrl+V irgendwo auf der Seite (ausser in Eingabefeldern) zeigt den Text als Dokument.
// Aus Word kommt zusätzlich HTML mit Farben, Nummern und Fussnoten.
function onPaste(event) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName) || event.target?.isContentEditable) return;
    const data = event.clipboardData;
    const file = [...(data?.files ?? [])].find(f => isDocx(f) || isPdf(f));
    if (file) {
        event.preventDefault();
        openFile(file);
        return;
    }
    // Daten jetzt lesen (nach dem Ereignis ist die Zwischenablage nicht mehr zugänglich), dann rechnen
    const clip = { html: data?.getData('text/html') ?? '', text: data?.getData('text/plain') ?? '' };
    if (hasClipboardText(clip)) {
        event.preventDefault();
        pasteError.value = '';
        openClipboard(clip);
    } else {
        pasteError.value = 'Die Zwischenablage enthält keinen Text.';
    }
}

// Knopf: liest die Zwischenablage über die Clipboard-API (der Browser fragt beim ersten Mal nach)
async function pasteButton() {
    pasteError.value = '';
    try {
        let html = '';
        let text = '';
        if (navigator.clipboard.read) {
            for (const item of await navigator.clipboard.read()) {
                if (!html && item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
                if (!text && item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
            }
        } else {
            text = await navigator.clipboard.readText();
        }
        if (!(await openClipboard({ html, text }))) pasteError.value = 'Die Zwischenablage enthält keinen Text. Zuerst in Word markieren und kopieren (Ctrl+C).';
    } catch {
        pasteError.value = 'Kein Zugriff auf die Zwischenablage. Ins Feld klicken und Ctrl+V drücken geht immer.';
        pasteZone.value?.focus();
    }
}

let listening = false;
function listen(on) {
    if (on === listening) return;
    listening = on;
    if (on) window.addEventListener('paste', onPaste);
    else window.removeEventListener('paste', onPaste);
}
onMounted(() => {
    listen(true);
    pasteZone.value?.focus({ preventScroll: true });
});
onActivated(() => listen(true));
onDeactivated(() => listen(false));
onUnmounted(() => listen(false));
</script>

<template>
  <div
    class="relative"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <input ref="fileInput" type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="hidden" @change="onFile" />

    <div v-if="dragging" class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-box border-4 border-dashed border-primary bg-base-100/80 text-lg font-semibold">
      Hier ablegen
    </div>

    <!-- Noch nichts geöffnet: Zwischenablage zuerst -->
    <section v-if="!doc && !dokument.loading" class="space-y-4">
      <div
        ref="pasteZone"
        tabindex="0"
        role="button"
        aria-label="Einfügefeld: hier Ctrl+V drücken oder Text hierher ziehen"
        class="paste-zone flex cursor-text flex-col items-center gap-4 rounded-box border-2 border-dashed border-base-300 bg-base-100 px-6 py-12 text-center focus:border-primary focus:outline-none"
        @click="pasteZone.focus()"
      >
        <ClipboardDocumentIcon class="size-12 opacity-40" />
        <div>
          <p class="text-lg font-semibold">Zirkulationsblatt einfügen</p>
          <p class="mt-1 text-sm opacity-80">
            In Word den Text markieren und kopieren (<kbd class="kbd kbd-sm">Ctrl</kbd>+<kbd class="kbd kbd-sm">A</kbd>,
            <kbd class="kbd kbd-sm">Ctrl</kbd>+<kbd class="kbd kbd-sm">C</kbd>), dann hier
            <kbd class="kbd kbd-sm">Ctrl</kbd>+<kbd class="kbd kbd-sm">V</kbd>.
          </p>
          <p class="paste-ready mt-1 text-xs text-primary">Bereit zum Einfügen</p>
        </div>
        <button class="btn btn-primary btn-lg" @click.stop="pasteButton">
          <ClipboardDocumentIcon class="size-5" /> Zwischenablagentext einfügen
        </button>
        <p v-if="pasteError" class="text-sm text-warning">{{ pasteError }}</p>
        <p v-if="dokument.error" class="text-sm text-error">{{ dokument.error }}</p>
        <a
          v-if="dokument.errorScan"
          :href="OCR_URL"
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-sm"
          title="«PDF einfügen» erkennt den Text gescannter PDF – ebenfalls lokal im Browser (neuer Tab)"
          @click.stop
        >Texterkennung auf pdf.einfuegen.ch öffnen</a>
      </div>

      <div class="flex flex-wrap items-center gap-2 text-sm">
        <button class="btn btn-ghost btn-sm" @click="beispiel">Mit Beispiel ausprobieren</button>
        <button class="btn btn-ghost btn-sm" @click="pickFile"><DocumentTextIcon class="size-4" /> Word- oder PDF-Datei öffnen</button>
      </div>
      <p class="text-sm opacity-70">
        Farben, Nummern, Tabellen und Fussnoten bleiben beim Einfügen aus Word erhalten. Belegstellen wie
        «pag. 10.1.7 f.», «act. 3.1.4 ff.» oder «Reg. 4 Bel. 5 Ziff. 8» werden markiert; ein Klick zeigt die
        Aktenseite rechts daneben. Der Text bleibt in diesem Browser und wird beim Schliessen vergessen.
        Word- und PDF-Dateien lassen sich auch hierher ziehen; aus einer PDF wird nur der Text gelesen (ohne Farben und
        Fussnoten; gescannte PDF zuerst auf <a :href="OCR_URL" target="_blank" rel="noopener noreferrer" class="link">pdf.einfuegen.ch</a>
        in Text umwandeln). Das Beispiel ist ein erfundenes Zirkulationsblatt mit
        passender Beispielakte.
      </p>
    </section>

    <div v-else-if="dokument.loading" role="status" aria-live="polite" class="flex flex-col items-center gap-3 rounded-box bg-base-100 p-12 text-center shadow-sm">
      <span class="loading loading-spinner loading-lg text-primary" />
      <p class="font-semibold">{{ dokument.loadingText || 'Bitte warten …' }}</p>
      <p class="text-sm opacity-70">Belegstellen, Urteile und Gesetzesartikel werden gesucht und markiert.</p>
    </div>

    <!-- Dokument -->
    <div v-else class="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)]">
      <aside class="space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-auto">
        <section class="card bg-base-100 shadow-sm">
          <div class="card-body gap-2 p-4 text-sm">
            <div class="flex items-start gap-2">
              <span class="min-w-0 flex-1 break-words font-semibold">{{ dokument.name }}</span>
              <button class="btn btn-ghost btn-xs btn-square" title="Dokument schliessen" @click="closeDokument"><XMarkIcon class="size-4" /></button>
            </div>
            <label class="text-xs opacity-70" for="dok-akte">Belege nachschlagen in</label>
            <select
              v-if="akten.list.length"
              id="dok-akte"
              class="select select-sm w-full"
              :value="akten.activeId"
              @change="setActive($event.target.value)"
            >
              <option v-for="a in akten.list" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select>
            <p v-else class="text-xs">
              Keine Akte verknüpft.
              <button class="link" @click="emit('navigate', 'akten')">Akte verknüpfen</button>
            </p>
            <p v-if="akte && laufwerkGesperrt(akte)" class="text-xs text-error">
              Laufwerkzugriff gesperrt (oben «Laufwerke»): Die Stellen werden nicht geprüft und öffnen nicht.
            </p>
            <p v-else-if="akte && !akte.index" class="text-xs text-warning">
              Akte noch nicht eingelesen (unter «Akten» Zugriff erlauben). Die Stellen werden noch nicht geprüft.
            </p>
            <p class="text-xs opacity-70">
              {{ counts.total }} Belegstellen<span v-if="counts.fehlt" class="text-error">, {{ counts.fehlt }} nicht in der Akte</span>
            </p>
            <div class="join w-full">
              <button class="btn join-item btn-sm flex-1" :class="{ 'btn-active btn-neutral': mode === 'ganz' }" title="Ganzes Dokument anzeigen" @click="mode = 'ganz'">Ganz</button>
              <button class="btn join-item btn-sm flex-1" :class="{ 'btn-active btn-neutral': mode === 'ausschnitte' }" title="Nur Ausschnitte mit Belegstellen anzeigen" @click="mode = 'ausschnitte'">Ausschnitte</button>
            </div>
            <div class="flex flex-wrap gap-1">
              <button class="btn btn-ghost btn-xs" title="Oder Ctrl+V" @click="pasteButton"><ClipboardDocumentIcon class="size-4" /> Neu einfügen</button>
              <button class="btn btn-ghost btn-xs" title="Word-Datei (.docx) oder PDF öffnen" @click="pickFile">Datei öffnen</button>
            </div>
            <p v-if="dokument.error" class="text-xs text-error">
              {{ dokument.error }}
              <a v-if="dokument.errorScan" :href="OCR_URL" target="_blank" rel="noopener noreferrer" class="link">pdf.einfuegen.ch öffnen</a>
            </p>
          </div>
        </section>

        <section v-if="doc.headings.length" class="card bg-base-100 shadow-sm">
          <details class="card-body gap-1 p-4 text-sm">
            <summary class="mb-1 cursor-pointer select-none font-semibold">Inhaltsverzeichnis <span class="font-normal opacity-60">({{ doc.headings.length }})</span></summary>
            <div v-if="tocHasChildren" class="mb-1 flex gap-3 text-xs">
              <button class="link opacity-70" @click="tocAlle(true)">Alle aufklappen</button>
              <button class="link opacity-70" @click="tocAlle(false)">Alle zuklappen</button>
            </div>
            <TocTree :nodes="toc" :open="tocOpen" @jump="jump" />
          </details>
        </section>

        <section v-if="belegliste.length" class="card bg-base-100 shadow-sm">
          <details class="card-body gap-1 p-4 text-sm" open>
            <summary class="mb-1 cursor-pointer select-none">
              <span class="font-semibold">Belege</span> <span class="opacity-60">({{ belegliste.length }})</span>
              <label class="float-right mt-0.5 flex cursor-pointer items-center gap-1 text-xs opacity-80" title="Unter jedem Beleg die Textstellen zeigen, an denen er vorkommt" @click.stop>
                <input v-model="vorschau" type="checkbox" class="toggle toggle-xs" /> Vorschau
              </label>
            </summary>
            <div class="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span class="opacity-70">Reihenfolge:</span>
              <div class="join">
                <button class="btn join-item btn-xs" :class="{ 'btn-active btn-neutral': belegSort === 'nummer' }" title="Nach Aktennummer (pag., dann Register)" @click="belegSort = 'nummer'">Nummer</button>
                <button class="btn join-item btn-xs" :class="{ 'btn-active btn-neutral': belegSort === 'text' }" title="In der Reihenfolge, in der die Belege im Text zuerst vorkommen" @click="belegSort = 'text'">Im Text</button>
              </div>
              <label v-if="belegSort === 'text' && doc.headings.length" class="ml-auto flex cursor-pointer items-center gap-1 opacity-80" title="Die Überschrift des Abschnitts zeigen, in dem die Belege zuerst vorkommen">
                <input v-model="belegUeberschriften" type="checkbox" class="toggle toggle-xs" /> Überschriften
              </label>
            </div>
            <div v-for="entry in belegliste" :key="entry.beleg.label">
              <button
                v-if="belegUeberschrift.get(entry.beleg.label)"
                class="mt-2 block w-full truncate text-left text-xs font-semibold opacity-70 hover:underline"
                :title="belegUeberschrift.get(entry.beleg.label).id ? `${belegUeberschrift.get(entry.beleg.label).label} – zur Überschrift springen` : belegUeberschrift.get(entry.beleg.label).label === 'Fussnoten' ? 'Belege, die nur in Fussnoten vorkommen' : belegUeberschrift.get(entry.beleg.label).label"
                @click="belegUeberschrift.get(entry.beleg.label).id && jump(belegUeberschrift.get(entry.beleg.label).id)"
              >{{ belegUeberschrift.get(entry.beleg.label).short }}</button>
              <div
                class="sprung-zeile -mx-1 flex cursor-pointer items-center gap-2 rounded px-1"
                :title="entry.stellen.length > 1 ? 'Zur nächsten Stelle im Text springen' : 'Zur Stelle im Text springen'"
                @click="nextStelle(entry)"
              >
                <button
                  class="beleg truncate text-left"
                  :class="`beleg-${stellenStatus(akte?.index ?? null, entry.beleg)}`"
                  title="Aktenseite öffnen"
                  @click.stop="showBeleg(akten.activeId, entry.beleg.label)"
                >{{ entry.beleg.label }}</button>
                <span class="ml-auto text-xs opacity-60">{{ entry.stellen.length > 1 ? `${entry.stellen.length}×` : '↧' }}</span>
              </div>
              <div v-if="vorschau" class="mb-1 mt-0.5 space-y-0.5">
                <button
                  v-for="s in entry.stellen"
                  :key="s.key"
                  class="sprung-zeile block w-full rounded px-1 text-left text-xs leading-snug opacity-75 hover:opacity-100"
                  title="Zu dieser Stelle springen"
                  @click="gotoStelle(s.key)"
                ><span v-if="s.note" class="opacity-60">Fn. </span>{{ s.vor }}<b>{{ s.stelle }}</b>{{ s.nach }}</button>
              </div>
            </div>
          </details>
        </section>
        <template v-for="sec in SEKTIONEN" :key="sec.id">
          <section v-if="zitatGruppen[sec.id].length" class="card bg-base-100 shadow-sm">
          <details class="card-body gap-1 p-4 text-sm">
            <summary class="mb-1 cursor-pointer select-none">
              <span class="font-semibold">{{ sec.title }}</span> <span class="opacity-60">({{ zitatGruppen[sec.id].length }})</span>
            </summary>
            <div class="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <label class="flex cursor-pointer items-center gap-1 opacity-80" :title="`${sec.title} im Text unterstreichen und anklickbar machen`">
                <input v-model="zitatPrefs[sec.id].hl" type="checkbox" class="toggle toggle-xs" /> Im Text hervorheben
              </label>
              <label class="flex cursor-pointer items-center gap-1 opacity-80" title="Unter jedem Eintrag die Textstellen zeigen, an denen er vorkommt">
                <input v-model="zitatPrefs[sec.id].vorschau" type="checkbox" class="toggle toggle-xs" /> Vorschau
              </label>
            </div>
            <p class="mb-1 text-xs opacity-70">
              Automatisch erkannt. Ein Klick öffnet {{ sec.was }} im Internet (neuer Tab); übertragen wird nur die Fundstelle,
              nicht der Text.
            </p>
            <!-- Kommentare suchen: erst erklären, dann kurz verbinden -->
            <div v-if="sec.id === 'artikel'" class="mb-2 rounded-box bg-base-200 p-2 text-xs">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span v-if="kommentare.status === 'laden'" class="flex items-center gap-1">
                  <span class="loading loading-spinner loading-xs" /> {{ kommentare.progress }}
                </span>
                <template v-else-if="kommentare.index">
                  <span class="flex-1">Kommentare: {{ kommentarAnzahl }} gefunden <span class="opacity-60">(Verzeichnisse vom {{ kommentarStand }})</span></span>
                  <button class="link" @click="kommentarFrage = !kommentarFrage">Aktualisieren</button>
                </template>
                <template v-else>
                  <span class="flex-1 opacity-80">Kommentare zu den Artikeln suchen (Onlinekommentar, Glossagens)?</span>
                  <button class="btn btn-xs" @click="kommentarFrage = !kommentarFrage">Kommentare suchen …</button>
                </template>
              </div>
              <p v-if="kommentare.status === 'fehler'" class="mt-1 text-error">Laden fehlgeschlagen: {{ kommentare.error }}</p>
              <div v-if="kommentarFrage" class="mt-2 space-y-2 border-t border-base-300 pt-2">
                <p>
                  <b>Was passiert:</b> Die App stellt <b>kurz eine Internetverbindung</b> her (Modus «verbunden», einige
                  Sekunden) und lädt die öffentlichen Verzeichnisse aller Kommentare von <b>onlinekommentar.ch</b> und
                  <b>glossagens.ch</b>. Danach schaltet sie sofort zurück auf «lokal».
                </p>
                <p>
                  <b>Übertragen wird nichts aus deinem Dokument</b>, nicht einmal, welche Artikel darin vorkommen: Die App
                  lädt die ganzen Listen und sucht hier im Browser. Die Verzeichnisse bleiben gespeichert; die Links
                  erscheinen danach auch ohne Internet bei jedem Dokument.
                </p>
                <p>
                  Gefundene Kommentare stehen unter dem Artikel: zuerst Onlinekommentar, sonst Glossagens (von KI erstellt,
                  von einer Redaktion geprüft). Ein Klick öffnet den Kommentar im Internet (neuer Tab). Die Verbindung steht im
                  Internetverbindungsprotokoll.
                </p>
                <div class="flex flex-wrap gap-2">
                  <button class="btn btn-primary btn-xs" @click="kommentareLaden">Verbinden und Verzeichnisse laden</button>
                  <button class="btn btn-ghost btn-xs" @click="kommentarFrage = false">Abbrechen</button>
                </div>
              </div>
            </div>

            <div v-for="z in zitatGruppen[sec.id]" :key="z.label">
              <div
                class="sprung-zeile -mx-1 flex cursor-pointer items-center gap-2 rounded px-1"
                :title="z.stellen.length > 1 ? 'Zur nächsten Stelle im Text springen' : 'Zur Stelle im Text springen'"
                @click="nextStelle(z)"
              >
                <a class="zitat truncate" :class="z.kind === 'artikel' ? 'zitat-artikel' : 'zitat-urteil'" :href="z.url" target="_blank" rel="noopener noreferrer" :title="`${z.label} – öffnet ${sec.site} (neuer Tab)`" @click.stop>{{ z.label }}</a>
                <span class="ml-auto text-xs opacity-60">{{ z.stellen.length > 1 ? `${z.stellen.length}×` : '↧' }}</span>
              </div>
              <a
                v-if="z.kind === 'artikel' && kommentarFor(z.law, z.article)"
                class="ml-3 block truncate text-xs text-primary hover:underline"
                :href="kommentarFor(z.law, z.article).url"
                target="_blank"
                rel="noopener noreferrer"
                :title="`Kommentar zu ${z.label} – öffnet ${kommentarFor(z.law, z.article).quelle} im Internet (neuer Tab)`"
              >↳ Kommentar: {{ kommentarFor(z.law, z.article).quelle }}</a>
              <div v-if="zitatPrefs[sec.id].vorschau" class="mb-1 mt-0.5 space-y-0.5">
                <button
                  v-for="st in z.stellen"
                  :key="st.key"
                  class="sprung-zeile block w-full rounded px-1 text-left text-xs leading-snug opacity-75 hover:opacity-100"
                  title="Zu dieser Stelle springen"
                  @click="gotoStelle(st.key)"
                ><span v-if="st.note" class="opacity-60">Fn. </span>{{ st.vor }}<b>{{ st.stelle }}</b>{{ st.nach }}</button>
              </div>
            </div>
          </details>
          </section>
        </template>
      </aside>

      <article class="doc-paper rounded-box px-6 py-8 shadow-sm md:px-12">
        <div v-for="w in doc.warnings" :key="w" class="mb-4 text-xs text-gray-500">{{ w }}</div>

        <template v-if="mode === 'ganz'">
          <DocBlocks :blocks="doc.blocks" :marks="marks" :status="status" :describe="describe" :zitat-an="zitatAn" @beleg="onBeleg" @note="openNote = $event" />
        </template>
        <template v-else>
          <p v-if="!ausschnitte.length" class="text-gray-500">Keine Absätze mit Belegstellen.</p>
          <section v-for="(a, i) in ausschnitte" :key="i" class="doc-ausschnitt">
            <div v-if="a.label" class="doc-pfad">{{ a.label }}</div>
            <DocBlocks :blocks="a.blocks" :marks="marks" :status="status" :describe="describe" :zitat-an="zitatAn" @beleg="onBeleg" @note="openNote = $event" />
          </section>
        </template>

        <section v-if="notes.length" class="doc-notes">
          <div v-for="note in notes" :id="`note-${note.key}`" :key="note.key" class="doc-note" :class="{ 'doc-note-open': openNote === note.key }">
            <span class="doc-note-number">{{ note.kind === 'footnote' ? note.number : `(${note.number})` }}</span>
            <div class="min-w-0 flex-1">
              <DocBlocks :blocks="note.blocks" :marks="marks" :status="status" :describe="describe" :zitat-an="zitatAn" @beleg="onBeleg" @note="openNote = $event" />
            </div>
          </div>
        </section>

        <!-- Angeklickte Fussnote, ohne ans Ende zu springen -->
        <div v-if="openNote && doc.notes.get(openNote)" class="doc-note-pop">
          <div class="flex items-start gap-2">
            <span class="font-semibold">{{ doc.notes.get(openNote).number }}</span>
            <div class="min-w-0 flex-1">
              <DocBlocks :blocks="doc.notes.get(openNote).blocks" :marks="marks" :status="status" :describe="describe" :zitat-an="zitatAn" @beleg="onBeleg" />
            </div>
            <button class="btn btn-ghost btn-xs btn-square" title="Schliessen" @click="openNote = null"><XMarkIcon class="size-4" /></button>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
