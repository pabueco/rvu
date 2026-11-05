<script setup lang="ts">
defineProps<{ title: string, capitalize: boolean, number: number, unread?: boolean }>()
</script>

<template>
  <span class="flex items-center gap-1.5 text-[13px] leading-tight">
    <slot name="icon" />
    <span v-if="unread" class="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Unread" role="img" />
    <span
      class="truncate"
      :class="[unread ? 'font-semibold text-highlighted' : 'text-default', { 'first-letter:uppercase': capitalize }]"
    >{{ title }}</span>
    <span class="shrink-0 text-xs text-dimmed tabular-nums">#{{ number }}</span>
    <slot />
  </span>
</template>
