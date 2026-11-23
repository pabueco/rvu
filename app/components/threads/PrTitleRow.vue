<script setup lang="ts">
defineProps<{ title: string; capitalize: boolean; number: number; unread?: boolean }>()
</script>

<template>
  <span class="flex items-center gap-1.5 text-sm leading-tight">
    <slot name="icon" />
    <UnreadDot v-if="unread" />
    <span
      class="truncate"
      :class="[unread ? 'font-semibold text-highlighted' : 'text-default', { 'first-letter:uppercase': capitalize }]"
      >{{ title }}</span
    >
    <span class="shrink-0 text-xs text-muted tabular-nums">#{{ number }}</span>
    <slot />
  </span>
</template>
