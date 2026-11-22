<script setup>
// Inhaltsverzeichnis als Baum: Überschriften mit Unterüberschriften lassen sich auf- und zuklappen
// (zu Beginn zugeklappt); ein Klick auf den Titel springt zur Überschrift.
import { ChevronRightIcon } from '@heroicons/vue/20/solid';

defineOptions({ name: 'TocTree' });
defineProps({
    nodes: { type: Array, required: true },
    /** Set der aufgeklappten IDs (reaktiv, gemeinsam für den ganzen Baum) */
    open: { type: Object, required: true },
    depth: { type: Number, default: 0 },
});
const emit = defineEmits(['jump']);
</script>

<template>
  <ul>
    <li v-for="n in nodes" :key="n.id">
      <div class="flex items-center" :style="{ paddingLeft: `${depth * 0.75}rem` }">
        <button
          v-if="n.children.length"
          type="button"
          class="-ml-0.5 shrink-0 rounded p-0.5 opacity-60 hover:bg-base-200 hover:opacity-100"
          :aria-expanded="open.has(n.id)"
          :title="open.has(n.id) ? 'Unterabschnitte zuklappen' : `Unterabschnitte aufklappen (${n.children.length})`"
          @click="open.has(n.id) ? open.delete(n.id) : open.add(n.id)"
        ><ChevronRightIcon class="size-4 transition-transform" :class="{ 'rotate-90': open.has(n.id) }" /></button>
        <span v-else class="w-5 shrink-0" />
        <button class="min-w-0 flex-1 truncate py-0.5 text-left hover:underline" :title="[n.number, n.text].filter(Boolean).join(' ')" @click="emit('jump', n.id)">
          {{ [n.number, n.text].filter(Boolean).join(' ') }}
        </button>
      </div>
      <TocTree v-if="n.children.length && open.has(n.id)" :nodes="n.children" :open="open" :depth="depth + 1" @jump="emit('jump', $event)" />
    </li>
  </ul>
</template>
