<script setup lang="ts">
defineProps<{
  collapsed: boolean
  chevronEnd?: boolean
  /** Only on hover while open, for sections that are opened once and left that way. */
  quietChevron?: boolean
}>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    type="button"
    class="group/collapse w-full flex items-center gap-1 rounded-md px-1 py-1 text-left hover:bg-elevated/50"
    :class="{ 'px-2 gap-1.5': chevronEnd }"
    :aria-expanded="!collapsed"
    @click="$emit('toggle')"
  >
    <UIcon
      name="i-lucide-chevron-right"
      class="size-3 shrink-0 text-dimmed transition-transform"
      :class="[
        { 'rotate-90': !collapsed },
        {
          'opacity-0 group-hover/collapse:opacity-100 group-focus-visible/collapse:opacity-100':
            quietChevron && !collapsed,
        },
        chevronEnd ? 'order-last' : '',
      ]"
    />
    <slot />
  </button>
</template>
