<script setup lang="ts">
import type { Rollup } from '@core/views/sidebar'

defineProps<{ label: string; count: number; collapsed: boolean; rollup?: Rollup }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <CollapseHeader :collapsed="collapsed" chevron-end quiet-chevron @toggle="$emit('toggle')">
    <span class="text-xs font-semibold uppercase tracking-wider text-muted">{{ label }}</span>
    <span class="text-xs text-muted tabular-nums">{{ count }}</span>
    <span class="flex-1" />
    <!-- Collapsed, it still says when something in it needs the viewer. -->
    <template v-if="collapsed && rollup">
      <PrGlyph v-if="rollup.yourMove" tone="action" title="Your move" />
      <CountBadge v-if="rollup.needsYou" :count="rollup.needsYou" />
    </template>
  </CollapseHeader>
</template>
