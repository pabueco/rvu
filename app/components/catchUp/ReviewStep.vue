<script setup lang="ts">
import type { ReviewVerdict } from '@core/domain/types'
import { plural } from '@core/domain/words'
import { roundSummary } from '@core/views/catchUp'
import { DRAFT_BADGES, REVIEW_VERDICTS, SUMMARY_BADGES } from '~/lib/badges'
import { requestReplyFocus } from '~/composables/useThreadNavigation'

// Catch up's end on someone else's PR: the round in one line, and the review. The verdict row is the step's
// only verdict control, and the main thread's box, shown once one is picked, writes and sends the review.
const { currentPr, mainThread } = useWorkspace()
const { steps, leave } = useCatchUp()
const { drafts, setReview } = useDrafts()
const { pendingReview } = usePrCommands()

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

/** Replies added to the review on earlier steps, which go out with it. Moving here doesn't pick a verdict for them. */
const waitingLine = computed(() => {
  const count = pendingReview.value?.comments.length ?? 0
  if (count === 0) return null

  const verb = count === 1 ? 'waits' : 'wait'
  return `${plural(count, 'comment')} ${verb} in your review.`
})

const passesTo = computed(() => `Sending passes the turn to ${currentPr.value?.author?.login ?? 'the author'}.`)

/** As starting a review elsewhere does, without opening the main thread anywhere else. */
async function pick(verdict: ReviewVerdict) {
  const main = mainThread.value
  if (!main) return

  await setReview(main, verdict)
  // The reply box shows only after the next render.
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
          <template v-if="!reviewed">
            <span class="text-dimmed">·</span>
            <span class="text-dimmed">this summary isn’t posted</span>
          </template>
        </h2>
        <CodeNote :icon="SUMMARY_BADGES.point.icon">{{ summary }}</CodeNote>
      </div>

      <template v-if="reviewed">
        <p class="text-sm text-muted">You reviewed this version.</p>
        <UButton label="Back to the PR" variant="soft" color="neutral" class="self-start" @click="leave" />
      </template>

      <template v-else-if="mainThread">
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

        <DetailReplyBox v-if="picked" :view="mainThread" verdict-outside class="border rounded-lg" />
        <div v-else class="flex flex-col gap-1 text-sm">
          <p v-if="waitingLine" class="flex items-center gap-1.5" :class="DRAFT_BADGES.held.text">
            <UIcon :name="DRAFT_BADGES.held.icon" class="size-3.5 shrink-0" />
            <span>{{ waitingLine }}</span>
          </p>
          <p class="text-muted">Pick a verdict to write your review.</p>
        </div>

        <p class="text-sm text-dimmed">{{ passesTo }}</p>
      </template>
    </div>
  </div>
</template>
