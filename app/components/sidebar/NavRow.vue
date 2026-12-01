<script setup lang="ts">
// A place to go in the sidebar, such as a smart folder or a repo's stacks. Counts and
// dots go in the slot, after the label.
const props = defineProps<{
  icon: string
  label: string
  current: boolean
  /** A spinner says something is going on without a number to read. */
  busy?: boolean
  /** Opened less often, so it steps back in colour, at the same size and weight so the labels line up. */
  quiet?: boolean
}>()
defineEmits<{ select: [] }>()

const rowClass = computed(() => {
  if (props.current) return 'list-item-selected text-highlighted'
  return ['hover:bg-elevated/50', props.quiet ? 'text-toned' : 'text-default']
})
const iconClass = computed(() => [props.quiet ? 'text-dimmed' : 'text-muted', { 'animate-spin': props.busy }])
</script>

<template>
  <button
    type="button"
    class="w-full flex items-center gap-2 rounded-md px-2 py-1 text-sm font-medium"
    :class="rowClass"
    :aria-current="current ? 'page' : undefined"
    @click="$emit('select')"
  >
    <UIcon :name="busy ? 'i-lucide-loader-circle' : icon" class="size-3.5 shrink-0" :class="iconClass" />
    <span class="flex-1 text-left">{{ label }}</span>
    <slot />
  </button>
</template>
