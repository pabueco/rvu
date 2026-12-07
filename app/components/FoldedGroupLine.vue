<script setup lang="ts">
// The dim line under a list that folds a group of rows away, or, `inert`, only says something about
// the group: that it's still being worked out, or why there's none.
const props = defineProps<{ label: string; folded: boolean; inert?: boolean; indent?: number }>()
defineEmits<{ toggle: [] }>()

const icon = computed(() => {
  if (props.inert) return undefined
  return props.folded ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'
})

/** Inert, it opens nothing, so it isn't expandable. */
const expanded = computed(() => (props.inert ? undefined : !props.folded))

const style = computed(() => (props.indent === undefined ? undefined : { paddingInlineStart: `${props.indent}px` }))
</script>

<template>
  <!--
    Inert, there's nothing to open, but it shouldn't look faded. A long line wraps rather than
    cutting off its last words, with the chevron by its first line.
  -->
  <UButton
    :icon="icon"
    color="neutral"
    variant="ghost"
    class="w-full items-start justify-start text-sm text-dimmed disabled:cursor-default disabled:opacity-100"
    :style="style"
    :disabled="inert"
    :aria-expanded="expanded"
    @click="$emit('toggle')"
  >
    <span class="text-start">{{ label }}</span>
  </UButton>
</template>
