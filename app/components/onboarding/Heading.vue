<script setup lang="ts">
// The setup panels' top line: the rvu mark beside the step's title.
defineProps<{ title: string; description?: string }>()
</script>

<template>
  <div class="flex items-center gap-3">
    <span class="mark" aria-hidden="true">rv</span>
    <div class="min-w-0">
      <h2 class="font-semibold text-highlighted">{{ title }}</h2>
      <p v-if="description" class="truncate text-sm text-muted">{{ description }}</p>
    </div>
  </div>
</template>

<style scoped>
.mark {
  display: grid;
  flex: none;
  place-items: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 0.4375rem;
  background: linear-gradient(135deg, var(--ui-color-primary-500), var(--ui-color-primary-700));
  color: white;
  font-size: 0.8125rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}
</style>
