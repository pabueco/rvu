<script setup lang="ts">
import { checksBreakdown } from '@core/domain/prStatus'
import type { SidebarPr } from '@core/views/sidebar'

// Only what still needs doing: running and passing checks stay quiet, and so do
// resolved threads, so a failure stands out. Failures go last, so their red lines up
// along the edge.
const props = defineProps<{ item: SidebarPr }>()

const failing = computed(() => {
  const checks = props.item.pr.signals?.checks
  return checks?.state === 'failure' ? checks : null
})
const threads = computed(() => {
  const progress = props.item.threads
  const open = progress ? progress.total - progress.resolved : 0
  return open && progress ? { open, total: progress.total } : null
})
</script>

<template>
  <span v-if="threads || item.conflicts || failing" class="flex shrink-0 items-center gap-2.5 tabular-nums">
    <span
      v-if="threads"
      class="inline-flex items-center gap-0.5 text-muted"
      :title="`${threads.open} of ${threads.total} threads unresolved`"
    >
      <UIcon name="i-lucide-message-square" class="size-3" aria-hidden="true" />
      {{ threads.open }}<span class="sr-only"> unresolved</span>
    </span>
    <span v-if="item.conflicts" class="inline-flex text-error" title="Has conflicts with the base branch">
      <UIcon name="i-lucide-git-merge-conflict" class="size-3" aria-hidden="true" />
      <span class="sr-only">Conflicts</span>
    </span>
    <span v-if="failing" class="inline-flex items-center gap-0.5 text-error" :title="checksBreakdown(failing)">
      <UIcon name="i-lucide-circle-x" class="size-3" aria-hidden="true" />
      {{ failing.failed }}<span class="sr-only"> failing</span>
    </span>
  </span>
</template>
