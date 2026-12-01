<script setup lang="ts">
// A header and, while open, the rows it holds, behind a line that says where the group
// ends. The line drops from the middle of the header's icon and starts just below it.
// Rows keep a little apart from the line, so a selected row's tint doesn't touch it.
const props = withDefaults(
  defineProps<{
    open: boolean
    /** Where the line runs, from the group's start. The default is the middle of a 14px icon after px-2. */
    lineX?: number
  }>(),
  { lineX: 15 },
)
defineSlots<{ header(): unknown; default(): unknown }>()

const lineStyle = computed(() => ({ '--line-x': `${props.lineX}px` }))
</script>

<template>
  <div class="nested-group" :style="lineStyle">
    <slot name="header" />
    <div v-if="open" class="nested-group-rows">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.nested-group {
  position: relative;
}
/* 4px clear of the line. */
.nested-group-rows {
  padding-inline-start: calc(var(--line-x) + 5px);
}
/*
 * Measured from the group's top rather than the rows', so it starts under the icon however
 * tall the header is. Headers' icons end 21 or 22px down.
 */
.nested-group-rows::before {
  content: '';
  position: absolute;
  top: 28px;
  bottom: 0;
  inset-inline-start: var(--line-x);
  width: 1px;
  background-color: var(--ui-border-accented);
}
</style>
