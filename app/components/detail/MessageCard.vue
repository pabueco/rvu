<script setup lang="ts">
/**
 * The card a message sits in: a header row, then the body. A pending message, the viewer's own words
 * not yet sent, has a dashed border.
 */
defineProps<{ pending?: boolean }>()
</script>

<template>
  <article class="message-card" :data-pending="pending ? '' : undefined">
    <slot name="header" />
    <slot />
  </article>
</template>

<style scoped>
/* Opaque, so the line stops at the card instead of showing through it. */
.message-card {
  position: relative;
  padding: 0.625rem 0.875rem 0.875rem;
  border: 1px solid color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
}
.message-card[data-pending] {
  border-style: dashed;
  border-color: color-mix(in oklab, var(--ui-draft) 50%, transparent);
}
</style>
