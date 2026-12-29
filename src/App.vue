<script setup>
import { computed, onMounted, ref } from 'vue';
import ModeSwitch from './components/ModeSwitch.vue';
import BelegViewer from './components/BelegViewer.vue';
import AktenView from './views/AktenView.vue';
import DokumentView from './views/DokumentView.vue';
import UpdateView from './views/UpdateView.vue';
import VerbindungView from './views/VerbindungView.vue';
import { BUILD, connection } from './net/connection.js';
import { loadAkten } from './akten/aktenStore.js';
import { belegViewer } from './akten/belegViewer.js';
import { initLinks } from './akten/linkLaunch.js';

// Hauptmenü: die Arbeitsbereiche; Programmupdate und Verbindungsprotokoll stehen abgesetzt daneben
const steps = [
    { id: 'dokument', label: 'Dokument', component: DokumentView },
    { id: 'akten', label: 'Akten', component: AktenView },
];
const extras = [
    { id: 'update', label: 'Programmupdate', component: UpdateView },
    { id: 'verbindung', label: 'Internetverbindungsprotokoll', component: VerbindungView },
];
const tabs = [...steps, ...extras];
const active = ref('dokument');
const current = computed(() => tabs.find(tab => tab.id === active.value).component);
const loadError = ref('');

// Platz für die PDF-Ansicht am rechten Rand, damit der Inhalt daneben bedienbar bleibt
const room = computed(() => (belegViewer.open ? { paddingRight: `${belegViewer.width}px` } : {}));

onMounted(async () => {
    try {
        await loadAkten();
    } catch (err) {
        loadError.value = `Die gespeicherten Akten konnten nicht gelesen werden: ${err.message}`;
    }
    initLinks();
});
</script>

<template>
  <div class="flex min-h-screen flex-col bg-base-200" :style="room">
    <header class="border-b border-base-300 bg-base-100">
      <div class="mx-auto flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div class="flex items-center gap-2">
          <img src="/icon.svg" alt="" class="size-7" />
          <span class="font-semibold">Beleg einfügen</span>
        </div>
        <nav class="flex flex-wrap items-center gap-1" aria-label="Arbeitsbereiche">
          <button
            v-for="tab in steps"
            :key="tab.id"
            class="btn btn-sm"
            :class="active === tab.id ? 'btn-primary' : 'btn-ghost'"
            :aria-current="active === tab.id ? 'page' : undefined"
            @click="active = tab.id"
          >{{ tab.label }}</button>
        </nav>
        <nav class="ml-auto flex flex-wrap items-center gap-1" aria-label="Einstellungen">
          <button
            v-for="tab in extras"
            :key="tab.id"
            class="btn btn-sm"
            :class="active === tab.id ? 'btn-neutral' : 'btn-ghost font-normal text-base-content/60 hover:text-base-content'"
            :aria-current="active === tab.id ? 'page' : undefined"
            @click="active = tab.id"
          >{{ tab.label }}</button>
        </nav>
        <ModeSwitch />
      </div>
    </header>

    <div v-if="loadError || (connection.gatekeeper !== 'aktiv' && connection.gatekeeper !== 'start')" class="mx-auto mt-4 w-full space-y-2 px-4">
      <div v-if="loadError" role="alert" class="alert alert-error alert-soft text-sm">{{ loadError }}</div>
      <div v-if="connection.gatekeeper === 'entwicklung'" role="alert" class="alert alert-info alert-soft text-sm">
        Entwicklungsserver: Der Torwächter ist nicht aktiv, das Netzwerk wird nicht gesperrt.
        Zum Testen <code>npm run build &amp;&amp; npm run preview</code> verwenden.
      </div>
      <div v-else-if="connection.gatekeeper !== 'aktiv' && connection.gatekeeper !== 'start'" role="alert" class="alert alert-error alert-soft text-sm">
        Der Torwächter ist nicht aktiv{{ connection.error ? `: ${connection.error}` : '' }}.
        Ohne ihn kann die App nicht garantieren, dass sie offline bleibt.
      </div>
    </div>

    <main class="mx-auto w-full flex-1 px-4 py-6">
      <KeepAlive><component :is="current" @navigate="active = $event" /></KeepAlive>
    </main>

    <footer class="border-t border-base-300 bg-base-100 text-xs opacity-80">
      <div class="mx-auto flex flex-wrap gap-x-4 gap-y-1 px-4 py-3">
        <span>Version {{ BUILD.version }}</span>
        <span>Build <a class="link" :href="`${BUILD.repository}/commit/${BUILD.commit}`" target="_blank" rel="noopener noreferrer">{{ BUILD.id.slice(0, 7) }}</a><span v-if="BUILD.dirty"> (lokale Änderungen)</span></span>
        <a class="link" :href="BUILD.repository" target="_blank" rel="noopener noreferrer">Quellcode (Open Source)</a>
        <span class="ml-auto">Akten und Dokumente bleiben auf deinem Rechner.</span>
      </div>
    </footer>

    <BelegViewer />
  </div>
</template>
