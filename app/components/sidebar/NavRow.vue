<script setup lang="ts">
// A place to go in the sidebar, such as a smart folder or a repo's stacks. Counts and
// dots go in the slot, after the label.
defineProps<{ icon: string; label: string; current: boolean }>();
defineEmits<{ select: [] }>();
</script>

<template>
  <button
    type="button"
    class="w-full flex items-center gap-2 rounded-md px-2 py-1"
    :class="
      current
        ? 'list-item-selected text-highlighted'
        : 'text-default hover:bg-elevated/50'
    "
    :aria-current="current ? 'page' : undefined"
    @click="$emit('select')"
  >
    <UIcon :name="icon" class="size-4 text-muted" />
    <span class="flex-1 text-left">{{ label }}</span>
    <slot />
  </button>
</template>
