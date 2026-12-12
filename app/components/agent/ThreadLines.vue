<script setup lang="ts">
import { lastAnswer } from '@core/agents/conversation'
import { sectionOf } from '@core/agents/findings'
import { verdictTitle } from '@core/agents/review'
import { previewOf } from '@core/domain/preview'
import { prKeyOfThread } from '@core/domain/types'
import { AGENT_ICON } from '~/lib/badges'

/** Under a thread's messages, a dashed line for each thing the agent said about it: a question, a finding, a verdict. */
const props = defineProps<{ threadKey: string }>()

const REVIEW_ICON = 'i-lucide-list-checks'

const { conversationOfThread, openPanel } = useAgentQuestions()
const { findingsOf } = useAgentFindings()
const { latestVerdict } = useAgentReviews()

const prKey = computed(() => prKeyOfThread(props.threadKey))

const question = computed(() => {
  const conversation = conversationOfThread(props.threadKey)
  if (!conversation) return null

  return { id: conversation.id, answer: previewOf(lastAnswer(conversation)?.text, 80) }
})

/** Findings that repeat the thread, unless the viewer dismissed them. */
const agreeing = computed(() =>
  findingsOf(prKey.value).filter(
    finding => finding.threadKey === props.threadKey && sectionOf(finding) !== 'dismissed',
  ),
)

const verdict = computed(() => {
  const latest = latestVerdict(prKey.value, props.threadKey)
  return latest && { title: verdictTitle(latest.verdict.verdict), reason: previewOf(latest.verdict.reason) }
})

const hasLines = computed(() => question.value !== null || agreeing.value.length > 0 || verdict.value !== null)

function openBeside() {
  openPanel({ kind: 'thread', prKey: prKey.value, threadKey: props.threadKey })
}
</script>

<template>
  <div v-if="hasLines" class="space-y-2">
    <AgentThreadLine
      v-if="question"
      :icon="AGENT_ICON"
      lead="You asked the agent"
      :text="question.answer"
      button="Open in Agent"
      @open="openBeside"
      @button="openQuestion(question.id)"
    />
    <AgentThreadLine
      v-for="finding in agreeing"
      :key="finding.key"
      :icon="REVIEW_ICON"
      lead="The review agrees"
      :text="finding.title"
      button="Open in Agent"
      @open="openFinding(prKey, finding.key)"
      @button="openFinding(prKey, finding.key)"
    />
    <AgentThreadLine
      v-if="verdict"
      :icon="REVIEW_ICON"
      :lead="verdict.title"
      :text="verdict.reason"
      @open="openBeside"
    />
  </div>
</template>
