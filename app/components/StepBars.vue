<script setup lang="ts">
import type { Steps } from '@core/views/prSteps'
import { STEP_BAR, STEP_BARS } from '~/lib/rowColumns'

// A PR's, or a stack's, review, checks and merge as three short bars. The colours carry
// the state, and each bar's tooltip says it in words. Each sits in a hover target as tall
// as the row, so the tooltip is easy to reach.
const props = defineProps<{
  /** Null while the PR's status is loading. */
  steps: Steps | null
  draft?: boolean
}>()

const rowClass = computed(() => [STEP_BARS, 'self-stretch', { 'opacity-50': props.draft }])
</script>

<template>
  <span v-if="!steps" :class="STEP_BARS" class="self-stretch items-center" aria-hidden="true">
    <USkeleton v-for="n in 3" :key="n" :class="STEP_BAR" class="h-[7px] rounded-full" />
  </span>

  <span v-else :class="rowClass">
    <AppTooltip :text="steps.review.tooltip">
      <span class="flex items-center"><StepBar :step="steps.review" /></span>
    </AppTooltip>

    <AppTooltip :text="steps.checks.tooltip">
      <span class="flex items-center"><StepBar :step="steps.checks" /></span>
      <template v-if="steps.checks.lines.length" #content>
        <CheckLines :lines="steps.checks.lines" />
      </template>
    </AppTooltip>

    <AppTooltip :text="steps.merge.tooltip">
      <span class="flex items-center"><StepBar :step="steps.merge" /></span>
    </AppTooltip>
  </span>
</template>
