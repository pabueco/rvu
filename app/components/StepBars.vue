<script setup lang="ts">
import type { CheckSummary } from '@core/domain/types'
import type { Steps } from '@core/views/prSteps'
import { STEP_BAR, STEP_BARS } from '~/lib/rowColumns'

// A PR's, or a stack's, review, checks and merge as three short bars. The colours carry
// the state, and each bar's tooltip says it in words. Each sits in a hover target taller
// than the bar, so the tooltip is easy to reach.
const props = defineProps<{
  /** Null while the PR's status is loading. */
  steps: Steps | null
  draft?: boolean
  /** Failing checks list what failed on hover, instead of the checks bar's tooltip. */
  checksPopover?: { checks: CheckSummary; prUrl: string } | null
}>()

const rowClass = computed(() => [STEP_BARS, { 'opacity-50': props.draft }])
</script>

<template>
  <span v-if="!steps" :class="STEP_BARS" aria-hidden="true">
    <USkeleton v-for="n in 3" :key="n" :class="STEP_BAR" class="h-[7px] rounded-full" />
  </span>

  <span v-else :class="rowClass">
    <AppTooltip :text="steps.review.tooltip">
      <span class="flex py-2"><StepBar :step="steps.review" /></span>
    </AppTooltip>

    <DetailChecksPopover v-if="checksPopover" :checks="checksPopover.checks" :pr-url="checksPopover.prUrl">
      <span class="flex py-2"><StepBar :step="steps.checks" /></span>
    </DetailChecksPopover>
    <AppTooltip v-else :text="steps.checks.tooltip">
      <span class="flex py-2"><StepBar :step="steps.checks" /></span>
    </AppTooltip>

    <AppTooltip :text="steps.merge.tooltip">
      <span class="flex py-2"><StepBar :step="steps.merge" /></span>
    </AppTooltip>
  </span>
</template>
