<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { sectionOf } from '@core/agents/findings'
import type { Review } from '@core/agents/review'
import type { PullRequest } from '@core/domain/types'
import { reviewLine } from '@core/views/findingList'
import { TURN_BADGES } from '~/lib/badges'

/** On top of Agent › Findings: the review going on, or how the last one went, and what can be done next. */
const props = defineProps<{ pr: PullRequest }>()

const { reviewing, latestReview, stopReview, tryAgain, output, sessionCommandOf, openInHerdr } = useAgentReviews()
const { findingsOf, copyAgreedForAgent } = useAgentFindings()
const { herdrInstalled } = useAgentRuns()
const copy = useCopy()
const attempt = useAttempt()
const now = useNow()

const going = computed(() => reviewing(props.pr.key))
// While one is going, the line is about it, not the one before.
const last = computed(() => (going.value ? null : latestReview(props.pr.key)))

/** Before its run starts there's no review yet, only its preparation. */
const preparingText = computed(() => (going.value?.stopped ? 'Stopping…' : 'Starting the review…'))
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
  const command = sessionCommandOf(review.id)
  const session: DropdownMenuItem[] = []
  if (command) {
    session.push({
      label: 'Copy session command',
      icon: 'i-lucide-copy',
      onSelect: () => void copy(command, 'session command'),
    })
  }
  if (command && herdrInstalled.value) {
    const openTab = () => void attempt(() => openInHerdr(review.id))
    session.push({ label: 'Continue in Herdr', icon: 'i-lucide-square-terminal', onSelect: openTab })
  }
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

const outputText = ref<string | null>(null)
const outputBox = ref<HTMLElement | null>(null)

// Another review's output is no answer to this one's Show output.
watch(
  () => last.value?.id,
  () => (outputText.value = null),
)

/** Its last lines are what say why it stopped, so it opens scrolled to the end. */
async function toggleOutput(review: Review) {
  if (outputText.value !== null) {
    outputText.value = null
    return
  }

  await attempt(async () => {
    outputText.value = await output(review)
  })
  await nextTick()
  outputBox.value?.scrollTo({ top: outputBox.value.scrollHeight })
}
</script>

<template>
  <div class="space-y-1.5 px-2.5 py-1.5 text-sm">
    <div v-if="going" class="flex min-h-8 items-center gap-2">
      <UIcon :name="TURN_BADGES.running.icon" class="size-4 shrink-0" :class="TURN_BADGES.running.text" />
      <span v-if="going.review" class="flex-1 min-w-0 truncate tabular-nums text-toned">{{ runningText }}</span>
      <span v-else class="flex-1 min-w-0 truncate text-toned">{{ preparingText }}</span>
      <UButton
        label="Stop"
        icon="i-lucide-square"
        size="sm"
        variant="ghost"
        color="neutral"
        :disabled="going.stopped"
        @click="stop"
      />
    </div>

    <template v-else-if="last">
      <!-- Close together, as its ghost buttons bring their own padding, so the line keeps room for its words. -->
      <div class="flex min-h-8 items-center gap-1">
        <span class="min-w-0 truncate text-muted" :title="lastText">{{ lastText }}</span>
        <InlineTag v-if="exit" class="shrink-0 font-mono text-muted">{{ exit }}</InlineTag>
        <span class="flex-1" />

        <template v-if="last.status === 'done'">
          <AgentRunReviewButton :pr="pr" quiet class="shrink-0" />
          <UDropdownMenu :items="menu" :content="{ align: 'end' }">
            <AppTooltip text="More">
              <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
            </AppTooltip>
          </UDropdownMenu>
        </template>
        <UButton
          v-else-if="last.status !== 'failed'"
          label="Try again"
          icon="i-lucide-undo-2"
          size="sm"
          variant="soft"
          color="neutral"
          class="shrink-0"
          @click="again(last)"
        />
      </div>

      <!-- On a line of their own, so the line above keeps room to say how it ended. -->
      <template v-if="last.status === 'failed'">
        <div class="flex gap-2">
          <UButton
            label="Try again"
            icon="i-lucide-undo-2"
            size="sm"
            variant="soft"
            color="neutral"
            @click="again(last)"
          />
          <UButton
            :label="outputText === null ? 'Show output' : 'Hide output'"
            icon="i-lucide-terminal"
            size="sm"
            variant="ghost"
            color="neutral"
            :aria-expanded="outputText !== null"
            @click="toggleOutput(last)"
          />
        </div>
        <pre
          v-if="outputText !== null"
          ref="outputBox"
          class="max-h-48 overflow-auto rounded-md bg-elevated p-2.5 font-mono text-xs whitespace-pre-wrap select-text"
          >{{ outputText || 'No output.' }}</pre>
      </template>
    </template>

    <div v-else class="flex min-h-8 items-center">
      <AgentRunReviewButton :pr="pr" quiet />
    </div>
  </div>
</template>
