<script setup lang="ts">
defineProps<{ title: string; capitalize: boolean; unread?: boolean }>()
</script>

<template>
  <span class="flex items-center gap-1.5 leading-tight">
    <slot name="icon" />
    <UnreadDot v-if="unread" />
    <span
      class="truncate"
      :class="[unread ? 'font-semibold text-highlighted' : 'text-default', { 'first-letter:uppercase': capitalize }]"
      >{{ title }}</span
    >
    <slot />
  </span>
</template>
