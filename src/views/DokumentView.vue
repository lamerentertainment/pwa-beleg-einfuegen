<script setup>
// Word-Datei oder eingefügten Text lesen, Belegstellen anklicken (Etappen 2–4).
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue';
import { ClipboardDocumentIcon, DocumentTextIcon, XMarkIcon } from '@heroicons/vue/24/outline';
import DocBlocks from '../components/DocBlocks.vue';
import { activeAkte, addBeispielAkte, akten, setActive } from '../akten/aktenStore.js';
import { showBeleg } from '../akten/belegViewer.js';
import { closeDokument, dokument, openBeispiel, openClipboard, openDocx } from '../docx/dokument.js';
import { findStellen, segment, stellenStatus } from '../docx/belege.js';

const emit = defineEmits(['navigate']);
const fileInput = ref(null);
const dragging = ref(false);
const mode = ref('ganz'); // 'ganz' | 'ausschnitte'
const openNote = ref(null);
const pasteError = ref('');
const pasteZone = ref(null);

const doc = computed(() => dokument.doc);
const akte = computed(() => activeAkte());

// Belegstellen je Absatz (auch in Fussnoten und Tabellen)
const marks = computed(() => {
    const out = {};
    for (const p of doc.value?.paragraphs ?? []) {
        const hits = findStellen(p.text);
        if (hits.length) out[p.id] = { hits, groups: segment(p, hits) };
    }
    return out;
});

const status = hit => stellenStatus(akte.value?.index ?? null, hit.beleg);

// Alle Belegstellen, je Beleg einmal, in Aktenreihenfolge
const belegliste = computed(() => {
    const byLabel = new Map();
    for (const [id, { hits }] of Object.entries(marks.value)) {
        for (const hit of hits) {
            const entry = byLabel.get(hit.beleg.label) ?? { beleg: hit.beleg, count: 0, first: id };
            entry.count++;
            byLabel.set(hit.beleg.label, entry);
        }
    }
    const key = b => `${b.series.startsWith('reg') ? 1 : 0} ${b.series.replace(/\d+/g, d => d.padStart(5, '0'))} ${String(b.n).padStart(6, '0')}`;
    return [...byLabel.values()].sort((a, b) => key(a.beleg).localeCompare(key(b.beleg)));
});

const counts = computed(() => {
    const all = Object.values(marks.value).flatMap(m => m.hits);
    return { total: all.length, fehlt: all.filter(h => status(h) === 'fehlt').length };
});

// Ausschnitte: Absätze (und Tabellen) mit Belegstellen, je mit dem Pfad der Überschriften darüber.
// Ein Absatz zählt auch, wenn erst seine Fussnote eine Belegstelle enthält.
function hasStelle(block) {
    if (block.type === 'table') return block.rows.some(r => r.cells.some(c => c.blocks.some(hasStelle)));
    if (marks.value[block.id]) return true;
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
    if (file) openDocx(file);
}

