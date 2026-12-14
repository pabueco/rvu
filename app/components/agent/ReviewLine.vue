<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { sectionOf } from '@core/agents/findings'
import type { Review } from '@core/agents/review'
import type { PullRequest } from '@core/domain/types'
import { reviewLine } from '@core/views/findingList'
import { TURN_BADGES } from '~/lib/badges'

/**
 * On top of Agent › Findings and Breakdown: the review going on, or how the last one went, and what can be done
 * next. With `review`, the last one is that review: Breakdown names the review whose map it shows, and Findings
 * the last one that looked for findings.
 */
const props = defineProps<{ pr: PullRequest; review?: Review | null }>()

const { reviewing, latestReview, stopReview, tryAgain, terminalSession } = useAgentReviews()
const { findingsOf, copyAgreedForAgent } = useAgentFindings()
const { sessionItems } = useSessionActions()
const attempt = useAttempt()
const now = useNow()

const going = computed(() => reviewing(props.pr.key))
// While one is going, the line is about it, not the one before.
const last = computed(() => (going.value ? null : (props.review ?? latestReview(props.pr.key))))

const runningText = computed(() => (going.value?.review ? reviewLine(going.value.review, now.value) : ''))
const lastText = computed(() => (last.value ? reviewLine(last.value, now.value) : ''))
const exit = computed(() => {
  const code = last.value?.status === 'failed' ? last.value.exitCode : null
  return code === null ? null : `exit ${code}`
})

const menu = computed((): DropdownMenuItem[][] => {
  const review = last.value
  if (!review) return []

  const anyAgreed = findingsOf(props.pr.key).some(finding => sectionOf(finding) === 'agreed')
  const session = sessionItems(terminalSession(review.id))
  const agreed = {
    label: 'Copy agreed findings for agent',
    icon: 'i-lucide-copy',
    disabled: !anyAgreed,
    onSelect: () => void attempt(() => copyAgreedForAgent(props.pr.key)),
  }
  return [[agreed], session].filter(group => group.length > 0)
})

const stop = () => void attempt(() => stopReview(props.pr.key))
const again = (review: Review) => void attempt(() => tryAgain(review.id))
// A review stopped or cut off by rvu closing left nothing that says why.
const outputRun = computed(() => (last.value?.status === 'failed' ? last.value.runId : null))
</script>

<template>
  <div class="space-y-1.5 px-2.5 py-1.5 text-sm">
    <div v-if="going" class="flex min-h-8 items-center gap-2">
      <UIcon :name="TURN_BADGES.running.icon" class="size-4 shrink-0" :class="TURN_BADGES.running.text" />
      <span v-if="going.review" class="flex-1 min-w-0 truncate tabular-nums text-toned">{{ runningText }}</span>
      <span v-else class="flex-1 min-w-0 truncate text-toned">Starting the review…</span>
      <UButton
        v-if="going.review"
        label="Stop"
        icon="i-lucide-square"
        size="sm"
        variant="ghost"
        color="neutral"
        @click="stop"
      />
    </div>

    <template v-else-if="last">
      <!-- Close together, as its ghost buttons bring their own padding, so the line keeps room for its words. -->
      <div class="flex min-h-8 items-center gap-1">
        <span class="min-w-0 truncate text-muted" :title="lastText">{{ lastText }}</span>
        <InlineTag v-if="exit" class="shrink-0 font-mono text-muted">{{ exit }}</InlineTag>
        <span class="flex-1" />

        <AgentRunReviewButton :pr="pr" quiet class="shrink-0" />
        <UDropdownMenu :items="menu" :content="{ align: 'end' }">
          <AppTooltip text="More">
            <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
          </AppTooltip>
        </UDropdownMenu>
      </div>

      <!-- On a line of their own, so the line above keeps room to say how it ended. -->
      <AgentRunEnding v-if="last.status !== 'done'" :run-id="outputRun">
        <UButton
          label="Try again"
          icon="i-lucide-undo-2"
          size="sm"
          variant="soft"
          color="neutral"
          @click="again(last)"
        />
      </AgentRunEnding>
    </template>

    <div v-else class="flex min-h-8 items-center">
      <AgentRunReviewButton :pr="pr" quiet />
    </div>
  </div>
</template>
