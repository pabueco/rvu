<script lang="ts">
import type { ShortcutId } from '~/shortcuts'

export interface TabOption<T extends string> {
  value: T
  label: string
  icon?: string
  /** Shown dimmed after the label. Zero and null show nothing. */
  count?: number | string | null
  disabled?: boolean
  /** Defaults to the shortcut's label. */
  tooltip?: string
  shortcut?: ShortcutId
}
</script>

<script setup lang="ts" generic="T extends string">
// One row of quiet buttons, the selected one tinted. Neutral, so blue keeps meaning
// that something needs the viewer.
defineProps<{
  modelValue: T
  options: TabOption<T>[]
  label: string
}>()
defineEmits<{ 'update:modelValue': [value: T] }>()
</script>

<template>
  <div class="flex items-center gap-0.5" role="tablist" :aria-label="label">
    <AppTooltip v-for="option in options" :key="option.value" :text="option.tooltip" :shortcut="option.shortcut">
      <UButton
        size="xs"
        role="tab"
        :icon="option.icon"
        :aria-selected="modelValue === option.value"
        :variant="modelValue === option.value ? 'soft' : 'ghost'"
        :disabled="option.disabled"
        color="neutral"
        @click="$emit('update:modelValue', option.value)"
      >
        {{ option.label }}
        <!-- Hidden in a narrow header, which is a container query on whoever holds this. -->
        <span v-if="option.count" class="text-dimmed tabular-nums @max-[300px]:hidden">{{ option.count }}</span>
      </UButton>
    </AppTooltip>
  </div>
</template>
