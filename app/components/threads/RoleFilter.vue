<script setup lang="ts">
import { ROLE_FILTERS, type RoleCounts, type RoleFilter } from '@core/views/roleFilter'
import type { ShortcutId } from '~/shortcuts'

const props = defineProps<{
  modelValue: RoleFilter
  counts: RoleCounts
  /** Shows the keys in tooltips, where the shortcuts work. The menu bar's panel has none. */
  keyed?: boolean
}>()
defineEmits<{ 'update:modelValue': [filter: RoleFilter] }>()

const SHORTCUTS: Record<RoleFilter, ShortcutId> = { all: 'filterAll', mine: 'filterMine', reviewing: 'filterReviewing' }

const options = computed(() => ROLE_FILTERS.map(option => ({
  ...option,
  count: props.counts[option.value],
  shortcut: props.keyed ? SHORTCUTS[option.value] : undefined,
})))
</script>

<template>
  <TabButtons
    :model-value="modelValue"
    :options="options"
    label="Filter by your role on the PR"
    @update:model-value="$emit('update:modelValue', $event)"
  />
</template>
