<script setup lang="ts">
/** The × on the Search tab. It stops the press, so the tab isn't picked on the way to closing it. */
const { clear } = useSearch()
</script>

<template>
  <UButton
    icon="i-lucide-x"
    size="xs"
    variant="ghost"
    color="neutral"
    aria-label="Close the search"
    class="-me-1 p-0.5"
    @pointerdown.stop
    @mousedown.stop
    @click.stop="clear"
  />
</template>
