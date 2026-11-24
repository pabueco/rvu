<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'

const props = defineProps<{
  stats: PullRequest['stats']
  /** For one file, whose count would always say 1. */
  hideFiles?: boolean
}>()

const files = computed(() => {
  const count = props.stats?.changedFiles ?? 0
  return `${count} ${count === 1 ? 'file' : 'files'}`
})
</script>

<template>
  <span v-if="stats" class="flex items-center gap-1.5 tabular-nums font-mono">
    <span v-if="!hideFiles">{{ files }}</span>
    <span class="text-success">+{{ stats.additions }}</span>
    <span class="text-error">−{{ stats.deletions }}</span>
  </span>
</template>
