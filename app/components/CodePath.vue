<script setup lang="ts">
import type { LineSpan } from '@core/domain/codeLocation'

defineProps<{
  path: string
  /** The lines it's about, shown after the name and copied with the path. */
  lines?: LineSpan | null
}>()

defineEmits<{ copy: [] }>()
</script>

<template>
  <AppTooltip :text="lines ? 'Copy path and lines' : 'Copy path'" side="top">
    <button
      type="button"
      class="min-w-0 flex -mx-1.5 px-1.5 py-0.5 rounded-md font-mono text-sm text-muted hover:bg-elevated cursor-pointer"
      @click="$emit('copy')"
    >
      <FilePath :path="path" :lines="lines" />
    </button>
  </AppTooltip>
</template>
