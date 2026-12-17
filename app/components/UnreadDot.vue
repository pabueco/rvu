<script setup lang="ts">
/** A blue dot: something new, or with a label of its own, something else that needs the user. */
withDefaults(defineProps<{ label?: string }>(), { label: 'Unread' })
</script>

<template>
  <span class="size-1.5 shrink-0 rounded-full bg-primary" :aria-label="label" role="img" />
</template>
