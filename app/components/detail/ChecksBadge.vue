<script setup lang="ts">
import { checksLabel } from '@core/domain/prStatus'
import type { CheckSummary } from '@core/domain/types'
import { checksBadge } from '~/lib/badges'

const props = defineProps<{ checks: CheckSummary }>()

const { currentPr } = useWorkspace()
const commands = usePrCommands()

const badge = computed(() => checksBadge(props.checks.state))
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
