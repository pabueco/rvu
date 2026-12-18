<script setup lang="ts">
import { lineLabel, type LineSpan } from '@core/domain/codeLocation'
import { dirOf, nameOf } from '@core/views/fileTree'
import type { Span } from '@core/views/textMatch'

const props = withDefaults(
  defineProps<{
    path: string
    /** The lines it's about, shown after the name. */
    lines?: LineSpan | null
    /** Search matches in the path. */
    marks?: readonly Span[]
  }>(),
  { lines: null, marks: () => [] },
)

const nameStart = computed(() => props.path.length - nameOf(props.path).length)
</script>

<template>
  <!-- The folder gives way first, then the name truncates; the lines stay readable. -->
  <span class="flex min-w-0">
    <MarkedText v-if="dirOf(path)" class="min-w-0 truncate" :text="`${dirOf(path)}/`" :spans="marks" />
    <span class="flex min-w-0 max-w-full shrink-0">
      <MarkedText class="min-w-0 truncate text-highlighted" :text="nameOf(path)" :spans="marks" :offset="nameStart" />
      <span v-if="lines" class="shrink-0 ps-2">{{ lineLabel(lines) }}</span>
    </span>
  </span>
</template>
