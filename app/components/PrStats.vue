<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'

const props = defineProps<{ stats: PullRequest['stats'] }>()

const files = computed(() => {
  const count = props.stats?.changedFiles ?? 0
  return `${count} ${count === 1 ? 'file' : 'files'}`
})
</script>

<template>
  <span v-if="stats" class="flex items-center gap-1.5 tabular-nums">
    <span>{{ files }}</span>
    <span class="text-success">+{{ stats.additions }}</span>
    <span class="text-error">−{{ stats.deletions }}</span>
  </span>
</template>
