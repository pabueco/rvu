<script setup lang="ts">
import type { Rollup } from '@core/views/sidebar'

// A heading as large as the rows, so a section's start stands out from the rows' grey second
// lines. An open section's heading has a line after it, and stays at the top while its rows
// scroll under it, where the line moves beneath it.
const props = defineProps<{ label: string; count: number; collapsed: boolean; rollup?: Rollup }>()
defineEmits<{ toggle: [] }>()

const root = ref<HTMLElement | null>(null)
const pinned = usePinned(root)
// A collapsed section has no rows to stay above, so it scrolls away like a row.
const showsPinned = computed(() => pinned.value && !props.collapsed)

const rootClass = computed(() => [
  { 'sticky top-0 z-10': !props.collapsed },
  showsPinned.value ? 'border-default' : 'border-transparent',
])
const lineClass = computed(() => (props.collapsed || showsPinned.value ? 'border-transparent' : 'border-accented'))
</script>

<template>
  <!-- Out to the sidebar's edges, so the line under a pinned heading spans it. -->
  <div ref="root" class="-mx-2 border-b bg-default px-2" :class="rootClass">
    <CollapseHeader :collapsed="collapsed" chevron-end quiet-chevron @toggle="$emit('toggle')">
      <span class="flex shrink-0 items-baseline gap-1.5">
        <span class="text-sm font-semibold text-highlighted">{{ label }}</span>
        <span class="text-xs text-muted tabular-nums">{{ count }}</span>
      </span>
      <span class="ms-1 flex-1 border-t" :class="lineClass" />
      <!-- Collapsed, it still says when something in it needs the viewer. -->
      <template v-if="collapsed && rollup">
        <PrGlyph v-if="rollup.yourMove" tone="action" title="Your move" />
        <CountBadge v-if="rollup.needsYou" :count="rollup.needsYou" />
      </template>
    </CollapseHeader>
  </div>
</template>
