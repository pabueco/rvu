<script setup lang="ts">
import { STEP_BADGES } from '~/lib/badges'

type Step = 'github' | 'repos' | 'sync'

const STEPS: { id: Step; label: string }[] = [
  { id: 'github', label: 'GitHub' },
  { id: 'repos', label: 'Repos' },
  { id: 'sync', label: 'First sync' },
]

const props = defineProps<{ current: Step }>()

const steps = computed(() => {
  const currentIndex = STEPS.findIndex(step => step.id === props.current)
  return STEPS.map((step, index) => ({
    ...step,
    number: index + 1,
    done: index < currentIndex,
    labelClass: index === currentIndex ? 'text-highlighted' : 'text-dimmed',
    numberClass: index === currentIndex ? 'border-primary text-primary' : 'border-accented',
  }))
})
</script>

<template>
  <ol class="flex items-center gap-2 text-sm" aria-label="Setup steps">
    <template v-for="(step, index) in steps" :key="step.id">
      <li v-if="index" class="separator" aria-hidden="true" />
      <li class="flex items-center gap-1.5" :class="step.labelClass">
        <UIcon v-if="step.done" :name="STEP_BADGES.done.icon" class="size-4.5" :class="STEP_BADGES.done.text" />
        <span v-else class="number" :class="step.numberClass">{{ step.number }}</span>
        {{ step.label }}
      </li>
    </template>
  </ol>
</template>

<style scoped>
.number {
  display: grid;
  place-items: center;
  width: 1.125rem;
  height: 1.125rem;
  border-width: 1.5px;
  border-radius: 9999px;
  font-size: 0.65rem;
  font-weight: 600;
}

.separator {
  width: 1.125rem;
  height: 1px;
  background: var(--ui-border-accented);
}
</style>
