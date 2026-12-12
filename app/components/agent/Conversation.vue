<script setup lang="ts">
import type { Conversation, QuestionSubject } from '@core/agents/conversation'
import type { PullRequest } from '@core/domain/types'

/**
 * A question's messages, and the box to ask the next one in. With no conversation yet, the first
 * message starts it. The slot goes above the messages, scrolling with them.
 */
const props = defineProps<{ conversation: Conversation | null; subject: QuestionSubject; pr: PullRequest }>()

const { ask, askAgain, blocker } = useAgentQuestions()
const { chooseCheckout } = useChooseCheckout()
const { openSettings } = useAppDialogs()
const attempt = useAttempt()

const blocked = computed(() => blocker(props.pr))
const fix = computed(() =>
  blocked.value?.fix === 'checkout'
    ? { label: 'Set checkout…', icon: 'i-lucide-folder-open', run: () => void chooseCheckout(props.pr.repo) }
    : { label: 'Open Settings', icon: 'i-lucide-settings', run: () => openSettings('agents') },
)

const question = ref('')

async function send() {
  const text = question.value.trim()
  if (!text) return

  const conversation = props.conversation
  const sent = await attempt(() =>
    conversation ? askAgain(conversation.id, text) : ask(props.pr, props.subject, text),
  )
  if (sent) question.value = ''
}

// A new message goes at the end, where its answer will come.
const scroller = ref<HTMLElement | null>(null)
watch(
  () => props.conversation?.turns.length ?? 0,
  async (count, before) => {
    if (count <= before) return
    await nextTick()
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: 'smooth' })
  },
)
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col">
    <div ref="scroller" class="flex-1 min-h-0 overflow-y-auto p-4 pb-8">
      <div class="mx-auto max-w-(--content-max-width) space-y-5">
        <slot />
        <template v-if="conversation">
          <AgentTurn v-for="turn in conversation.turns" :key="turn.id" :conversation="conversation" :turn="turn" />
        </template>
      </div>
    </div>

    <div class="shrink-0 border-t border-default px-4 py-3">
      <div class="mx-auto max-w-(--content-max-width)">
        <div v-if="blocked" class="flex items-center gap-3 text-sm text-muted">
          <span class="flex-1 min-w-0">{{ blocked.message }}</span>
          <UButton
            :label="fix.label"
            :icon="fix.icon"
            size="sm"
            variant="soft"
            color="neutral"
            class="shrink-0"
            @click="fix.run"
          />
        </div>
        <EditorMarkdownEditor
          v-else
          v-model="question"
          placeholder="Ask agent…"
          :mentions="[]"
          :participants="[]"
          @submit="send"
        />
      </div>
    </div>
  </div>
</template>
