<script setup lang="ts">
import type { RunStatus } from '@core/actions/runState'
import { STATUS_LABELS } from '@core/views/runList'

defineProps<{ status: RunStatus }>()

const ICONS: Record<RunStatus, string> = {
  running: 'i-lucide-loader-circle',
  needs_you: 'i-lucide-message-circle-question',
  idle: 'i-lucide-circle',
  succeeded: 'i-lucide-circle-check',
  failed: 'i-lucide-circle-x',
  cancelled: 'i-lucide-circle-slash',
  interrupted: 'i-lucide-circle-alert',
}

const COLORS: Record<RunStatus, string> = {
  running: 'animate-spin text-primary',
  needs_you: 'text-primary',
  idle: 'text-dimmed',
  succeeded: 'text-success',
  failed: 'text-error',
  cancelled: 'text-dimmed',
  interrupted: 'text-warning',
}
</script>

<template>
  <UIcon
    :name="ICONS[status]"
    class="size-3.5 shrink-0"
    :class="COLORS[status]"
    role="img"
    :aria-label="STATUS_LABELS[status]"
  />
</template>
