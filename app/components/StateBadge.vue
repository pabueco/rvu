<script setup lang="ts">
import { STATE_LABELS, type ThreadState } from '@core/domain/threadState'

const props = defineProps<{ state: ThreadState }>()

const color = computed(() => {
  switch (props.state) {
    case 'needs_you':
      return 'primary' as const
    case 'addressed':
      return 'warning' as const
    case 'resolved':
      return 'success' as const
    default:
      return 'neutral' as const
  }
})
</script>

<template>
  <UBadge size="sm" variant="soft" :color="color" :label="STATE_LABELS[state]" />
</template>
