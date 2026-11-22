<script setup>
// Schnellablage neben dem Suchfeld (Akten): hineinklicken, Ctrl+V. Die Belegstellen im eingefügten Text
// werden erkannt, die erste öffnet sich sofort im PDF (mit der aktiven Akte); alle gefundenen
// stehen darunter zum Durchklicken. Getippt («pag. 10.1.7», «R3B4») öffnet Enter die Stelle.
// Längerer Text lässt sich von dort auch als Dokument zeigen.
import { computed, ref } from 'vue';
import { XMarkIcon } from '@heroicons/vue/24/outline';
import { activeAkte, akten } from '../akten/aktenStore.js';
import { belegViewer, showBeleg } from '../akten/belegViewer.js';
import { parseEingabe } from '../akten/namen.js';
import { findStellen, kontext, stellenStatus } from '../docx/belege.js';
import { openClipboard } from '../docx/dokument.js';

const emit = defineEmits(['navigate']);
const value = ref('');
const pasted = ref(null); // {html, text} der letzten Ablage
const hint = ref('');
const akte = computed(() => activeAkte());

// Alle Fundstellen im eingefügten Text (Leerraum vereinheitlicht)
const flatText = computed(() => (pasted.value?.text ?? '').replace(/[\s ]+/g, ' ').trim());
const hits = computed(() => findStellen(flatText.value));

// Gefundene Belegstellen, je Beleg einmal, in Textreihenfolge
const stellen = computed(() => {
    const seen = new Set();
    return hits.value.map(hit => hit.beleg).filter(b => !seen.has(b.label) && seen.add(b.label));
});

// Wie die geöffnete Belegstelle im Text steht (bei mehrfacher Nennung jede Stelle)
const umgebung = computed(() => {
    const label = belegViewer.open ? belegViewer.beleg?.label : null;
    if (!label || flatText.value.length <= 30) return [];
    return hits.value.filter(h => h.beleg.label === label).map(h => kontext(flatText.value, h, 12));
});

const status = beleg => stellenStatus(akte.value?.index ?? null, beleg);
const isOpen = beleg => belegViewer.open && belegViewer.beleg?.label === beleg.label;

function open(beleg) {
    showBeleg(akten.activeId, beleg.label);
}

function ablegen(data) {
    hint.value = '';
    const text = data.text ?? '';
    pasted.value = { html: data.html ?? '', text };
    value.value = text.replace(/[\s ]+/g, ' ').trim();
    const found = stellen.value;
    if (found.length) open(found[0]);
    else hint.value = 'Keine Belegstelle erkannt.';
}

function onPaste(event) {
    event.preventDefault();
    const data = event.clipboardData;
    ablegen({ html: data?.getData('text/html') ?? '', text: data?.getData('text/plain') ?? '' });
}

function onEnter() {
    const text = value.value.trim();
    if (!text) return;
    const single = parseEingabe(text);
    if (single && !stellen.value.length) {
        pasted.value = { html: '', text };
        open(single);
        return;
    }
    ablegen({ text });
}

function alsDokument() {
    // Zuerst wechseln, damit «Text wird verarbeitet …» gleich zu sehen ist
    emit('navigate', 'dokument');
    openClipboard(pasted.value ?? { text: value.value });
}

function clear() {
    value.value = '';
    pasted.value = null;
    hint.value = '';
}
</script>

<template>
  <div class="relative min-w-64 flex-1">
    <label class="input w-full border-dashed">
      <input
        v-model="value"
        type="text"
        class="grow"
        :placeholder="'Schnellablage: Ctrl+V – Text mit Belegstellen'"
        title="Schnellablage: hineinklicken und Ctrl+V. Die Belegstellen im Text öffnen sich sofort im PDF; getippt mit Enter."
        aria-label="Schnellablage: Text mit Belegstellen einfügen"
        @paste="onPaste"
        @input="pasted = null; hint = ''"
        @keydown.enter="onEnter"
        @keydown.esc="clear(); $event.target.blur()"
      />
      <button v-if="value" type="button" class="opacity-50 hover:opacity-100" title="Leeren (Esc)" @click="clear"><XMarkIcon class="size-4" /></button>
    </label>

    <div
      v-if="pasted && (stellen.length > 1 || hint || flatText.length > 30)"
      class="absolute inset-x-0 top-full z-30 mt-1 min-w-64 space-y-2 rounded-box border border-base-300 bg-base-100 p-2 text-sm shadow-lg"
    >
      <p v-if="hint" class="text-xs opacity-70">{{ hint }}</p>
      <div v-if="stellen.length" class="flex flex-wrap gap-1">
        <button
          v-for="b in stellen"
          :key="b.label"
          class="beleg rounded px-1"
          :class="[`beleg-${status(b)}`, { 'outline outline-2 outline-primary': isOpen(b) }]"
          @click="open(b)"
        >{{ b.label }}</button>
      </div>
      <div v-if="umgebung.length" class="space-y-1 border-l-2 border-primary/50 pl-2 text-xs leading-snug">
        <p v-for="(u, i) in umgebung" :key="i">{{ u.vor }}<mark class="rounded bg-primary/15 px-0.5 font-semibold text-inherit">{{ u.stelle }}</mark>{{ u.nach }}</p>
      </div>
      <div class="flex gap-1">
        <button class="btn btn-ghost btn-xs" @click="alsDokument">Als Dokument zeigen</button>
        <button class="btn btn-ghost btn-xs ml-auto" @click="clear">Schliessen</button>
      </div>
    </div>
  </div>
</template>
