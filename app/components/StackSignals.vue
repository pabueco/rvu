<script setup lang="ts">
import type { StackSignals } from '@core/views/sidebar'

// What still needs doing across a stack's PRs, added up, on its Overview row and its
// sidebar header. Failures go last, so their red lines up along the edge.
defineProps<{ signals: StackSignals }>()
</script>

<template>
  <span class="flex items-center gap-2.5 text-xs tabular-nums">
    <AppTooltip v-if="signals.openThreads" :text="`${signals.openThreads} threads unresolved`">
      <span class="inline-flex items-center gap-0.5 text-muted">
        <UIcon name="i-lucide-message-square" class="size-3" aria-hidden="true" />
        {{ signals.openThreads }}<span class="sr-only"> unresolved</span>
      </span>
    </AppTooltip>
    <AppTooltip v-if="signals.conflicts" :text="`${signals.conflicts} with conflicts`">
      <span class="inline-flex items-center text-error">
        <UIcon name="i-lucide-git-merge-conflict" class="size-3" aria-hidden="true" />
        <span class="sr-only">{{ signals.conflicts }} with conflicts</span>
      </span>
    </AppTooltip>
    <AppTooltip v-if="signals.failing" :text="`${signals.failing} with failing checks`">
      <span class="inline-flex items-center gap-0.5 text-error">
        <UIcon name="i-lucide-circle-x" class="size-3" aria-hidden="true" />
        {{ signals.failing }}<span class="sr-only"> with failing checks</span>
      </span>
    </AppTooltip>
  </span>
</template>
