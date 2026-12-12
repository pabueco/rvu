<script setup lang="ts">
import { lastAnswer, type Conversation } from '@core/agents/conversation'
import { previewOf } from '@core/domain/preview'
import { AGENT_ICON } from '~/lib/badges'

/** Under a thread's messages: that the viewer asked the agent about it, and what it said last. */
const props = defineProps<{ conversation: Conversation }>()

const { openPanel } = useAgentQuestions()

const answer = computed(() => previewOf(lastAnswer(props.conversation)?.text, 80))

function openBeside() {
  const { subject, prKey, id } = props.conversation
  openPanel(
    subject.kind === 'thread'
      ? { kind: 'thread', prKey, threadKey: subject.threadKey }
      : { kind: 'lines', prKey, conversationId: id },
  )
}
</script>

<template>
  <div class="agent-line">
    <button type="button" class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer" @click="openBeside">
      <UIcon :name="AGENT_ICON" class="size-4 shrink-0" />
      <span class="truncate">
        <span class="font-medium text-toned">You asked the agent</span>
        <template v-if="answer">
          <span> · </span>
          <span>{{ answer }}</span>
        </template>
      </span>
    </button>
    <UButton
      label="Open in Agent"
      icon="i-lucide-arrow-right"
      size="sm"
      variant="ghost"
      color="neutral"
      class="shrink-0"
      @click="openQuestion(conversation.id)"
    />
  </div>
</template>

<style scoped>
/*
 * Dashed as a pending message is, as it's the viewer's own and nobody else sees it. Neutral, not
 * fuchsia, since it's no draft.
 */
.agent-line {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.5rem;
  padding: 0.25rem 0.375rem 0.25rem 0.75rem;
  border: 1px dashed var(--ui-border-accented);
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
  font-size: var(--text-sm);
  color: var(--ui-text-muted);
}
</style>
