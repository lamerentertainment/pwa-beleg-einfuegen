<script setup>
// PDF-Ansicht am rechten Rand: die Seite einer Belegstelle im PDF-Viewer des Browsers, neben dem
// Inhalt der App, damit weitere Belegstellen angeklickt werden können, während sie offen bleibt.
// Grundlage: iusable_anonymization src/components/BelegViewer.vue.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { akten, getAkte, setLaufwerke } from '../akten/aktenStore.js';
import { belegViewer as v, closeBeleg, retryBeleg, showBeleg } from '../akten/belegViewer.js';
import { belegLink } from '../akten/namen.js';
import { eintragLabel, findEintrag } from '../akten/aktenverzeichnis.js';

const WIDTH_KEY = 'beleg.viewerWidth';
const resizing = ref(false);
const copied = ref(false);

function savedWidth() {
    try {
        return Number(localStorage.getItem(WIDTH_KEY)) || 0;
    } catch {
        return 0;
    }
}

const clampWidth = width => Math.round(Math.min(Math.max(width, 360), window.innerWidth - 200));
v.width = clampWidth(savedWidth() || window.innerWidth * 0.5);

// Beschreibung der Stelle aus dem Aktenverzeichnis («Einvernahme … als beschuldigte Person»)
const eintrag = computed(() => (akte.value?.verzeichnis?.status === 'ok' ? findEintrag(akte.value.verzeichnis.data, v.beleg) : null));

const pdfSrc = computed(() => `${v.url}#page=${v.page}`);
const akte = computed(() => getAkte(v.akteId));

// «Im PDF-Programm»: der Browser kann kein anderes Programm starten und kennt den Pfad der Datei
// nicht; er kann sie aber herunterladen. Ist in Edge «PDF-Dateien immer extern öffnen» (bzw. in
// Chrome «PDFs herunterladen») eingestellt, öffnet sich die Kopie gleich im Standardprogramm.
// Die Seitenzahl steht im Dateinamen, weil sich das Programm nicht auf eine Seite lenken lässt.
const downloadName = computed(() => {
    const base = (v.path.split('/').pop() || 'Beleg.pdf').replace(/\.pdf$/i, '');
    return `${base} (Seite ${v.page}).pdf`;
});

async function copyLink() {
    if (!v.beleg) return;
    await navigator.clipboard.writeText(belegLink(window.location.origin, akte.value?.name ?? null, v.beleg));
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1500);
}

function onKeydown(e) {
    if (e.key === 'Escape' && v.open) closeBeleg();
}

function onResize(e) {
    v.width = clampWidth(window.innerWidth - e.clientX);
}

function stopResize() {
    if (!resizing.value) return;
    resizing.value = false;
    window.removeEventListener('mousemove', onResize);
    window.removeEventListener('mouseup', stopResize);
    try {
        localStorage.setItem(WIDTH_KEY, String(v.width));
    } catch {
        // Breite gilt dann nur bis zum Neuladen
    }
}

function startResize() {
    resizing.value = true;
    window.addEventListener('mousemove', onResize);
    window.addEventListener('mouseup', stopResize);
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
    stopResize();
});
</script>

