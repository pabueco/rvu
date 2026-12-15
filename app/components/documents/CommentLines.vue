<script setup lang="ts">
/** The lines from a comment's words to its card, drawn from the comment column's top left. */
const props = defineProps<{ lines: { id: string; path: string; selected: boolean }[] }>()

// The selected one last, over the others.
const ordered = computed(() => props.lines.toSorted((a, b) => Number(a.selected) - Number(b.selected)))
</script>

<template>
  <svg class="pointer-events-none absolute top-0 left-0 size-px overflow-visible" fill="none" aria-hidden="true">
    <path
      v-for="line in ordered"
      :key="line.id"
      :d="line.path"
      :class="line.selected ? 'stroke-primary' : 'stroke-(--ui-border)'"
      shape-rendering="crispEdges"
    />
  </svg>
</template>
