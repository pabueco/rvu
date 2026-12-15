<script setup lang="ts">
import type { SizeRange } from '~/lib/displaySize'

// A size within its range, with a Reset that only shows once it's changed.
defineProps<{
  range: SizeRange
  unit: string
  id?: string
  /** For a size whose row offers its own way back, such as following the threads' size. */
  noReset?: boolean
}>()
const value = defineModel<number>({ required: true })
</script>

<template>
  <div class="flex shrink-0 items-center gap-2">
    <UButton
      v-if="!noReset && value !== range.default"
      label="Reset"
      variant="ghost"
      color="neutral"
      @click="value = range.default"
    />
    <UInputNumber
      :id="id"
      :model-value="value"
      :min="range.min"
      :max="range.max"
      :step="range.step"
      class="w-28"
      @update:model-value="value = $event ?? range.default"
    />
    <span class="w-4 text-sm text-muted">{{ unit }}</span>
  </div>
</template>
