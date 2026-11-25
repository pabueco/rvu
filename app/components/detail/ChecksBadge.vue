<script setup lang="ts">
import { checksLabel } from '@core/domain/prStatus'
import type { CheckSummary } from '@core/domain/types'

defineProps<{ checks: CheckSummary }>()

const { currentPr } = useWorkspace()
const commands = usePrCommands()

const BADGES = {
  success: { icon: 'i-lucide-circle-check', color: 'success' },
  failure: { icon: 'i-lucide-circle-x', color: 'error' },
  cancelled: { icon: 'i-lucide-circle-slash', color: 'neutral' },
  pending: { icon: 'i-lucide-circle-dashed', color: 'warning' },
  waiting: { icon: 'i-lucide-circle-pause', color: 'warning' },
} as const satisfies Record<CheckSummary['state'], { icon: string; color: string }>
</script>

<template>
  <DetailChecksPopover v-if="currentPr" :checks="checks" :pr-url="currentPr.url">
    <UButton
      size="sm"
      variant="soft"
      v-bind="BADGES[checks.state]"
      class="shrink-0"
      :label="checksLabel(checks)"
      @click="commands.openChecks"
    />
  </DetailChecksPopover>
</template>
