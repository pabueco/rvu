<script setup lang="ts">
// The dim line under a list that folds a group of rows away, or says the group is still being worked out.
const props = defineProps<{ label: string; folded: boolean; loading?: boolean; indent?: number }>()
defineEmits<{ toggle: [] }>()

const icon = computed(() => {
  if (props.loading) return undefined
  return props.folded ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'
})

/** Loading, it opens nothing, so it isn't expandable. */
const expanded = computed(() => (props.loading ? undefined : !props.folded))

const style = computed(() => (props.indent === undefined ? undefined : { paddingInlineStart: `${props.indent}px` }))
</script>

<template>
  <!--
    Loading, there's nothing to open yet, but it shouldn't look faded. A long line wraps rather than
    cutting off its last words, with the chevron by its first line.
  -->
  <UButton
    :icon="icon"
    color="neutral"
    variant="ghost"
    class="w-full items-start justify-start text-sm text-dimmed disabled:cursor-default disabled:opacity-100"
    :style="style"
    :disabled="loading"
    :aria-expanded="expanded"
    @click="$emit('toggle')"
  >
    <span class="text-start">{{ label }}</span>
  </UButton>
</template>
