<script setup lang="ts">
import type { ReviewVerdict } from '@core/domain/types'
import { roundSummary } from '@core/views/catchUp'
import { REVIEW_VERDICTS, SUMMARY_BADGES } from '~/lib/badges'
import { requestReplyFocus } from '~/composables/useThreadNavigation'

// Catch up's end on someone else's PR: the round in one line, and the review, written in the main thread's box.
const { currentPr, mainThread } = useWorkspace()
const { steps, leave } = useCatchUp()
const { drafts, setReview } = useDrafts()

const summary = computed(() => roundSummary(steps.value))
const reviewed = computed(() => steps.value.some(step => step.kind === 'review' && step.reviewed))

const picked = computed(() => {
  const main = mainThread.value
  return main ? (drafts.value.get(main.thread.key)?.review ?? null) : null
})

/** The picked verdict in its color, the others quiet. */
const verdicts = computed(() =>
  REVIEW_VERDICTS.map(verdict => {
    const isPicked = verdict.value === picked.value

    return {
      value: verdict.value,
      label: verdict.label,
      icon: verdict.icon,
      variant: isPicked ? ('soft' as const) : ('ghost' as const),
      color: isPicked ? verdict.color : ('neutral' as const),
    }
  }),
)

const passesTo = computed(() => `Sending passes the turn to ${currentPr.value?.author?.login ?? 'the author'}.`)

/** As starting a review elsewhere does, without opening the main thread anywhere else. */
async function pick(verdict: ReviewVerdict) {
  const main = mainThread.value
  if (!main) return

  await setReview(main, verdict)
  // The reply box shows the verdict only after the next render.
  await nextTick()
  requestReplyFocus()
}
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="mx-auto max-w-3xl p-6 flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <h2 class="flex items-baseline gap-1 text-base">
          <span class="font-semibold text-highlighted">Your review</span>
          <span class="text-dimmed">·</span>
          <span class="text-dimmed">this summary isn’t posted</span>
        </h2>
        <CodeNote :icon="SUMMARY_BADGES.point.icon">{{ summary }}</CodeNote>
      </div>

      <template v-if="reviewed">
        <p class="text-sm text-muted">You reviewed this version.</p>
        <UButton label="Back to the PR" variant="soft" color="neutral" class="self-start" @click="leave" />
      </template>

      <template v-else>
        <div class="flex items-center gap-1">
          <UButton
            v-for="verdict in verdicts"
            :key="verdict.value"
            :label="verdict.label"
            :icon="verdict.icon"
            :variant="verdict.variant"
            :color="verdict.color"
            @click="pick(verdict.value)"
          />
        </div>

        <DetailReplyBox v-if="mainThread" :view="mainThread" class="border rounded-lg" />
        <p class="text-sm text-dimmed">{{ passesTo }}</p>
      </template>
    </div>
  </div>
</template>
