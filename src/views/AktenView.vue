<script setup>
// Akten verknüpfen und Belegstellen nachschlagen (Etappe 1).
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { ArchiveBoxIcon, FolderIcon } from '@heroicons/vue/24/outline';
import {
    activeAkte, addBeispielAkte, akten, allowAkte, COPY_CONFIRM_BYTES, copySupported, createAkte, freeStorage, isZip,
    laufwerke, laufwerkGesperrt, measureAkte, pickAkte, readAkte, removeAkte, renameAkte, replaceHandle, setActive, setLaufwerke,
} from '../akten/aktenStore.js';
import { showBeleg } from '../akten/belegViewer.js';
import QuickPaste from '../components/QuickPaste.vue';
import AktenVerzeichnis from '../components/AktenVerzeichnis.vue';

const emit = defineEmits(['navigate']);

const query = ref('');
// Akten: nur die gewählte zeigen; zum Wechseln oder Verknüpfen aufklappen
const expanded = ref(false);
const showAll = computed(() => expanded.value || !akten.list.length || !activeAkte());
const visibleAkten = computed(() => (showAll.value ? akten.list : akten.list.filter(a => a.id === akten.activeId)));
const queryInput = ref(null);
const addError = ref('');
const editing = ref(null);
const editName = ref('');
const filter = ref('');
const showOthers = ref(false);

const active = computed(() => activeAkte());

function open() {
    if (query.value.trim()) showBeleg(akten.activeId, query.value.trim());
}

// --- Verknüpfen oder kopieren ---------------------------------------------------------------

// Kopie in den App-Speicher: bewusst nicht voreingestellt und nicht gemerkt
const copyMode = ref(false);
const measuring = ref(false);
const pending = ref(null); // {handle, info, free}: wartet auf Bestätigung (gross)
const progress = ref(null);
let abortCopy = null;

