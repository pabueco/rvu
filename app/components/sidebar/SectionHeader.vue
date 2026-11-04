<script setup lang="ts">
defineProps<{ label: string, count: number, collapsed: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <SidebarCollapseHeader :collapsed="collapsed" chevron-end @toggle="$emit('toggle')">
    <span class="text-[13px] font-semibold text-toned">{{ label }}</span>
    <span class="text-xs text-muted tabular-nums">{{ count }}</span>
    <span class="flex-1" />
  </SidebarCollapseHeader>
</template>
