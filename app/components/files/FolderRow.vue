<script setup lang="ts">
defineProps<{
  /** Can be several folders, `a/b/c`, when they hold nothing else. */
  name: string
  count: number
  collapsed: boolean
  /** How far in it starts, in pixels. */
  indent: number
}>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    type="button"
    class="w-full flex items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-sm text-muted transition-colors hover:bg-elevated/50"
    :style="{ paddingInlineStart: `${indent}px` }"
    :aria-expanded="!collapsed"
    :title="name"
    @click="$emit('toggle')"
  >
    <UIcon
      name="i-lucide-chevron-right"
      class="size-4 shrink-0 text-dimmed transition-transform"
      :class="{ 'rotate-90': !collapsed }"
    />
    <UIcon :name="collapsed ? 'i-lucide-folder' : 'i-lucide-folder-open'" class="size-4 shrink-0" />
    <span class="flex-1 truncate font-mono">{{ name }}</span>
    <span class="shrink-0 tabular-nums text-dimmed">{{ count }}</span>
  </button>
</template>
