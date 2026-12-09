<script setup lang="ts">
import { trackLeft, type Step } from '@core/views/prSteps'
import { stepToneClass } from '~/lib/progressStyles'
import { STEP_BAR } from '~/lib/rowColumns'

// One status bar: its parts left to right, then what they leave of the track, each a
// little apart so neighbouring colours stay distinct. Only the bar's ends are round, so
// parts meet the gaps with a straight edge.
const props = defineProps<{ step: Step }>()

const parts = computed(() => {
  // An outline fills the whole bar, and rounds with it so its corners aren't clipped.
  const fill = props.step.outlined ? 'rounded-full ring-[1.5px] ring-current ring-inset' : 'bg-current'
  return props.step.parts.map((part, i) => ({
    key: i,
    class: [stepToneClass(part.tone), fill],
    style: { flex: `${part.share} 1 0` },
  }))
})

const rest = computed(() => {
  const left = trackLeft(props.step.parts)
  return left ? { flex: `${left} 1 0` } : null
})
</script>

<template>
  <span :class="STEP_BAR" class="flex h-1.5 gap-[1.5px] overflow-hidden rounded-full">
    <span v-for="part in parts" :key="part.key" :class="part.class" :style="part.style" />
    <span v-if="rest" class="bg-accented" :style="rest" />
    <span class="sr-only">{{ step.tooltip }}</span>
  </span>
</template>
