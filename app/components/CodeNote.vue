<script setup lang="ts">
defineProps<{
  icon?: string
  tone?: 'warning' | 'muted'
}>()
</script>

<template>
  <p class="flex items-center gap-1 text-xs" :class="tone === 'warning' ? 'text-warning' : 'text-muted'">
    <UIcon v-if="icon" :name="icon" class="size-3.5 shrink-0" />
    <span><slot /></span>
  </p>
</template>
