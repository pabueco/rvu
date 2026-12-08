<script setup lang="ts">
import type { Step } from '@core/views/prSteps'
import { stepToneClass } from '~/lib/progressStyles'
import { STEP_BAR } from '~/lib/rowColumns'

// One status bar: its parts left to right, then what they leave of the track, each a
// little apart so neighbouring colours stay distinct.
const props = defineProps<{ step: Step }>()

const parts = computed(() => {
  const fill = props.step.outlined ? 'ring-[1.5px] ring-current ring-inset' : 'bg-current'
  return props.step.parts.map((part, i) => ({
    key: i,
    class: [stepToneClass(part.tone), fill],
    style: { flex: `${part.share} 1 0` },
  }))
})

const rest = computed(() => {
  const filled = props.step.parts.reduce((sum, part) => sum + part.share, 0)
  return filled < 1 ? { flex: `${1 - filled} 1 0` } : null
})
</script>

<template>
  <span :class="STEP_BAR" class="flex h-1.5 gap-[1.5px] overflow-hidden rounded-full">
    <span v-for="part in parts" :key="part.key" class="rounded-full" :class="part.class" :style="part.style" />
    <span v-if="rest" class="rounded-full bg-accented" :style="rest" />
    <span class="sr-only">{{ step.tooltip }}</span>
  </span>
</template>
