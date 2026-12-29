<script setup>
// Das Aktenverzeichnis einer Akte als klickbare Liste: Register › Gruppe › Einträge (pag-Akten,
// Aktenverzeichnis.pdf im obersten Ordner) bzw. Register › Einträge (Register/Beleg-Akten, ein
// Verzeichnis je Ordner, zusammengefügt). Register und Gruppen (4.1, 4.2 …) sind zugeklappt, beim
// Filtern offen. Ein Klick öffnet die erste Seite des Eintrags rechts.
import { computed, ref, watch } from 'vue';
import { showBeleg, showDatei } from '../akten/belegViewer.js';
import { eintragBeleg, eintragLabel, isEmptyRegister } from '../akten/aktenverzeichnis.js';
import { stellenStatus } from '../docx/belege.js';

const props = defineProps({
    akte: { type: Object, required: true },
});

const filter = ref('');
const leere = ref(false);
const v = computed(() => props.akte.verzeichnis);
watch(() => props.akte.id, () => (filter.value = ''));

const norm = s => String(s ?? '').toLowerCase().replace(/[\s ]+/g, ' ');

const registers = computed(() => {
    if (v.value?.status !== 'ok') return [];
    const q = norm(filter.value).trim();
    const out = [];
    for (const reg of v.value.data.registers) {
        if (!q && !leere.value && isEmptyRegister(reg)) continue;
        const regHit = q && norm(`register ${reg.nr} ${reg.title} ${reg.subtitle ?? ''}`).includes(q);
        const groups = [];
        for (const g of reg.groups) {
            const groupHit = regHit || (q && norm(`${g.nr} ${g.title}`).includes(q));
            const entries = !q || groupHit ? g.entries
                : g.entries.filter(e => norm(`${eintragLabel(e)} ${eintragBeleg(e)} ${e.date ?? ''} ${e.text}`).includes(q));
            if (q && !entries.length && !groupHit) continue;
            if (!q && !leere.value && !entries.length && !g.title) continue;
            groups.push({ ...g, entries });
        }
        if (groups.length || (!q && leere.value)) out.push({ ...reg, groups });
    }
    return out;
});

const shown = computed(() => registers.value.reduce((n, r) => n + r.groups.reduce((m, g) => m + g.entries.length, 0), 0));
const isFoldable = g => !!(g.nr || g.title) && g.entries.length > 0;
const status = e => (e.beleg ? stellenStatus(props.akte.index ?? null, e.beleg) : 'unbekannt');

function open(e) {
    if (e.beleg) showBeleg(props.akte.id, e.beleg.label);
}

// Register/Beleg-Verzeichnisse haben keine Datumsspalte
const regFormat = computed(() => v.value?.data?.format === 'reg');
const files = computed(() => v.value?.files ?? []);
const fileLabel = (f, i) => {
    if (files.value.length === 1) return 'PDF';
    const ordner = v.value?.data?.ordner?.[i];
    return ordner ? `PDF Ordner ${ordner}` : `PDF ${i + 1}`;
};
const entryTitle = e => {
    if (!e.beleg) return 'Ohne Belegnummer im Verzeichnis';
    if (e.estimated) return `${e.beleg.label} öffnen – Nummer fehlt im Verzeichnis, aus den Nachbarn erschlossen`;
    return `${e.beleg.label} öffnen`;
};
</script>

