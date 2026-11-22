<script setup lang="ts">
// Starts or ends picking PRs to change together, on the Stack tab and the Dashboard.
const { selecting, setSelecting } = usePrSelection()
</script>

<template>
  <AppTooltip shortcut="toggleSelecting">
    <UButton
      size="xs"
      variant="outline"
      color="neutral"
      active-variant="soft"
      :active="selecting"
      icon="i-lucide-square-check"
      label="Select"
      class="shrink-0"
      @click="setSelecting(!selecting)"
    />
  </AppTooltip>
</template>
