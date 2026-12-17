<script setup lang="ts">
import type { RunStatus } from '@core/actions/runState'
import { STATUS_LABELS } from '@core/views/runList'
import { RUN_STATUS_BADGES } from '~/lib/badges'

defineProps<{ status: RunStatus }>()
</script>

<template>
  <UIcon
    :name="RUN_STATUS_BADGES[status].icon"
    class="size-3.5 shrink-0"
    :class="RUN_STATUS_BADGES[status].text"
    role="img"
    :aria-label="STATUS_LABELS[status]"
  />
</template>
