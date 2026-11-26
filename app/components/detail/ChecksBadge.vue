<script setup lang="ts">
import { checksLabel } from '@core/domain/prStatus'
import type { CheckKind, CheckSummary } from '@core/domain/types'
import { CHECK_BADGES } from '~/lib/badges'

const props = defineProps<{ checks: CheckSummary }>()

const { currentPr } = useWorkspace()
const commands = usePrCommands()

const KINDS = {
  success: 'passed',
  failure: 'failed',
  cancelled: 'cancelled',
  pending: 'running',
  waiting: 'waiting',
} as const satisfies Record<CheckSummary['state'], CheckKind>

const badge = computed(() => CHECK_BADGES[KINDS[props.checks.state]])
</script>

<template>
  <DetailChecksPopover v-if="currentPr" :checks="checks" :pr-url="currentPr.url">
    <UButton
      size="sm"
      variant="soft"
      :icon="badge.icon"
      :color="badge.color"
      class="shrink-0"
      :label="checksLabel(checks)"
      @click="commands.openChecks"
    />
  </DetailChecksPopover>
</template>
