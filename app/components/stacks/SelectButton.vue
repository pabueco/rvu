<script setup lang="ts">
// Starts or ends picking PRs to change together, on the Stack tab and the Dashboard.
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
