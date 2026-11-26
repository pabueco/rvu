<script setup lang="ts">
// A place to go in the sidebar, such as a smart folder or a repo's stacks. Counts and
// dots go in the slot, after the label.
defineProps<{
  icon: string
  label: string
  current: boolean
  /** A spinner says something is going on without a number to read. */
  busy?: boolean
  /** Opened less often, so it steps back without losing its label. */
  quiet?: boolean
}>()
defineEmits<{ select: [] }>()
</script>

<template>
  <button
    type="button"
    class="w-full flex items-center gap-2 rounded-md px-2"
    :class="[
      'py-1',
      { 'text-sm': quiet },
      current ? 'list-item-selected text-highlighted' : ['hover:bg-elevated/50', quiet ? 'text-toned' : 'text-default'],
    ]"
    :aria-current="current ? 'page' : undefined"
    @click="$emit('select')"
  >
    <UIcon
      :name="busy ? 'i-lucide-loader-circle' : icon"
      :class="[quiet ? 'size-3.5 text-dimmed' : 'size-4 text-muted', { 'animate-spin': busy }]"
    />
    <span class="flex-1 text-left">{{ label }}</span>
    <slot />
  </button>
</template>
