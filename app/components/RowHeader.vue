<script setup lang="ts">
import { ROW_COLUMNS, STEP_BAR, STEP_BARS, WIDE_ONLY } from '~/lib/rowColumns'

// The column names over rows on `ROW_COLUMNS`, each bar's name over its bar, so the bars
// are learnable without words on the rows. Stays in view while scrolling, above the rows'
// glyphs and rails. Sticking stops short of the page's padding, so it's offset by that
// padding to reach the top edge.
defineProps<{
  /** What the rows are: "Stack or PR", or "PR". */
  first: string
  /** What the rows' times say. */
  time: string
}>()

const STEPS = ['Review', 'Checks', 'Merge']
</script>

<template>
  <div :class="[ROW_COLUMNS, 'sticky -top-4 z-30 h-8 border-b border-default bg-default text-xs text-muted']">
    <span class="col-start-3">{{ first }}</span>
    <span>Status</span>
    <span :class="STEP_BARS">
      <span v-for="step in STEPS" :key="step" :class="STEP_BAR">{{ step }}</span>
    </span>
    <span>Threads</span>
    <span class="justify-end" :class="WIDE_ONLY">Size</span>
    <span class="text-right">{{ time }}</span>
  </div>
</template>
