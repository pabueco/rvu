<script setup lang="ts">
defineProps<{ collapsed: boolean, chevronEnd?: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    type="button"
    class="w-full flex items-center gap-1 rounded px-1 py-1 text-left hover:bg-elevated"
    :class="{ 'pl-1.5 gap-1.5': chevronEnd }"
    :aria-expanded="!collapsed"
    @click="$emit('toggle')"
  >
    <UIcon
      name="i-lucide-chevron-right"
      class="size-3 shrink-0 text-dimmed transition-transform"
      :class="[{ 'rotate-90': !collapsed }, chevronEnd ? 'order-last' : '']"
    />
    <slot />
  </button>
</template>
