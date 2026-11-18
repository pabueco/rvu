<script setup lang="ts">
import { ROLE_FILTERS, type RoleCounts, type RoleFilter } from '@core/views/roleFilter'
import type { ShortcutId } from '~/shortcuts'

defineProps<{
  modelValue: RoleFilter
  counts: RoleCounts
  /** Shows the keys in tooltips, where the shortcuts work. The menu bar's panel has none. */
  keyed?: boolean
}>()
defineEmits<{ 'update:modelValue': [filter: RoleFilter] }>()

const SHORTCUTS: Record<RoleFilter, ShortcutId> = { all: 'filterAll', mine: 'filterMine', reviewing: 'filterReviewing' }
</script>

<template>
  <div class="flex items-center gap-0.5" role="tablist" aria-label="Filter by your role on the PR">
    <AppTooltip v-for="option in ROLE_FILTERS" :key="option.value" :shortcut="keyed ? SHORTCUTS[option.value] : undefined">
      <UButton
        size="xs"
        role="tab"
        :aria-selected="modelValue === option.value"
        :variant="modelValue === option.value ? 'soft' : 'ghost'"
        color="neutral"
        @click="$emit('update:modelValue', option.value)"
      >
        {{ option.label }}
        <!-- Hidden in a narrow header, which is a container query on whoever holds this. -->
        <span v-if="counts[option.value]" class="text-dimmed tabular-nums @max-[300px]:hidden">{{ counts[option.value] }}</span>
      </UButton>
    </AppTooltip>
  </div>
</template>
