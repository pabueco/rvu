<script setup lang="ts">
// A place to go in the sidebar, such as a smart folder or a repo's stacks. Counts and
// dots go in the slot, after the label.
defineProps<{
  icon: string
  label: string
  current: boolean
  /** A spinner says something is going on without a number to read. */
  busy?: boolean
}>()
defineEmits<{ select: [] }>()
</script>

<template>
  <button
    type="button"
    class="w-full flex items-center gap-2 rounded-md px-2 py-1"
    :class="current ? 'list-item-selected text-highlighted' : 'text-default hover:bg-elevated/50'"
    :aria-current="current ? 'page' : undefined"
    @click="$emit('select')"
  >
    <UIcon :name="busy ? 'i-lucide-loader-circle' : icon" class="size-4 text-muted" :class="{ 'animate-spin': busy }" />
    <span class="flex-1 text-left">{{ label }}</span>
    <slot />
  </button>
</template>
