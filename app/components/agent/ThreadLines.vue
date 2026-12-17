<script setup lang="ts">
import { lastAnswer } from '@core/agents/conversation'
import { isShownUnder } from '@core/agents/reports'
import { previewOf } from '@core/domain/preview'
import { prKeyOfThread } from '@core/domain/types'
import { answerText } from '@core/views/agentList'
import { AGENT_ICON } from '~/lib/badges'

/** Under a thread's messages, a dashed line for the user's question about it, and one for each item an agent marked on it. */
const props = defineProps<{ threadKey: string }>()

const { conversationOfThread, openPanel } = useAgentQuestions()
const { itemsOf, reportOf } = useReports()

const prKey = computed(() => prKeyOfThread(props.threadKey))

const question = computed(() => {
  const conversation = conversationOfThread(props.threadKey)
  if (!conversation) return null

  return { id: conversation.id, answer: previewOf(lastAnswer(conversation)?.text, 80) }
})

const items = computed(() =>
  itemsOf(prKey.value)
    .filter(item => isShownUnder(item, props.threadKey))
    .map(({ key, reportKey, title, answer }) => ({
      key,
      lead: reportOf(prKey.value, reportKey)?.actionName ?? 'Agent',
      text: answer ? `${title} · ${answerText(answer)}` : title,
    })),
)

const openItem = (key: string) => openOnAgentTab(prKey.value, { kind: 'item', key })
</script>

<template>
  <div v-if="question || items.length" class="space-y-2">
    <AgentThreadLine
      v-if="question"
      :icon="AGENT_ICON"
      lead="You asked the agent"
      :text="question.answer"
      button="Open in Agent"
      @open="openPanel({ prKey, subject: { kind: 'thread', threadKey } })"
      @button="openOnAgentTab(prKey, { kind: 'question', id: question.id })"
    />
    <AgentThreadLine
      v-for="item in items"
      :key="item.key"
      :icon="AGENT_ICON"
      :lead="item.lead"
      :text="item.text"
      button="Open in Agent"
      @open="openItem(item.key)"
      @button="openItem(item.key)"
    />
  </div>
</template>
