<script setup lang="ts">
import { STATE_LABELS, type ThreadState } from '@core/domain/threadState'
import { ADDRESSED_BADGE } from '~/lib/badges'

const props = defineProps<{ state: ThreadState }>()

const color = computed(() => {
  switch (props.state) {
    case 'needs_you':
      return 'primary' as const
    case 'pending':
      return 'draft' as const
    case 'addressed':
      return ADDRESSED_BADGE.color
    case 'resolved':
      return 'success' as const
    default:
      return 'neutral' as const
  }
})
</script>

<template>
  <UBadge variant="soft" :color="color" :label="STATE_LABELS[state]" />
</template>