<template>
  <section v-if="v" class="card bg-base-100 shadow-sm">
    <div class="card-body gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="card-title flex-1">Aktenverzeichnis</h2>
        <template v-if="v.status === 'ok'">
          <label class="flex cursor-pointer items-center gap-1 text-xs opacity-80">
            <input v-model="leere" type="checkbox" class="toggle toggle-xs" /> Leere Register
          </label>
          <input v-model="filter" type="search" class="input input-sm w-56" placeholder="Filtern, z. B. Einvernahme" aria-label="Aktenverzeichnis filtern" />
        </template>
        <button
          v-for="(f, i) in files"
          :key="f.path"
          class="btn btn-ghost btn-sm"
          :title="`Das Aktenverzeichnis «${f.path}» als PDF rechts anzeigen`"
          @click="showDatei(akte.id, f, 'Aktenverzeichnis')"
        >
          {{ fileLabel(f, i) }}
        </button>
      </div>

      <p v-if="v.status === 'loading'" class="flex items-center gap-2 text-sm opacity-70">
        <span class="loading loading-spinner loading-sm" /> «{{ v.path }}» wird gelesen …
      </p>
      <p v-else-if="v.status === 'empty'" class="text-sm opacity-80">
        In «{{ v.path }}» wurden keine Aktenstellen erkannt. Vermutlich ist es gescannt (ohne Textebene) oder anders
        aufgebaut; mit «PDF» lässt es sich trotzdem ansehen.
      </p>
      <p v-else-if="v.status === 'error'" class="text-sm text-error">«{{ v.path }}» konnte nicht gelesen werden: {{ v.error }}</p>

      <template v-else-if="v.status === 'ok'">
        <p class="text-xs opacity-70">
          {{ v.data.count }} Aktenstellen aus «{{ v.path }}»<template v-if="filter.trim()">, {{ shown }} passen zum Filter</template>.
          Register und Unterregister aufklappen oder filtern; ein Klick auf einen Eintrag öffnet die erste Seite rechts; rot = in der Akte nicht gefunden.
          <template v-if="regFormat"> Nummern in Klammern fehlen im Verzeichnis und sind aus den Nachbarn erschlossen.</template>
        </p>
        <p v-if="!registers.length" class="text-sm opacity-60">Nichts gefunden.</p>
        <details v-for="reg in registers" :key="reg.nr" class="verzeichnis-register" :open="!!filter.trim()">
          <summary class="cursor-pointer select-none py-1 font-semibold">
            <span :title="reg.inferred ? 'Die Nummer fehlt in der Textebene des Verzeichnisses; aus der Reihenfolge erschlossen' : undefined">Register {{ reg.nr }}</span>
            <span class="ml-1 font-normal opacity-80">{{ reg.title }}</span>
            <div v-if="reg.subtitle" class="ml-4 text-sm font-normal opacity-70">{{ reg.subtitle }}</div>
          </summary>
          <!-- Aufklappbar nur mit Titelzeile und Einträgen; Register/Beleg-Akten haben keine Gruppen -->
          <component
            :is="isFoldable(g) ? 'details' : 'div'"
            v-for="g in reg.groups"
            :key="g.nr"
            class="mb-1 ml-4"
            :open="isFoldable(g) ? !!filter.trim() : undefined"
          >
            <component :is="isFoldable(g) ? 'summary' : 'div'" v-if="g.nr || g.title" class="py-0.5 text-sm" :class="{ 'cursor-pointer select-none': isFoldable(g) }">
              <span class="font-semibold">{{ g.nr }}</span> <span class="opacity-80">{{ g.title }}</span>
            </component>
            <button
              v-for="e in g.entries"
              :key="e.id"
              type="button"
              class="grid w-full gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-base-200 disabled:cursor-default"
              :class="regFormat ? 'grid-cols-[6rem_minmax(0,1fr)]' : 'grid-cols-[7rem_5.5rem_minmax(0,1fr)]'"
              :disabled="!e.beleg"
              :title="entryTitle(e)"
              @click="open(e)"
            >
              <span v-if="e.beleg" class="beleg justify-self-start" :class="[`beleg-${status(e)}`, { 'italic opacity-80': e.estimated }]">{{ eintragLabel(e) }}</span>
              <span v-else class="opacity-50">–</span>
              <span v-if="!regFormat" class="opacity-70">{{ e.date }}</span>
              <span>{{ e.text }}</span>
            </button>
          </component>
        </details>
      </template>
    </div>
  </section>
</template>
