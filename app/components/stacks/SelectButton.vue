<script setup lang="ts">
const { selecting, setSelecting } = usePrSelection()
</script>

<template>
  <AppTooltip shortcut="toggleSelecting">
    <UButton
      size="md"
      variant="ghost"
      color="neutral"
      active-variant="soft"
      :active="selecting"
      icon="i-lucide-square-check"
      aria-label="Select PRs"
      :aria-pressed="selecting"
      class="shrink-0"
      @click="setSelecting(!selecting)"
    />
  </AppTooltip>
</template>
