<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'

const props = defineProps<{ grouped: boolean; size?: ButtonProps['size'] }>()
defineEmits<{ toggle: [] }>()

const label = computed(() => (props.grouped ? 'Show as a flat list' : 'Group by stack and PR'))
</script>

<template>
  <AppTooltip :text="label">
    <UButton
      :icon="grouped ? 'i-lucide-list' : 'i-lucide-list-tree'"
      :size="size"
      variant="ghost"
      color="neutral"
      :aria-label="label"
      @click="$emit('toggle')"
    />
  </AppTooltip>
</template>
