<script setup lang="ts">
import type { Part } from '@core/agents/parts'
import { FIT_BADGES, PART_ICONS } from '~/lib/badges'

/** One part in Agent › Breakdown: a claim's number or the part's icon, its title, and the line under it. */
const props = defineProps<{ part: Part; detail: string; selected: boolean }>()

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)

/** A claim leads with where the description makes it, so the rows read in the description's order. */
const order = computed(() => (props.part.kind === 'claim' ? String(props.part.order) : null))
const fit = computed(() => (props.part.kind === 'claim' ? FIT_BADGES[props.part.fit.kind] : null))
</script>

<template>
  <button
    ref="root"
    type="button"
    class="flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    :aria-current="selected ? 'true' : undefined"
  >
    <!-- As tall as the title's first line, so the number or icon sits beside it. -->
    <span class="flex h-5 min-w-5 shrink-0 items-center justify-center">
      <UBadge v-if="order" :label="order" size="sm" variant="soft" color="neutral" class="tabular-nums" />
      <UIcon v-else :name="PART_ICONS[part.kind]" class="size-4 text-muted" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="line-clamp-2 text-highlighted">{{ part.title }}</span>
      <span class="mt-0.5 flex items-center gap-1.5 text-muted">
        <UIcon v-if="fit" :name="fit.icon" class="size-3.5 shrink-0" :class="fit.text" />
        <span class="truncate">{{ detail }}</span>
      </span>
    </span>
  </button>
</template>

