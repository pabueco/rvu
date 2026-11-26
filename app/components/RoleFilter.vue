<script setup lang="ts">
import type { TabsProps } from '@nuxt/ui'
import { ROLE_FILTERS, type RoleCounts, type RoleFilter } from '@core/views/roleFilter'
import type { ShortcutId } from '~/lib/shortcuts'
import type { Segment } from './SegmentedControl.vue'

// All, Mine or Reviewing, as the app's segmented control, wherever a list can be narrowed
// by the viewer's role: the Overview, the filterable folders and the menu bar's panel.
const props = defineProps<{
  modelValue: RoleFilter
  counts: RoleCounts
  /** Shows the keys in tooltips, where the shortcuts work. The menu bar's panel has none. */
  keyed?: boolean
  size?: TabsProps['size']
}>()
defineEmits<{ 'update:modelValue': [filter: RoleFilter] }>()

const SHORTCUTS: Record<RoleFilter, ShortcutId> = {
  all: 'filterAll',
  mine: 'filterMine',
  reviewing: 'filterReviewing',
}

const items = computed<Segment<RoleFilter>[]>(() =>
  ROLE_FILTERS.map(filter => ({ ...filter, shortcut: props.keyed ? SHORTCUTS[filter.value] : undefined })),
)
</script>

<template>
  <SegmentedControl
    :model-value="modelValue"
    :items="items"
    :size="size"
    aria-label="Filter by your role on the PR"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <!-- Hidden in a narrow header, which is a container query on whoever holds this. -->
    <template #trailing="{ item }">
      <span v-if="counts[item.value]" class="font-normal text-dimmed @max-[300px]:hidden ml-0.5">
        {{ counts[item.value] }}
      </span>
    </template>
  </SegmentedControl>
</template>
