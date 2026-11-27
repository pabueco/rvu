<script setup lang="ts">
// A label's GitHub colour, the only place label colours show. The ring keeps a white or
// pale label visible on the light theme, and a dark one on the dark theme.
const props = defineProps<{
  /** Six hex digits, without `#`. */
  color: string
}>()

const style = computed(() => ({ backgroundColor: `#${props.color}` }))
</script>

<template>
  <span class="label-dot inline-block size-2 shrink-0 rounded-full" :style="style" aria-hidden="true" />
</template>

<style scoped>
.label-dot {
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ui-text) 20%, transparent);
}
</style>