function onDrop(event) {
    dragging.value = false;
    const file = [...(event.dataTransfer?.files ?? [])][0];
    if (file) {
        openDocx(file);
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
    const file = [...(data?.files ?? [])].find(f => /\.docx$/i.test(f.name));
    if (file) {
        event.preventDefault();
        openDocx(file);
        return;
    }
    if (openClipboard({ html: data?.getData('text/html'), text: data?.getData('text/plain') })) {
        event.preventDefault();
        pasteError.value = '';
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
        if (!openClipboard({ html, text })) pasteError.value = 'Die Zwischenablage enthält keinen Text. Zuerst in Word markieren und kopieren (Ctrl+C).';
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
    <input ref="fileInput" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="hidden" @change="onFile" />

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
      </div>

      <div class="flex flex-wrap items-center gap-2 text-sm">
        <button class="btn btn-ghost btn-sm" @click="beispiel">Mit Beispiel ausprobieren</button>
        <button class="btn btn-ghost btn-sm" @click="pickFile"><DocumentTextIcon class="size-4" /> Word-Datei öffnen</button>
      </div>
      <p class="text-sm opacity-70">
        Farben, Nummern, Tabellen und Fussnoten bleiben beim Einfügen aus Word erhalten. Belegstellen wie
        «pag. 10.1.7 f.», «act. 3.1.4 ff.» oder «Reg. 4 Bel. 5 Ziff. 8» werden markiert; ein Klick zeigt die
        Aktenseite rechts daneben. Der Text bleibt in diesem Browser und wird beim Schliessen vergessen.
        Das Beispiel ist ein erfundenes Zirkulationsblatt mit passender Beispielakte.
      </p>
    </section>

    <div v-else-if="dokument.loading" class="flex items-center gap-2 p-6 opacity-70">
      <span class="loading loading-spinner" /> Dokument wird gelesen …
    </div>

    <!-- Dokument -->
    <div v-else class="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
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
            <p v-if="akte && !akte.index" class="text-xs text-warning">
              Akte noch nicht eingelesen (unter «Akten» Zugriff erlauben). Die Stellen werden noch nicht geprüft.
            </p>
            <p class="text-xs opacity-70">
              {{ counts.total }} Belegstellen<span v-if="counts.fehlt" class="text-error">, {{ counts.fehlt }} nicht in der Akte</span>
            </p>
            <div class="join w-full">
              <button class="btn join-item btn-sm flex-1" :class="{ 'btn-active btn-neutral': mode === 'ganz' }" @click="mode = 'ganz'">Ganz</button>
              <button class="btn join-item btn-sm flex-1" :class="{ 'btn-active btn-neutral': mode === 'ausschnitte' }" @click="mode = 'ausschnitte'">Ausschnitte</button>
            </div>
            <div class="flex flex-wrap gap-1">
              <button class="btn btn-ghost btn-xs" title="Oder Ctrl+V" @click="pasteButton"><ClipboardDocumentIcon class="size-4" /> Neu einfügen</button>
              <button class="btn btn-ghost btn-xs" @click="pickFile">Word-Datei</button>
            </div>
            <p v-if="dokument.error" class="text-xs text-error">{{ dokument.error }}</p>
          </div>
        </section>

        <section v-if="doc.headings.length" class="card bg-base-100 shadow-sm">
          <div class="card-body gap-1 p-4 text-sm">
            <h3 class="font-semibold">Inhalt</h3>
            <button
              v-for="h in doc.headings"
              :key="h.id"
              class="truncate text-left hover:underline"
              :style="{ paddingLeft: `${(h.level - 1) * 0.75}rem` }"
              @click="jump(h.id)"
            >{{ [h.number, h.text].filter(Boolean).join(' ') }}</button>
          </div>
        </section>

        <section v-if="belegliste.length" class="card bg-base-100 shadow-sm">
          <div class="card-body gap-1 p-4 text-sm">
            <h3 class="font-semibold">Belege</h3>
            <div v-for="entry in belegliste" :key="entry.beleg.label" class="flex items-center gap-2">
              <button
                class="beleg truncate text-left"
                :class="`beleg-${stellenStatus(akte?.index ?? null, entry.beleg)}`"
                @click="showBeleg(akten.activeId, entry.beleg.label)"
              >{{ entry.beleg.label }}</button>
              <button v-if="entry.count > 1" class="ml-auto text-xs opacity-60 hover:underline" title="Erste Stelle im Text zeigen" @click="jump(entry.first)">
                {{ entry.count }}×
              </button>
              <button v-else class="ml-auto text-xs opacity-60 hover:underline" title="Stelle im Text zeigen" @click="jump(entry.first)">↧</button>
            </div>
          </div>
        </section>
      </aside>

      <article class="doc-paper rounded-box px-6 py-8 shadow-sm md:px-12">
        <div v-for="w in doc.warnings" :key="w" class="mb-4 text-xs text-gray-500">{{ w }}</div>

        <template v-if="mode === 'ganz'">
          <DocBlocks :blocks="doc.blocks" :marks="marks" :status="status" @beleg="onBeleg" @note="openNote = $event" />
        </template>
        <template v-else>
          <p v-if="!ausschnitte.length" class="text-gray-500">Keine Absätze mit Belegstellen.</p>
          <section v-for="(a, i) in ausschnitte" :key="i" class="doc-ausschnitt">
            <div v-if="a.label" class="doc-pfad">{{ a.label }}</div>
            <DocBlocks :blocks="a.blocks" :marks="marks" :status="status" @beleg="onBeleg" @note="openNote = $event" />
          </section>
        </template>

        <section v-if="notes.length" class="doc-notes">
          <div v-for="note in notes" :id="`note-${note.key}`" :key="note.key" class="doc-note" :class="{ 'doc-note-open': openNote === note.key }">
            <span class="doc-note-number">{{ note.kind === 'footnote' ? note.number : `(${note.number})` }}</span>
            <div class="min-w-0 flex-1">
              <DocBlocks :blocks="note.blocks" :marks="marks" :status="status" @beleg="onBeleg" @note="openNote = $event" />
            </div>
          </div>
        </section>

        <!-- Angeklickte Fussnote, ohne ans Ende zu springen -->
        <div v-if="openNote && doc.notes.get(openNote)" class="doc-note-pop">
          <div class="flex items-start gap-2">
            <span class="font-semibold">{{ doc.notes.get(openNote).number }}</span>
            <div class="min-w-0 flex-1">
              <DocBlocks :blocks="doc.notes.get(openNote).blocks" :marks="marks" :status="status" @beleg="onBeleg" />
            </div>
            <button class="btn btn-ghost btn-xs btn-square" title="Schliessen" @click="openNote = null"><XMarkIcon class="size-4" /></button>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
