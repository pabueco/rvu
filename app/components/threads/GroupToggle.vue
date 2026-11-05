<script setup lang="ts">
const props = defineProps<{ grouped: boolean }>()
defineEmits<{ toggle: [] }>()

const label = computed(() => props.grouped ? 'Show as a flat list' : 'Group by stack and PR')
</script>

<template>
  <AppTooltip :text="label">
    <UButton
      :icon="grouped ? 'i-lucide-list' : 'i-lucide-list-tree'"
      size="xs"
      variant="ghost"
      color="neutral"
      :aria-label="label"
      @click="$emit('toggle')"
    />
  </AppTooltip>
</template>
