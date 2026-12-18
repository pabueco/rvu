<script setup lang="ts">
import { answerUse, type Conversation, type Turn } from '@core/agents/conversation'
import { shortAgo, shortDuration } from '@core/domain/preview'
import { AGENT_ICON, TURN_BADGES } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'
import DetailMessageCard from '../detail/MessageCard.vue'

/** One message to the agent: the question, its answer, and where its run is. */
const props = defineProps<{ conversation: Conversation; turn: Turn }>()

const { stop, tryAgain, useInReply, useInComment } = useAgentQuestions()
const { findThread } = useWorkspace()
const attempt = useAttempt()
const now = useNow()

const asked = computed(() => shortAgo(props.turn.askedAt, now.value))
const questionHtml = computed(() => renderLocally(props.turn.question))

const answer = computed(() => props.turn.answer)
const answered = computed(() => (answer.value ? shortAgo(answer.value.at, now.value) : ''))
const answerHtml = computed(() => (answer.value ? renderLocally(answer.value.text) : ''))

// An answer that comes in while it's shown is scrolled to, from its start, as it can be longer than the view.
const answerCard = ref<{ $el: HTMLElement } | null>(null)
watch(
  () => Boolean(answer.value),
  (hasAnswer, hadAnswer) => {
    if (hasAnswer && !hadAnswer) answerCard.value?.$el.scrollIntoView({ block: 'start', behavior: 'smooth' })
  },
  { flush: 'post' },
)
/** The run's merge base and head, which its references to lines are read at. */
const commits = computed(() => {
  const { base, head } = props.turn
  return base && head ? { base, head } : null
})
const useAnswer = computed(() => {
  const { subject } = props.conversation
  // Nobody else sees a pending thread, so it takes no reply.
  if (subject.kind === 'thread' && findThread(subject.threadKey)?.state === 'pending') return null

  switch (answerUse(subject)) {
    case 'reply':
      return { label: 'Use in a reply', icon: 'i-lucide-message-square-reply', run: useInReply }
    case 'comment':
      return { label: 'Use in a comment', icon: 'i-lucide-message-square-plus', run: useInComment }
    case null:
      return null
  }
})

function applyAnswer() {
  const use = useAnswer.value
  if (use) void attempt(() => use.run(props.conversation.id, props.turn.id))
}

const elapsed = computed(() => {
  const started = Date.parse(props.turn.startedAt ?? props.turn.askedAt)
  return shortDuration(now.value - started)
})

/** A message that ended without its answer: what to say, and the exit code when there is one. */
const ending = computed(() => {
  const { status, error, exitCode } = props.turn
  if (status === 'stopped') return { badge: TURN_BADGES.stopped, text: 'Stopped', exit: null }
  if (status === 'interrupted') return { badge: TURN_BADGES.interrupted, text: 'Interrupted', exit: null }
  if (status !== 'failed') return null
  if (error) return { badge: TURN_BADGES.failed, text: error, exit: null }

  const exit = exitCode === null ? null : `exit ${exitCode}`
  return { badge: TURN_BADGES.failed, text: 'The agent stopped without answering', exit }
})
// A run that couldn't start has no output.
const outputRun = computed(() => (props.turn.status === 'failed' && !props.turn.error ? props.turn.runId : null))

const stopping = ref(false)
async function stopRun() {
  stopping.value = true
  await attempt(() => stop(props.conversation.id, props.turn.id))
  stopping.value = false
}
</script>

<template>
  <div class="space-y-3">
    <DetailMessageCard>
      <template #header>
        <header class="turn-header">
          <UAvatar alt="You" size="2xs" />
          <span class="font-semibold text-highlighted">You</span>
          <time :datetime="turn.askedAt" class="text-muted">{{ asked }}</time>
        </header>
      </template>
      <MarkdownBody :html="questionHtml" variant="comment" />
    </DetailMessageCard>

    <DetailMessageCard v-if="answer" ref="answerCard">
      <template #header>
        <header class="turn-header">
          <UAvatar :icon="AGENT_ICON" size="2xs" />
          <span class="font-semibold text-highlighted">Agent</span>
          <time :datetime="answer.at" class="text-muted">{{ answered }}</time>
        </header>
      </template>
      <MarkdownBody :html="answerHtml" variant="comment" />
      <AgentReferences
        v-if="answer.references.length"
        :references="answer.references"
        :pr-key="conversation.prKey"
        :code="commits"
        class="mt-4"
      />
      <UButton
        v-if="useAnswer"
        :label="useAnswer.label"
        :icon="useAnswer.icon"
        size="sm"
        variant="soft"
        color="neutral"
        class="mt-4"
        @click="applyAnswer"
      />
    </DetailMessageCard>

    <div v-if="turn.status === 'running'" class="flex items-center gap-2 text-sm text-muted">
      <UIcon :name="TURN_BADGES.running.icon" class="size-4 shrink-0" :class="TURN_BADGES.running.text" />
      <span class="flex-1 tabular-nums">Agent is answering · {{ elapsed }}</span>
      <UButton
        label="Stop"
        icon="i-lucide-square"
        size="sm"
        variant="ghost"
        color="neutral"
        :loading="stopping"
        @click="stopRun"
      />
    </div>

    <InlineTag v-else-if="turn.status === 'queued'" class="text-muted">Queued</InlineTag>

    <div v-else-if="ending" class="turn-ending">
      <div class="flex items-start gap-2 text-sm">
        <UIcon :name="ending.badge.icon" class="mt-0.5 size-4 shrink-0" :class="ending.badge.text" />
        <span class="min-w-0 text-toned select-text">{{ ending.text }}</span>
        <InlineTag v-if="ending.exit" class="mt-0.5 shrink-0 font-mono text-muted">{{ ending.exit }}</InlineTag>
      </div>
      <AgentRunEnding :run-id="outputRun">
        <UButton
          label="Try again"
          icon="i-lucide-undo-2"
          size="sm"
          variant="soft"
          color="neutral"
          @click="attempt(() => tryAgain(conversation.id, turn.id))"
        />
      </AgentRunEnding>
    </div>
  </div>
</template>

<style scoped>
/* As a message's header in a thread. */
.turn-header {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  height: 1.5rem;
  margin-bottom: 0.625rem;
  font-size: var(--text-sm);
  white-space: nowrap;
}
/* Quoted like a message, though it's the run's and not anyone's words. */
.turn-ending {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 0.75rem 0.875rem;
  border: 1px solid color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
}
</style>
