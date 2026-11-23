<script setup lang="ts">
defineProps<{ count: number }>()
</script>

<template>
  <span
    class="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1.5 text-xs leading-none font-semibold text-primary tabular-nums"
  >
    {{ count }}
  </span>
</template>