function formatBytes(bytes) {
    const mb = bytes / 1024 / 1024;
    if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
    if (mb < 0.1) return '< 0.1 MB';
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

async function add(kind) {
    addError.value = '';
    pending.value = null;
    let handle;
    try {
        handle = await pickAkte(kind);
    } catch (err) {
        if (err?.name !== 'AbortError') addError.value = err.message;
        return;
    }
    if (!copyMode.value || !copySupported) {
        await finish(handle);
        return;
    }
    measuring.value = true;
    try {
        const info = await measureAkte(handle);
        const free = await freeStorage();
        if (!info.files.length) {
            addError.value = 'Im gewählten Ordner liegen keine PDF.';
        } else if (free !== null && info.bytes > free) {
            addError.value = `Zu wenig Platz im App-Speicher: Die Akte braucht ${formatBytes(info.bytes)}, frei sind etwa ${formatBytes(free)}. Ohne Kopie verknüpfen geht.`;
            pending.value = { handle, info, free, noRoom: true };
        } else if (info.bytes > COPY_CONFIRM_BYTES) {
            pending.value = { handle, info, free };
        } else {
            await finish(handle, info);
        }
    } catch (err) {
        addError.value = err.message;
    } finally {
        measuring.value = false;
    }
}

async function finish(handle, info = null) {
    pending.value = null;
    try {
        if (info) {
            abortCopy = new AbortController();
            progress.value = { files: 0, totalFiles: info.files.length, bytes: 0, totalBytes: info.bytes, path: '' };
        }
        await createAkte(handle, info ? { copy: info, onProgress: p => (progress.value = p), signal: abortCopy.signal } : {});
        expanded.value = false;
    } catch (err) {
        addError.value = err?.name === 'AbortError' ? 'Kopieren abgebrochen; es wurde nichts gespeichert.' : err.message;
    } finally {
        progress.value = null;
        abortCopy = null;
    }
}

async function replace(akte, kind) {
    try {
        await replaceHandle(akte, kind);
    } catch (err) {
        if (err?.name !== 'AbortError') akte.error = err.message;
    }
}

// Eine Kopie zu löschen ist teuer (neu kopieren dauert): deshalb ein zweiter Klick
const confirmRemove = ref(null);
async function remove(akte) {
    // Kein confirm(): Dialoge des Browsers blockieren die Seite; die Verknüpfung ist schnell neu gesetzt
    if (akte.copy && confirmRemove.value !== akte.id) {
        confirmRemove.value = akte.id;
        return;
    }
    confirmRemove.value = null;
    await removeAkte(akte);
}

async function startEdit(akte) {
    editing.value = akte.id;
    editName.value = akte.name;
    await nextTick();
    document.getElementById(`name-${akte.id}`)?.select();
}

async function saveEdit(akte) {
    if (editing.value !== akte.id) return;
    editing.value = null;
    if (editName.value.trim() && editName.value.trim() !== akte.name) await renameAkte(akte, editName.value);
}

/** "pag. 10.1.1 – pag. 10.1.3", "Reg. 2 Bel. 200 ff." */
function range({ name, first, last }) {
    return last !== null ? `${name(first)} – ${name(last)}` : `${name(first)} ff.`;
}

const entries = computed(() => {
    const list = active.value?.index?.entries ?? [];
    const f = filter.value.trim().toLowerCase();
    if (!f) return list;
    return list.filter(e => e.path.toLowerCase().includes(f) || range(e.pagination).toLowerCase().includes(f));
});

// "/" springt ins Suchfeld (ausser beim Tippen in einem anderen Feld)
function onKeydown(e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    e.preventDefault();
    queryInput.value?.focus();
}
onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div class="space-y-4">
    <div v-if="!akten.supported" role="alert" class="alert alert-warning alert-soft text-sm">
      Der Zugriff auf Akten geht nur in Chrome oder Edge (File System Access API). In diesem Browser lassen sich
      keine Akten verknüpfen.
    </div>

    <!-- Belegstelle nachschlagen -->
    <section class="card bg-base-100 shadow-sm">
      <div class="card-body gap-3">
        <h2 class="card-title">Belegstelle nachschlagen</h2>
        <div class="flex flex-wrap items-start gap-2">
        <QuickPaste v-if="akten.supported" @navigate="emit('navigate', $event)" />
        <form class="flex min-w-80 flex-[2] flex-wrap items-center gap-2" @submit.prevent="open">
          <input
            ref="queryInput"
            v-model="query"
            type="search"
            class="input min-w-64 flex-1"
            placeholder="z. B. pag. 10.1.7, 3.1.205, R3B4 oder Reg. 4 Bel. 5 Ziff. 8"
            aria-label="Belegstelle"
            :disabled="!akten.supported"
          />
          <select
            v-if="akten.list.length > 1"
            class="select w-56"
            :value="akten.activeId"
            aria-label="Akte"
            @change="setActive($event.target.value)"
          >
            <option v-for="a in akten.list" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
          <button class="btn btn-primary" :disabled="!query.trim() || !akten.supported">Öffnen</button>
        </form>
        </div>
        <p class="text-xs opacity-70">
          Die Seite erscheint rechts. Taste <kbd class="kbd kbd-xs">/</kbd> springt hierher,
          <kbd class="kbd kbd-xs">Esc</kbd> schliesst die Ansicht.
          In die Schnellablage links einen kopierten Absatz einfügen (Ctrl+V): Die erste Belegstelle öffnet
          sich sofort, die übrigen stehen darunter zum Anklicken.
          <template v-if="active"> Gesucht wird in der Akte «{{ active.name }}».</template>
        </p>
      </div>
    </section>

    <!-- Verknüpfte Akten -->
    <section class="card bg-base-100 shadow-sm">
      <div class="card-body gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="card-title">Akten</h2>
          <button
            v-if="akten.list.length && active"
            class="btn btn-sm btn-ghost ml-auto"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >{{ expanded ? 'Zuklappen' : akten.list.length > 1 ? `Andere Akte wählen (${akten.list.length})` : 'Akte hinzufügen' }}</button>
          <div v-if="showAll" class="flex w-full flex-wrap justify-end gap-2">
            <button class="btn btn-sm btn-primary" :disabled="!akten.supported || !!progress || measuring || !laufwerke.an" @click="add('ordner')">
              <FolderIcon class="size-4" /> Ordner verknüpfen
            </button>
            <button class="btn btn-sm" :disabled="!akten.supported || !!progress || measuring || !laufwerke.an" @click="add('zip')">
              <ArchiveBoxIcon class="size-4" /> ZIP-Datei verknüpfen
            </button>
            <button
              class="btn btn-sm btn-ghost"
              :disabled="!akten.supported"
              title="Erfundene Akte zum Ausprobieren, passend zum Beispiel-Zirkulationsblatt unter «Dokument»"
              @click="addBeispielAkte().then(() => { expanded = false; }, err => { addError = err.message; })"
            >Beispielakte</button>
          </div>
        </div>
        <div v-if="!laufwerke.an" role="alert" class="alert alert-error alert-soft flex flex-wrap text-sm">
          <span class="flex-1">
            <b>Zugriff auf Laufwerke gesperrt.</b> Ordner und ZIP-Dateien werden nicht gelesen, weder auf diesem Rechner noch
            auf Netzlaufwerken. Verfügbar sind nur Akten mit Kopie im App-Speicher und die Beispielakte.
          </span>
          <button class="btn btn-sm" @click="setLaufwerke(true)">Wieder erlauben</button>
        </div>
        <p v-else class="text-xs opacity-70">
          «Lokal» heisst: kein Internet. Ordner und ZIP-Dateien auf diesem Rechner und auf <b>Netzlaufwerken im Intranet</b>
          bleiben lesbar; sie kommen über das Betriebssystem, nicht aus dem Internet. Oben mit
          <button class="link" @click="setLaufwerke(false)">«Laufwerke»</button> lässt sich dieser Zugriff sperren.
        </p>
        <p v-if="showAll" class="text-sm opacity-80">
          Ein Ordner (mit Unterordnern) oder eine ZIP-Datei mit den PDF einer Akte. Ohne die Option «In den App-Speicher
          kopieren» wird nichts kopiert: Der Browser erhält nur Lesezugriff auf das Original. Die PDF werden an ihrem Namen erkannt, z. B. <code>pag_10_1_1-12.pdf</code>,
          <code>R2B200ff.pdf</code>, <code>R4.pdf</code>. Der Kurzname der Akte steht in Links auf eine Belegstelle.
        </p>
        <p v-if="showAll" class="text-xs opacity-70">
          Zur Rückfrage des Browsers («Dateien hochladen?», «Dateien ansehen?»): Den Wortlaut legt der Browser fest,
          die App kann ihn nicht ändern. Sie verlangt nur Lesezugriff; hochgeladen oder verändert wird nichts, und im
          Modus «Lokal» lässt der Torwächter ohnehin keine Verbindung ins Internet zu.
        </p>
        <label v-if="showAll && copySupported" class="flex cursor-pointer items-start gap-3 rounded-box bg-base-200 p-3 text-sm">
          <input v-model="copyMode" type="checkbox" class="checkbox checkbox-sm mt-0.5" :disabled="!!progress" />
          <span>
            <span class="font-semibold">Inhalt in den App-Speicher kopieren</span> – für Akten auf einem Netzlaufwerk
            <span class="mt-1 block opacity-80">
              Beim Verknüpfen werden die PDF des Ordners (bzw. die ZIP-Datei) einmal in den Speicher dieses Browsers
              kopiert. Danach lässt sich die App mit dieser Akte <b>vollständig ohne Internetverbindung</b> und ohne
              Netzlaufwerk starten und nutzen, auch unterwegs. Die Kopie bleibt auf diesem Rechner (sie geht nicht ins
              Internet), bis du die Akte entfernst. Spätere Änderungen am Original werden nicht übernommen; dafür die Akte
              entfernen und neu kopieren. Ab {{ formatBytes(COPY_CONFIRM_BYTES) }} fragt die App vor dem Kopieren nach.
            </span>
          </span>
        </label>

        <p v-if="measuring" class="flex items-center gap-2 text-sm opacity-80">
          <span class="loading loading-spinner loading-sm" /> Grösse wird ermittelt …
        </p>

        <div v-if="pending" role="alert" class="alert alert-warning alert-soft flex-col items-start gap-2 text-sm">
          <p>
            «{{ pending.handle.name }}» ist <b>{{ formatBytes(pending.info.bytes) }}</b> gross
            ({{ pending.info.files.length }} {{ pending.info.files.length === 1 ? 'Datei' : 'PDF' }}).
            <template v-if="!pending.noRoom">
              Wirklich in den App-Speicher kopieren? Das dauert eine Weile und belegt so viel Platz auf diesem Rechner<template v-if="pending.free">
              (frei: etwa {{ formatBytes(pending.free) }})</template>.
            </template>
          </p>
          <div class="flex flex-wrap gap-2">
            <button v-if="!pending.noRoom" class="btn btn-sm btn-warning" @click="finish(pending.handle, pending.info)">
              Ja, {{ formatBytes(pending.info.bytes) }} kopieren
            </button>
            <button class="btn btn-sm" @click="finish(pending.handle)">Nur verknüpfen (ohne Kopie)</button>
            <button class="btn btn-sm btn-ghost" @click="pending = null; addError = ''">Abbrechen</button>
          </div>
        </div>

        <div v-if="progress" class="space-y-1 text-sm">
          <div class="flex items-center gap-2">
            <span class="flex-1">
              Kopiere {{ progress.files }} von {{ progress.totalFiles }} · {{ formatBytes(progress.bytes) }} von {{ formatBytes(progress.totalBytes) }}
            </span>
            <button class="btn btn-ghost btn-xs" @click="abortCopy?.abort()">Abbrechen</button>
          </div>
          <progress class="progress progress-primary w-full" :value="progress.bytes" :max="progress.totalBytes || 1" />
          <p class="truncate text-xs opacity-60">{{ progress.path }}</p>
        </div>

        <p v-if="addError" class="text-sm text-error">{{ addError }}</p>

        <p v-if="akten.loaded && !akten.list.length && akten.supported" class="text-sm opacity-60">
          Noch keine Akte verknüpft.
        </p>

        <ul class="divide-y divide-base-300">
          <li v-for="akte in visibleAkten" :key="akte.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-sm">
            <input
              type="radio"
              class="radio radio-sm"
              name="aktive-akte"
              :checked="akten.activeId === akte.id"
              :aria-label="`Akte ${akte.name} wählen`"
              @change="setActive(akte.id); expanded = false"
            />
            <div class="min-w-48">
              <input
                v-if="editing === akte.id"
                :id="`name-${akte.id}`"
                v-model="editName"
                class="input input-sm w-56"
                aria-label="Kurzname"
                @keydown.enter.prevent="saveEdit(akte)"
                @keydown.esc.prevent="editing = null"
                @blur="saveEdit(akte)"
              />
              <button
                v-else
                class="font-semibold hover:underline"
                title="Kurzname ändern"
                @click="startEdit(akte)"
              >{{ akte.name }}</button>
              <div class="flex items-center gap-1 text-xs opacity-60">
                <component :is="isZip(akte.handle) ? ArchiveBoxIcon : FolderIcon" class="size-3.5" />
                <template v-if="akte.copy">
                  Kopie von «{{ akte.copy.source }}» im App-Speicher · {{ formatBytes(akte.copy.bytes) }} ·
                  {{ new Date(akte.copy.at).toLocaleDateString('de-CH') }}
                </template>
                <template v-else>{{ akte.handle.name }}</template><span v-if="akte.temporary">&nbsp;· mitgeliefert, bis zum Neuladen</span>
              </div>
            </div>

            <div class="flex-1">
              <span v-if="laufwerkGesperrt(akte)" class="text-error">Laufwerkzugriff gesperrt</span>
              <button v-else-if="akte.permission && akte.permission !== 'granted'" class="btn btn-xs btn-primary" @click="allowAkte(akte)">
                Zugriff erlauben
              </button>
              <span v-else-if="akte.reading" class="flex items-center gap-1 opacity-70">
                <span class="loading loading-spinner loading-xs" />wird eingelesen …
              </span>
              <span v-else-if="akte.index" class="opacity-80">
                {{ akte.index.entries.length }} PDF erkannt<span v-if="akte.index.unrecognized.length" class="text-warning">,
                  {{ akte.index.unrecognized.length }} ohne Aktenschema</span>
              </span>
              <p v-if="akte.error" class="text-error">{{ akte.error }}</p>
            </div>

            <div class="flex gap-1">
              <button
                class="btn btn-ghost btn-xs"
                :disabled="akte.reading || akte.permission !== 'granted' || laufwerkGesperrt(akte)"
                @click="readAkte(akte, true)"
              >Neu einlesen</button>
              <button v-if="!akte.temporary && !akte.copy && laufwerke.an" class="btn btn-ghost btn-xs" @click="replace(akte, isZip(akte.handle) ? 'zip' : 'ordner')">
                {{ isZip(akte.handle) ? 'Andere ZIP' : 'Anderer Ordner' }}
              </button>
              <button
                class="btn btn-ghost btn-xs text-error"
                :class="{ 'btn-error btn-soft': confirmRemove === akte.id }"
                :title="akte.copy ? 'Akte entfernen und die Kopie im App-Speicher löschen (das Original bleibt)' : 'Verknüpfung lösen (die Dateien bleiben)'"
                @click="remove(akte)"
                @blur="confirmRemove = null"
              >{{ confirmRemove === akte.id ? 'Kopie wirklich löschen?' : 'Entfernen' }}</button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <AktenVerzeichnis v-if="active" :akte="active" />

    <!-- Inhalt der gewählten Akte -->
    <section v-if="active?.index" class="card bg-base-100 shadow-sm">
      <div class="card-body gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="card-title">Inhalt von «{{ active.name }}»</h2>
          <input v-model="filter" type="search" class="input input-sm ml-auto w-56" placeholder="Filtern" aria-label="Dateien filtern" />
        </div>
        <p v-if="!active.index.entries.length" class="text-sm opacity-70">
          Keine PDF mit Aktenschema gefunden.
        </p>
        <div v-else class="max-h-[60vh] overflow-auto">
          <table class="table table-sm table-pin-rows">
            <thead><tr><th>Belege</th><th>Datei</th></tr></thead>
            <tbody>
              <tr
                v-for="entry in entries"
                :key="entry.path"
                class="cursor-pointer hover:bg-base-200"
                @click="showBeleg(active.id, entry.pagination.name(entry.pagination.first))"
              >
                <td class="whitespace-nowrap">{{ range(entry.pagination) }}</td>
                <td class="break-all opacity-80">{{ entry.path }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="active.index.unrecognized.length || active.index.excerpts.length" class="text-sm">
          <button class="link opacity-80" @click="showOthers = !showOthers">
            {{ showOthers ? 'Weitere Dateien ausblenden' : 'Weitere Dateien anzeigen' }}
            ({{ active.index.unrecognized.length + active.index.excerpts.length }})
          </button>
          <div v-if="showOthers" class="mt-2 grid gap-3 md:grid-cols-2">
            <div v-if="active.index.unrecognized.length">
              <p class="font-semibold text-warning">Ohne Aktenschema (werden nicht gefunden)</p>
              <ul class="mt-1 list-disc pl-5 opacity-80">
                <li v-for="path in active.index.unrecognized" :key="path" class="break-all">{{ path }}</li>
              </ul>
            </div>
            <div v-if="active.index.excerpts.length">
              <p class="font-semibold">Auszüge aus PDF-XChange (übersprungen, Seiten des Originals)</p>
              <ul class="mt-1 list-disc pl-5 opacity-80">
                <li v-for="path in active.index.excerpts" :key="path" class="break-all">{{ path }}</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
