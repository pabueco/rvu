<script setup lang="ts">
// One line of facts with dots between them. What doesn't fit wraps out of sight, last items first.
// The dots are variants rather than scoped styles, which don't reach what's in the slot.
</script>

<template>
  <p
    class="flex h-4 min-w-0 flex-wrap overflow-hidden text-xs leading-4 whitespace-nowrap text-muted *:min-w-0 *:truncate *:not-first:before:mx-1.5 *:not-first:before:text-dimmed *:not-first:before:content-['·']"
  >
    <slot />
  </p>
</template>
