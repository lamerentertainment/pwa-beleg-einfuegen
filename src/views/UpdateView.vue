<script setup>
import { computed } from 'vue';
import { applyUpdate, BUILD, checkForUpdate, connection, downloadUpdate } from '../net/connection.js';
import { kommentare, ladeKommentarVerzeichnisse, vergissKommentarVerzeichnisse } from '../zitate/kommentare.js';

const kIndex = computed(() => kommentare.index);
const kAnzahl = computed(() => ({
    ok: Object.keys(kIndex.value?.ok ?? {}).length,
    gl: Object.keys(kIndex.value?.gl ?? {}).length,
}));

const connected = computed(() => connection.mode === 'verbunden');
const update = computed(() => connection.update);
const time = ts => new Date(ts).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'medium' });
</script>

<template>
  <div class="space-y-4">
    <section class="card bg-base-100 shadow-sm">
      <div class="card-body gap-3 text-sm">
        <h2 class="card-title">Programmupdate</h2>
        <p>
          Installiert: <strong>{{ BUILD.version }}</strong>, Build <code>{{ BUILD.id.slice(0, 7) }}</code>&nbsp;<span class="opacity-60">({{ time(BUILD.date) }})</span>
        </p>

        <div class="flex flex-wrap items-center gap-3">
          <button
            class="btn btn-sm"
            :disabled="!connected || ['pruefen', 'laden'].includes(update.status)"
            @click="checkForUpdate"
          >
            Nach Updates suchen
          </button>
          <span v-if="!connected" class="text-xs opacity-60">Dafür oben zuerst «Internetverbindung herstellen» wählen.</span>
          <span v-if="update.status === 'pruefen'" class="loading loading-spinner loading-sm" />
          <span v-if="update.status === 'aktuell'" class="text-success">Die App ist auf dem neuesten Stand.</span>
          <span v-if="update.status === 'fehler'" class="text-error">{{ update.error }}</span>
        </div>

        <div v-if="update.status === 'verfuegbar' || update.status === 'laden'" class="rounded-box bg-base-200 p-3">
          <p>
            Neue Version <strong>{{ update.remote.version }}</strong>, Build <code>{{ update.remote.id.slice(0, 7) }}</code>&nbsp;<span class="opacity-60">({{ time(update.remote.date) }})</span>
          </p>
          <p v-if="update.remote.message" class="opacity-80">«{{ update.remote.message }}»</p>
          <p class="mt-1">
            <a class="link" :href="`${update.remote.repository}/compare/${BUILD.commit}...${update.remote.commit}`" target="_blank" rel="noopener noreferrer">
              Änderungen im Quellcode ansehen
            </a>
          </p>
          <button class="btn btn-sm btn-primary mt-2" :disabled="update.status === 'laden'" @click="downloadUpdate">
            <span v-if="update.status === 'laden'" class="loading loading-spinner loading-xs" />
            Update laden
          </button>
        </div>

        <div v-if="update.status === 'bereit'" class="rounded-box bg-base-200 p-3">
          <p>Die neue Version ist geladen. Sie wird beim Neuladen aktiv.</p>
          <button class="btn btn-sm btn-primary mt-2" @click="applyUpdate">Jetzt neu laden</button>
        </div>
      </div>
    </section>

    <!-- Verzeichnisse der Kommentare (Gesetzesartikel → Onlinekommentar, Glossagens) -->
    <section class="card bg-base-100 shadow-sm">
      <div class="card-body gap-3 text-sm">
        <h2 class="card-title">Kommentarverzeichnisse</h2>
        <p v-if="kIndex">
          Stand: <strong>{{ time(kIndex.at) }}</strong> ·
          Onlinekommentar {{ kAnzahl.ok }} Artikel · Glossagens {{ kAnzahl.gl }} Artikel
        </p>
        <p v-else class="opacity-80">Noch nicht geladen. Ohne Verzeichnisse erscheinen keine Kommentar-Links bei den Gesetzesartikeln.</p>
        <p class="opacity-80">
          Beim Aktualisieren stellt die App <b>kurz eine Internetverbindung</b> her (einige Sekunden) und lädt die
          öffentlichen Verzeichnisse aller Kommentare von <b>onlinekommentar.ch</b> und <b>glossagens.ch</b>; danach
          schaltet sie sofort zurück auf «lokal» (war sie schon verbunden, bleibt sie es). Übertragen wird nichts aus
          deinen Dokumenten – die Zuordnung zu den Artikeln geschieht hier im Browser. Die Abrufe stehen im
          Internetverbindungsprotokoll.
        </p>
        <div class="flex flex-wrap items-center gap-3">
          <button class="btn btn-sm" :disabled="kommentare.status === 'laden' || connection.gatekeeper === 'start'" @click="ladeKommentarVerzeichnisse">
            <span v-if="kommentare.status === 'laden'" class="loading loading-spinner loading-xs" />
            {{ kIndex ? 'Verzeichnisse aktualisieren' : 'Verzeichnisse laden' }}
          </button>
          <span v-if="kommentare.status === 'laden'" class="text-xs opacity-70">{{ kommentare.progress }}</span>
          <span v-else-if="kommentare.status === 'fehler'" class="text-error">Laden fehlgeschlagen: {{ kommentare.error }}</span>
          <button v-if="kIndex && kommentare.status !== 'laden'" class="btn btn-ghost btn-sm" title="Gespeicherte Verzeichnisse in diesem Browser löschen" @click="vergissKommentarVerzeichnisse">
            Löschen
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
