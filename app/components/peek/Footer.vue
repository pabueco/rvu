<script setup lang="ts">
/** The bottom of a card: what stands at its left, and the one link that opens the target, if it can be opened. */
defineProps<{ openLabel: string | null }>()
defineEmits<{ open: [] }>()
</script>

<template>
  <footer class="flex min-h-10 items-center gap-3 border-t border-default px-4 py-1.5">
    <div class="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted"><slot /></div>
    <UButton
      v-if="openLabel"
      :label="openLabel"
      color="neutral"
      variant="ghost"
      size="sm"
      class="-me-2 shrink-0"
      @click="$emit('open')"
    />
  </footer>
</template>
