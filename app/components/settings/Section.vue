<script setup lang="ts">
// Settings that belong together, in one bordered card.
defineProps<{ label?: string }>()
</script>

<template>
  <section class="space-y-1.5">
    <h3 v-if="label" class="px-0.5 text-xs font-medium text-muted">
      {{ label }}
    </h3>
    <div class="divide-y divide-default rounded-md border border-default">
      <slot />
    </div>
  </section>
</template>
