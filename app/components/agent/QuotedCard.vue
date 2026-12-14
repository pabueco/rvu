<template>
  <blockquote class="quoted-card">
    <slot />
  </blockquote>
</template>

<style scoped>
/* Set apart from the messages below it, as a quote is: what a question is about, or what a review said. */
.quoted-card {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 0.75rem 0.875rem;
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
}
</style>