<template>
  <aside
    v-if="v.open"
    class="fixed top-0 right-0 z-50 flex h-screen border-l border-base-300 bg-base-100 shadow-2xl"
    :style="{ width: v.width + 'px' }"
    aria-label="Aktenstelle"
  >
    <!-- Linken Rand ziehen, um die Breite zu ändern -->
    <div
      class="w-1.5 shrink-0 cursor-col-resize hover:bg-primary/40"
      :class="{ 'bg-primary/40': resizing }"
      title="Breite ändern (ziehen)"
      @mousedown.prevent="startResize"
    />

    <div class="flex min-w-0 flex-1 flex-col">
      <div class="flex items-center gap-2 border-b border-base-300 px-3 py-2">
        <div class="min-w-0 flex-1">
          <div class="truncate text-sm font-semibold">
            {{ v.label }}<span v-if="akte" class="font-normal opacity-60"> · {{ akte.name }}</span>
          </div>
          <div v-if="v.path" class="truncate text-xs opacity-60" :title="v.path">
            {{ v.path }} · Seite {{ v.page }}
          </div>
          <div v-if="eintrag" class="truncate text-xs" :title="`Aktenverzeichnis: ${eintragLabel(eintrag)} ${eintrag.date ?? ''} ${eintrag.text}`">
            <span class="opacity-60">{{ eintragLabel(eintrag) }}<template v-if="eintrag.date"> · {{ eintrag.date }}</template> · </span>{{ eintrag.text }}
          </div>
        </div>
        <button
          v-if="v.beleg"
          class="btn btn-ghost btn-xs"
          title="Link auf diese Belegstelle kopieren, z. B. für Word oder eine E-Mail"
          @click="copyLink"
        >{{ copied ? 'Kopiert ✓' : 'Link kopieren' }}</button>
        <a
          v-if="v.status === 'ok'"
          class="btn btn-ghost btn-xs"
          :href="pdfSrc"
          target="_blank"
          rel="noopener"
          title="Im PDF-Viewer des Browsers in einem eigenen Tab öffnen"
        >Neuer Tab</a>
        <a
          v-if="v.status === 'ok'"
          class="btn btn-ghost btn-xs"
          :href="v.url"
          :download="downloadName"
          :title="`Als Kopie herunterladen und im PDF-Programm öffnen (z. B. Acrobat). Danach Seite ${v.page} aufschlagen. Damit sich die Kopie gleich öffnet: in Edge unter Einstellungen › Downloads «PDF-Dateien immer extern öffnen» einschalten.`"
        >PDF-Programm</a>
        <button class="btn btn-ghost btn-xs" title="Schliessen (Esc)" @click="closeBeleg">✕</button>
      </div>

      <!-- Pro Beleg neu erzeugt (key), damit der Viewer auch in derselben Datei zur Seite springt -->
      <iframe
        v-if="v.status === 'ok'"
        :key="pdfSrc"
        :src="pdfSrc"
        :title="v.label"
        class="w-full flex-1 border-0"
        :class="{ 'pointer-events-none': resizing }"
      />

      <div v-else class="flex-1 space-y-3 overflow-auto p-6 text-sm">
        <div v-if="v.status === 'loading'" class="flex items-center gap-2 opacity-70">
          <span class="loading loading-spinner loading-sm" />Akte wird gelesen …
        </div>
        <template v-else-if="v.status === 'needsPermission'">
          <p>Für die Akte «{{ akte?.name }}» braucht der Browser nach einem Neustart deine Erlaubnis.</p>
          <button class="btn btn-sm btn-primary" @click="retryBeleg()">Zugriff erlauben</button>
        </template>
        <template v-else-if="v.status === 'notFound'">
          <p class="text-error">{{ v.label }} liegt in keiner Datei der Akte «{{ akte?.name }}».</p>
          <button class="btn btn-sm btn-outline" @click="retryBeleg({ refresh: true })">Akte neu einlesen</button>
        </template>
        <p v-else-if="v.status === 'tooFewPages'" class="text-error">
          {{ v.label }} wäre in {{ v.path }}, die Datei hat aber nur {{ v.pages }} Seiten.
        </p>
        <p v-else-if="v.status === 'notABeleg'" class="text-error">
          «{{ v.text }}» ist keine Belegstelle. Beispiele: pag. 10.1.7, 3.1.205, R3B4, Reg. 4 Bel. 5
        </p>
        <p v-else-if="v.status === 'unsupported'">Der Zugriff auf Akten geht nur in Chrome oder Edge.</p>
        <template v-else-if="v.status === 'laufwerkGesperrt'">
          <p>
            Der Zugriff auf Laufwerke ist gesperrt. Die Akte «{{ akte?.name }}» liegt in einem Ordner bzw. einer ZIP-Datei
            (lokal oder auf einem Netzlaufwerk) und wird deshalb nicht gelesen. Nur Kopien im App-Speicher sind verfügbar.
          </p>
          <button class="btn btn-sm btn-primary" @click="setLaufwerke(true).then(() => retryBeleg())">Zugriff auf Laufwerke erlauben</button>
        </template>
        <p v-else-if="v.status === 'noAkte'">
          Noch keine Akte verknüpft. Wähle links unter «Akten» einen Ordner oder eine ZIP-Datei.
        </p>
        <template v-else-if="v.status === 'unknownAkte'">
          <p>Die Akte «{{ v.akteName }}» ist in diesem Browser nicht verknüpft.</p>
          <p v-if="akten.list.length" class="opacity-80">{{ v.label }} stattdessen öffnen in:</p>
          <div class="flex flex-wrap gap-2">
            <button v-for="a in akten.list" :key="a.id" class="btn btn-sm btn-outline" @click="showBeleg(a.id, v.text)">
              {{ a.name }}
            </button>
          </div>
          <p class="text-xs opacity-70">
            Oder die Akte unter diesem Namen verknüpfen bzw. eine bestehende Akte so umbenennen.
          </p>
        </template>
        <p v-else-if="v.status === 'error'" class="text-error">{{ v.error }}</p>
      </div>
    </div>
  </aside>
</template>
