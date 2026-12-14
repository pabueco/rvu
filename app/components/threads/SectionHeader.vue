<script setup lang="ts">
// One header for every section of a PR's list. The label starts where the rows' icons
// do, and a chevron at the end leaves that edge alone, so the sections line up.
// Vue reads a boolean left out as false, so `collapsed` defaults to undefined explicitly.
withDefaults(
  defineProps<{
    label: string
    count?: number | string
    /** Leave out for a header that can't be collapsed. */
    collapsed?: boolean
    /** In the primary color, for the section that's the viewer's turn. */
    highlight?: boolean
  }>(),
  { count: undefined, collapsed: undefined },
)
defineEmits<{ toggle: [] }>()
</script>

<template>
  <!-- Actions float over the row, left of the chevron, since a button can't hold another. -->
  <div class="relative">
    <component
      :is="collapsed === undefined ? 'div' : 'button'"
      :type="collapsed === undefined ? undefined : 'button'"
      class="w-full flex items-center gap-1.5 rounded-md border border-transparent px-2.5 py-1 text-left text-xs"
      :class="{ 'hover:bg-elevated/50': collapsed !== undefined }"
      :aria-expanded="collapsed === undefined ? undefined : !collapsed"
      @click="collapsed !== undefined && $emit('toggle')"
    >
      <span class="font-medium" :class="highlight ? 'text-primary' : 'text-muted'">{{ label }}</span>
      <span v-if="count !== undefined" class="tabular-nums" :class="highlight ? 'text-primary' : 'text-muted'">{{
        count
      }}</span>
      <span class="flex-1" />
      <UIcon
        v-if="collapsed !== undefined"
        name="i-lucide-chevron-right"
        class="size-3 shrink-0 text-dimmed transition-transform"
        :class="{ 'rotate-90': !collapsed }"
      />
    </component>
    <div v-if="$slots.actions" class="absolute inset-y-0 right-6 flex items-center gap-1">
      <slot name="actions" />
    </div>
  </div>
</template>
