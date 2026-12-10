<script setup lang="ts">
import type { CheckLine } from '@core/views/prSteps'
import { CHECK_BADGES } from '~/lib/badges'
import { stepToneClass } from '~/lib/progressStyles'

// A checks bar's counts, one per line, each icon in the colour of its part of the bar,
// so the tooltip reads as the bar's legend. What the bar leaves out is dimmed.
const props = defineProps<{ lines: CheckLine[] }>()

const rows = computed(() =>
  props.lines.map(line => ({
    text: line.text,
    icon: line.kind ? CHECK_BADGES[line.kind].icon : null,
    iconClass: line.tone ? stepToneClass(line.tone) : 'text-dimmed',
  })),
)
</script>

<template>
  <ul class="space-y-1 py-1">
    <li v-for="row in rows" :key="row.text" class="flex items-center gap-1.5">
      <UIcon v-if="row.icon" :name="row.icon" class="size-4 shrink-0" :class="row.iconClass" />
      <span v-else class="size-4 shrink-0" aria-hidden="true" />
      {{ row.text }}
    </li>
  </ul>
</template>
