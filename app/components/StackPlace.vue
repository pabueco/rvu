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
const openLabel = computed(() => `Open #${props.place} in its PR: ${tooltip.value}`)
</script>

<template>
  <AppTooltip :text="tooltip">
    <button
      v-if="openable"
      type="button"
      class="shrink-0 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-primary/50"
      :aria-label="openLabel"
      @click="$emit('open')"
    >
      <UBadge variant="outline" color="neutral" size="sm" class="font-mono">
        <span><span class="text-dimmed">#</span>{{ place }}</span>
      </UBadge>
    </button>
    <UBadge v-else variant="outline" color="neutral" size="sm" class="shrink-0 font-mono">
      <span><span class="text-dimmed">#</span>{{ place }}</span>
    </UBadge>
  </AppTooltip>
</template>
