<script setup lang="ts">
import { trackLeft, type Step } from '@core/views/prSteps'
import { stepToneClass } from '~/lib/progressStyles'
import { STEP_BAR } from '~/lib/rowColumns'

// One status bar: its parts left to right, then what they leave of the track, each a
// little apart so neighbouring colours stay distinct. Only the bar's ends are round, so
// parts meet the gaps with a straight edge.
const props = defineProps<{ step: Step }>()

const rest = computed(() => {
  const left = trackLeft(props.step.parts)
  return left ? { flex: `${left} 1 0` } : null
})

const parts = computed(() => {
  const count = props.step.parts.length
  return props.step.parts.map((part, i) => {
    const isLast = i === count - 1 && !rest.value
    return {
      key: i,
      // A minimum width, so one running check among forty passed still shows, even in the round end.
      class: ['min-w-2', stepToneClass(part.tone), part.outlined ? outlineClass(i === 0, isLast) : 'bg-current'],
      style: { flex: `${part.share} 1 0` },
    }
  })
})

// An outline at an end of the bar rounds that side with it, so the bar's clip doesn't cut its ring.
function outlineClass(isFirst: boolean, isLast: boolean) {
  return ['ring-[1.5px] ring-current ring-inset', { 'rounded-l-full': isFirst, 'rounded-r-full': isLast }]
}
</script>

<template>
  <span :class="STEP_BAR" class="flex h-[7px] gap-[1.5px] overflow-hidden rounded-full">
    <span v-for="part in parts" :key="part.key" :class="part.class" :style="part.style" />
    <span v-if="rest" class="bg-accented" :style="rest" />
    <span class="sr-only">{{ step.tooltip }}</span>
  </span>
</template>
