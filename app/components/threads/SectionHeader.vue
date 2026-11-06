<script setup lang="ts">
// One header for every section of a PR's list. The label starts where the rows' icons
// do, and a chevron at the end leaves that edge alone, so the sections line up.
defineProps<{
  label: string
  count?: number
  /** Leave out for a header that can't be collapsed. */
  collapsed?: boolean
}>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <component
    :is="collapsed === undefined ? 'div' : 'button'"
    :type="collapsed === undefined ? undefined : 'button'"
    class="w-full flex items-center gap-1.5 rounded-md border border-transparent px-2.5 py-1 text-left text-xs"
    :class="{ 'hover:bg-elevated': collapsed !== undefined }"
    :aria-expanded="collapsed === undefined ? undefined : !collapsed"
    @click="collapsed !== undefined && $emit('toggle')"
  >
    <span class="font-medium text-muted">{{ label }}</span>
    <span v-if="count !== undefined" class="text-dimmed tabular-nums">{{ count }}</span>
    <span class="flex-1" />
    <UIcon
      v-if="collapsed !== undefined"
      name="i-lucide-chevron-right"
      class="size-3 shrink-0 text-dimmed transition-transform"
      :class="{ 'rotate-90': !collapsed }"
    />
  </component>
</template>
