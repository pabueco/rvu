<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'

/** A PR's place in its stack, counted from the bottom: "#2". */
const props = defineProps<{
  place: number
  pr: Pick<PullRequest, 'number' | 'title'>
  /** Makes it a button, for the thread header, where it leads to the PR's own page. */
  openable?: boolean
}>()

defineEmits<{ open: [] }>()

const tooltip = computed(() => `#${props.pr.number} ${props.pr.title}`)
</script>

<template>
  <AppTooltip :text="tooltip">
    <button v-if="openable" type="button" class="shrink-0 rounded-sm" :aria-label="tooltip" @click="$emit('open')">
      <UBadge variant="outline" color="neutral" size="sm" class="font-mono">
        <span><span class="text-dimmed">#</span>{{ place }}</span>
      </UBadge>
    </button>
    <UBadge v-else variant="outline" color="neutral" size="sm" class="shrink-0 font-mono">
      <span><span class="text-dimmed">#</span>{{ place }}</span>
    </UBadge>
  </AppTooltip>
</template>
