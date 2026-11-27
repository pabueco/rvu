<script setup lang="ts">
import { lineLabel, type LineSpan } from '@core/domain/codeLocation'
import { dirOf, nameOf } from '@core/views/fileTree'

defineProps<{
  path: string
  /** The lines it's about, shown after the name. */
  lines?: LineSpan | null
}>()
</script>

<template>
  <!-- The folder gives way first, then the name truncates; the lines stay readable. -->
  <span class="flex min-w-0">
    <span v-if="dirOf(path)" class="min-w-0 truncate">{{ dirOf(path) }}/</span>
    <span class="flex min-w-0 max-w-full shrink-0">
      <span class="min-w-0 truncate text-highlighted">{{ nameOf(path) }}</span>
      <span v-if="lines" class="shrink-0 ps-2">{{ lineLabel(lines) }}</span>
    </span>
  </span>
</template>
