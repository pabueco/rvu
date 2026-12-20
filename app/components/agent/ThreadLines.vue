<script setup lang="ts">
import { lastAnswer } from '@core/agents/conversation'
import { previewOf } from '@core/domain/preview'
import { prKeyOfThread } from '@core/domain/types'
import { AGENT_ICON } from '~/lib/badges'

/** Under a thread's messages, a dashed line for the user's question about it, and one for each item an agent marked on it. */
const props = defineProps<{ threadKey: string }>()

const { conversationOfThread, openPanel } = useAgentQuestions()

const prKey = computed(() => prKeyOfThread(props.threadKey))

const question = computed(() => {
  const conversation = conversationOfThread(props.threadKey)
  if (!conversation) return null

  return { id: conversation.id, answer: previewOf(lastAnswer(conversation)?.text, 80) }
})
</script>

<template>
  <!-- Nothing shows when there's no question and no item, and the parent's spacing with it. -->
  <div class="space-y-2 empty:hidden">
    <AgentThreadLine
      v-if="question"
      :icon="AGENT_ICON"
      lead="You asked the agent"
      :text="question.answer"
      button="Open in Agent"
      @open="openPanel({ prKey, subject: { kind: 'thread', threadKey } })"
      @button="openOnAgentTab(prKey, { kind: 'question', id: question.id })"
    />
    <AgentMarkedItemLines :pr-key="prKey" :place="{ kind: 'comment', threadKey }" />
  </div>
</template>
