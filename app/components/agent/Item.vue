<script setup lang="ts">
import type { QuestionSubject } from '@core/agents/conversation'
import { awaitsYou, type Item } from '@core/agents/reports'
import { agoText } from '@core/domain/preview'
import { shortSha } from '@core/domain/words'
import { ITEM_ANSWER_BADGES } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/** One item of a report: what the agent says, the code it points at, the chat about it, and the user's answer. */
const props = defineProps<{ item: Item }>()

const { snapshots } = useWorkspace()
const { chatOf } = useAgentQuestions()
const { copyForAgent } = useItemActions()
const { changed } = useCodeChange(() => props.item)
const attempt = useAttempt()
const now = useNow()

const pr = computed(() => snapshots.value.get(props.item.prKey)?.pr ?? null)
const subject = computed((): QuestionSubject => ({ kind: 'item', itemKey: props.item.key }))
const chat = computed(() => chatOf(props.item.prKey, props.item.key))
useConversationShown(() => chat.value?.id ?? null)

const textHtml = computed(() => renderLocally(props.item.text))

const changedSince = computed(() => {
  if (!changed.value) return null
  const { by, head, at } = changed.value
  return `${by ?? 'Someone'} pushed ${shortSha(head)} ${agoText(at, now.value)}`
})

/** An agent's word that it's done. The user's own answer and note are under the Ask box. */
const doneByAgent = computed(() => {
  const { answer } = props.item
  if (answer?.kind !== 'done' || answer.by === null) return null

  return {
    title: `Done by ${answer.by.name}`,
    noteHtml: answer.by.note ? renderLocally(answer.by.note) : null,
    badge: ITEM_ANSWER_BADGES.done,
  }
})

const menu = [
  [
    {
      label: 'Copy for agent',
      icon: 'i-lucide-copy',
      kbds: ['C', 'A'],
      onSelect: () => void attempt(() => copyForAgent(props.item)),
    },
  ],
]
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Item">
    <div class="flex min-h-11 items-center gap-2 border-b border-default px-4 py-1.5">
      <UBadge v-if="awaitsYou(item)" label="Needs your decision" color="primary" variant="soft" class="shrink-0" />
      <span v-if="item.important" class="shrink-0 text-sm font-semibold text-highlighted">! Important</span>
      <InlineTag v-for="label in item.labels" :key="label" class="truncate">{{ label }}</InlineTag>
      <span class="flex-1" />
      <UDropdownMenu :items="menu" :content="{ align: 'end' }">
        <AppTooltip text="More">
          <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
        </AppTooltip>
      </UDropdownMenu>
    </div>

    <AgentConversation v-if="pr" :key="`${item.prKey}:${item.key}`" :conversation="chat" :subject="subject" :pr="pr">
      <p v-if="changedSince" class="flex items-center gap-1.5 text-sm">
        <UIcon name="i-lucide-git-commit-horizontal" class="size-4 shrink-0 text-warning" />
        <span class="text-warning">Code changed since the report</span>
        <span class="text-muted">·</span>
        <span class="min-w-0 truncate text-muted">{{ changedSince }}</span>
      </p>

      <h2 class="text-lg font-semibold text-highlighted select-text">{{ item.title }}</h2>
      <!-- In a box of its own, as the markdown's styles take its margin. -->
      <div v-if="item.text">
        <MarkdownBody :html="textHtml" variant="comment" />
      </div>
      <AgentReferences
        v-if="item.references.length"
        :references="item.references"
        :pr-key="item.prKey"
        :code="item.code"
      />

      <div v-if="doneByAgent" class="space-y-1.5">
        <p class="flex items-center gap-1.5 text-sm text-toned">
          <UIcon :name="doneByAgent.badge.icon" class="size-4 shrink-0" :class="doneByAgent.badge.text" />
          <span>{{ doneByAgent.title }}</span>
        </p>
        <div v-if="doneByAgent.noteHtml" class="ps-5.5">
          <MarkdownBody :html="doneByAgent.noteHtml" variant="comment" />
        </div>
      </div>

      <div v-if="chat" class="flex items-center gap-2 text-sm text-muted">
        <UIcon name="i-lucide-lock" class="size-3.5 shrink-0" />
        <span>Only you see this</span>
        <USeparator class="flex-1" />
      </div>

      <template #footer>
        <AgentItemAnswers :item="item" />
      </template>
    </AgentConversation>
  </section>
</template>
