<script setup lang="ts">
// A setup panel's bottom bar: a hint on the left, the step's actions on the right.
defineProps<{ hint?: string }>()
</script>

<template>
  <footer class="flex items-center justify-between gap-3 border-t border-default bg-elevated/50 px-6 py-3">
    <span class="text-sm text-dimmed">{{ hint }}</span>
    <div class="flex items-center gap-2">
      <slot />
    </div>
  </footer>
</template>
