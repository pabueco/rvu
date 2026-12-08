<script setup lang="ts">
import { threadsLabel } from '@core/views/prSteps'

// A row's threads as two counts that stay apart, as they count different things: threads
// of any kind waiting on the viewer's reply, then the unresolved code threads.
const props = defineProps<{ needsYou: number; unresolved: number }>()

const label = computed(() => threadsLabel(props.needsYou, props.unresolved))
</script>

<template>
  <AppTooltip v-if="needsYou || unresolved" :text="label">
    <span class="flex items-center gap-2 tabular-nums">
      <CountBadge v-if="needsYou" :count="needsYou" />
      <span v-if="unresolved" class="inline-flex items-center gap-0.5 text-muted">
        <UIcon name="i-lucide-message-square" class="size-3" aria-hidden="true" />
        {{ unresolved }}<span class="sr-only"> unresolved</span>
      </span>
    </span>
  </AppTooltip>
</template>
