<script setup>
// Absätze und Tabellen eines Dokuments, mit den Farben und Hervorhebungen aus Word und den
// Belegstellen als anklickbare Stellen. Ruft sich für Tabellenzellen selbst auf.
defineOptions({ name: 'DocBlocks' });

const props = defineProps({
    blocks: { type: Array, required: true },
    /** Absatz-ID → {groups, hits} (siehe DokumentView.vue) */
    marks: { type: Object, required: true },
    /** Index der Stelle → 'ok' | 'fehlt' | 'unbekannt' */
    status: { type: Function, required: true },
    /** Stelle → Beschreibung aus dem Aktenverzeichnis ('' ohne) */
    describe: { type: Function, default: () => '' },
    /** Fundstelle (Urteil, Artikel) → im Text hervorheben? Sonst schlichter Text (springbar). */
    zitatAn: { type: Function, default: () => true },
});
const emit = defineEmits(['beleg', 'note']);

const TAG = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
const tag = p => TAG[Math.min(p.level, 6)];

function paragraphStyle(p) {
    const style = {};
    if (p.align && p.align !== 'left') style.textAlign = p.align;
    // Twips (1/1440 Zoll) → px; Einzüge nur andeuten, die Leseansicht ist schmaler als A4
    if (p.indent && !p.level) style.paddingLeft = `${Math.min(p.indent / 15, 120)}px`;
    return style;
}

function runStyle(fmt) {
    const style = {};
    if (fmt.color && fmt.color !== 'auto') style.color = fmt.color;
    const bg = fmt.bg && fmt.bg !== 'none' ? fmt.bg : fmt.shd;
    if (bg) style.backgroundColor = bg;
    if (fmt.b) style.fontWeight = 700;
    if (fmt.i) style.fontStyle = 'italic';
    const lines = [fmt.u && 'underline', fmt.s && 'line-through'].filter(Boolean);
    if (lines.length) style.textDecoration = lines.join(' ');
    if (fmt.caps) style.textTransform = 'uppercase';
    if (fmt.smallCaps) style.fontVariant = 'small-caps';
    return style;
}

const vaTag = fmt => (fmt.va === 'sup' ? 'sup' : fmt.va === 'sub' ? 'sub' : 'span');
const groupsOf = p => props.marks[p.id]?.groups ?? [{ hit: null, pieces: p.runs.map(run => ({ text: run.text, run })) }];
const hitOf = (p, i) => props.marks[p.id].hits[i];
</script>

<template>
  <template v-for="(block, b) in blocks" :key="block.id ?? `t${b}`">
    <table v-if="block.type === 'table'" class="doc-table">
      <tbody>
        <tr v-for="(row, r) in block.rows" :key="r">
          <td v-for="(cell, c) in row.cells" :key="c" :colspan="cell.colSpan" :rowspan="cell.rowSpan">
            <DocBlocks :blocks="cell.blocks" :marks="marks" :status="status" :describe="describe" :zitat-an="zitatAn" @beleg="emit('beleg', $event)" @note="emit('note', $event)" />
          </td>
        </tr>
      </tbody>
    </table>

    <component
      :is="tag(block)"
      v-else
      :id="block.id"
      class="doc-p"
      :class="{ 'doc-empty': !block.text.trim() }"
      :style="paragraphStyle(block)"
    >
      <span v-if="block.number" class="doc-number">{{ block.number }}</span>
      <template v-for="(group, g) in groupsOf(block)" :key="g">
        <a
          v-if="group.hit !== null && hitOf(block, group.hit).url && zitatAn(hitOf(block, group.hit))"
          :href="hitOf(block, group.hit).url"
          target="_blank"
          rel="noopener noreferrer"
          class="zitat"
          :class="hitOf(block, group.hit).kind === 'artikel' ? 'zitat-artikel' : 'zitat-urteil'"
          :data-stelle="`${block.id}:${group.hit}`"
          :title="`${hitOf(block, group.hit).label} – öffnet ${hitOf(block, group.hit).kind === 'artikel' ? 'Fedlex' : 'bger.li'} im Internet (neuer Tab)`"
        ><component
          :is="vaTag(piece.run.fmt)"
          v-for="(piece, k) in group.pieces"
          :key="k"
          :style="runStyle(piece.run.fmt)"
        >{{ piece.text }}</component></a>
        <span
          v-else-if="group.hit !== null && hitOf(block, group.hit).url"
          :data-stelle="`${block.id}:${group.hit}`"
        ><component
          :is="vaTag(piece.run.fmt)"
          v-for="(piece, k) in group.pieces"
          :key="k"
          :style="runStyle(piece.run.fmt)"
        >{{ piece.text }}</component></span>
        <a
          v-else-if="group.hit !== null"
          href="#"
          class="beleg"
          :class="`beleg-${status(hitOf(block, group.hit))}`"
          :data-stelle="`${block.id}:${group.hit}`"
          :title="[hitOf(block, group.hit).beleg.label, describe(hitOf(block, group.hit))].filter(Boolean).join(': ') + ' – öffnen'"
          @click.prevent="emit('beleg', hitOf(block, group.hit))"
        ><component
          :is="vaTag(piece.run.fmt)"
          v-for="(piece, k) in group.pieces"
          :key="k"
          :style="runStyle(piece.run.fmt)"
        >{{ piece.text }}</component></a>
        <template v-else>
          <template v-for="(piece, k) in group.pieces" :key="k">
            <button
              v-if="piece.run.ref"
              type="button"
              class="doc-noteref"
              :title="`Fussnote ${piece.run.ref.number}`"
              @click="emit('note', piece.run.ref.key)"
            ><sup>{{ piece.text }}</sup></button>
            <a
              v-else-if="piece.run.href"
              :href="piece.run.href"
              target="_blank"
              rel="noopener noreferrer"
              :style="runStyle(piece.run.fmt)"
              title="Öffnet im Internet (neuer Tab)"
            >{{ piece.text }}</a>
            <component :is="vaTag(piece.run.fmt)" v-else :style="runStyle(piece.run.fmt)">{{ piece.text }}</component>
          </template>
        </template>
      </template>
    </component>
  </template>
</template>
