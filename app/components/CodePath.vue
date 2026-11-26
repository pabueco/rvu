<script setup lang="ts">
import { lineLabel, type LineSpan } from '@core/domain/codeLocation'
import { dirOf, nameOf } from '@core/views/fileTree'

defineProps<{
  path: string
  /** The lines it's about, shown after the name and copied with the path. */
  lines?: LineSpan | null
}>()

defineEmits<{ copy: [] }>()
</script>

<template>
  <AppTooltip :text="lines ? 'Copy path and lines' : 'Copy path'" side="top">
    <!-- The folder gives way first, then the name truncates; the lines stay readable. -->
    <button
      type="button"
      class="min-w-0 flex -mx-1.5 px-1.5 py-0.5 rounded-md font-mono text-sm text-muted hover:bg-elevated cursor-pointer"
      @click="$emit('copy')"
    >
      <span v-if="dirOf(path)" class="min-w-0 truncate">{{ dirOf(path) }}/</span>
      <span class="flex min-w-0 max-w-full shrink-0">
        <span class="min-w-0 truncate text-highlighted">{{ nameOf(path) }}</span>
        <span v-if="lines" class="shrink-0 ps-2">{{ lineLabel(lines) }}</span>
      </span>
    </button>
  </AppTooltip>
</template>
