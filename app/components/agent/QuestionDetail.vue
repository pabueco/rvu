<script setup lang="ts">
import type { Conversation } from '@core/agents/conversation'
import type { Region } from '@core/agents/regions'
import { lineSpan, pathWithLines, type LineSpan } from '@core/domain/codeLocation'
import { previewOf } from '@core/domain/preview'
import { PART_ICONS } from '~/lib/badges'

/** Agent › Questions' right pane: what the question is about, quoted, then its conversation. */
const props = defineProps<{ conversation: Conversation }>()

const { remove, sessionCommandOf, openInHerdr, herdrInstalled } = useAgentQuestions()
const { snapshots, findThread, openThread } = useWorkspace()
const { shownMap, openPart } = useAgentParts()
const { reviews } = useAgentReviews()
const { openFileIn } = useFiles()
const attempt = useAttempt()
const copy = useCopy()

const pr = computed(() => snapshots.value.get(props.conversation.prKey)?.pr ?? null)

const sessionCommand = computed(() => sessionCommandOf(props.conversation.id))

const menu = computed(() => [
  [
    {
      label: 'Delete',
      icon: 'i-lucide-trash-2',
      color: 'error' as const,
      onSelect: () => void attempt(() => remove(props.conversation.id)),
    },
  ],
])

/** A thread: who started it, where, and how. */
const thread = computed(() => {
  const { subject } = props.conversation
  const view = subject.kind === 'thread' ? findThread(subject.threadKey) : null
  if (!view) return null

  const first = view.messages[0]
  return {
    view,
    author: first?.actor ?? null,
    path: view.thread.path,
    lines: lineSpan(view.thread.lineRange),
    // Whole sentences, for the three lines it gets.
    text: previewOf(first?.body, 600),
  }
})

/** Lines: where they are, and the lines themselves, drawn as the agent's snippets are. */
const lines = computed(() => {
  const { subject, turns } = props.conversation
  if (subject.kind !== 'lines') return null

  const { path, place, commit } = subject.anchor
  const span: LineSpan | null = place.subject === 'lines' ? { start: place.start, end: place.end } : null
  // The commits a run read them at, or before any has, the PR's.
  const run = turns.find(turn => turn.base && turn.head)
  const base = run?.base ?? pr.value?.baseOid ?? null
  const head = run?.head ?? commit

  // Lines are picked on the PR's diff, so they're drawn from it. The anchor's commit is the head, for either side.
  const region: Region | null =
    place.subject === 'lines' && base
      ? {
          path,
          at: place.side === 'old' ? 'base' : 'head',
          commit: place.side === 'old' ? base : head,
          start: place.start,
          end: place.end,
          firstLine: '',
          role: 'the lines asked about',
          changed: true,
        }
      : null

  return { path, span, region, base, head }
})

/**
 * A part: its title and its group's icon, which turns neutral once its review is gone. It opens in Breakdown
 * only while its map is the one shown there.
 */
const part = computed(() => {
  const { subject } = props.conversation
  if (subject.kind !== 'part') return null

  const review = reviews.value.find(({ id }) => id === subject.reviewId)
  const found = review?.parts.find(({ id }) => id === subject.partId)
  const shown = found && shownMap.value?.id === subject.reviewId

  return {
    title: subject.title,
    icon: found ? PART_ICONS[found.kind] : 'i-lucide-square-dashed',
    open: shown ? () => openPart(props.conversation.prKey, subject.reviewId, subject.partId) : null,
  }
})

function continueInHerdr() {
  void attempt(() => openInHerdr(props.conversation.id))
}

function copyPath(path: string, span: LineSpan | null) {
  void copy(pathWithLines(path, span), span ? 'path and lines' : 'path')
}
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Question">
    <!-- As the pane narrows, the sentence leaves its lock, then the buttons their labels, Herdr's first. -->
    <div class="@container flex min-h-11 items-center gap-2 border-b border-default px-4 py-1.5">
      <AppTooltip text="Only you see this">
        <UIcon name="i-lucide-lock" class="size-4 shrink-0 text-muted" />
      </AppTooltip>
      <span class="min-w-0 truncate text-sm text-muted @max-[38rem]:sr-only">Only you see this</span>
      <span class="flex-1" />
      <template v-if="sessionCommand">
        <AppTooltip text="Copy session command">
          <UButton
            label="Copy session command"
            aria-label="Copy session command"
            icon="i-lucide-terminal"
            size="sm"
            variant="ghost"
            color="neutral"
            class="shrink-0"
            :ui="{ label: '@max-[20rem]:hidden' }"
            @click="copy(sessionCommand, 'session command')"
          />
        </AppTooltip>
        <AppTooltip v-if="herdrInstalled" text="Continue in Herdr">
          <UButton
            label="Continue in Herdr"
            aria-label="Continue in Herdr"
            icon="i-lucide-square-arrow-out-up-right"
            size="sm"
            variant="ghost"
            color="neutral"
            class="shrink-0"
            :ui="{ label: '@max-[34rem]:hidden' }"
            @click="continueInHerdr"
          />
        </AppTooltip>
      </template>
      <UDropdownMenu :items="menu" :content="{ align: 'end' }">
        <AppTooltip text="More">
          <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
        </AppTooltip>
      </UDropdownMenu>
    </div>

    <AgentConversation
      v-if="pr"
      :key="conversation.id"
      :conversation="conversation"
      :subject="conversation.subject"
      :pr="pr"
    >
      <!-- Narrow, the button keeps only its icon, so the file's name stays readable. -->
      <AgentQuotedCard v-if="thread" class="@container">
        <div class="flex items-center gap-1.5 text-sm">
          <DetailMessageAvatar :actor="thread.author" size="card" />
          <span class="shrink-0 font-semibold text-toned">{{ thread.author?.login ?? 'ghost' }}</span>
          <template v-if="thread.path">
            <span class="shrink-0 text-muted">on</span>
            <CodePath :path="thread.path" :lines="thread.lines" @copy="copyPath(thread.path, thread.lines)" />
          </template>
          <span class="flex-1" />
          <AppTooltip text="Open in Conversation">
            <UButton
              label="Open in Conversation"
              aria-label="Open in Conversation"
              icon="i-lucide-arrow-right"
              size="sm"
              variant="ghost"
              color="neutral"
              class="shrink-0"
              :ui="{ label: '@max-[30rem]:hidden' }"
              @click="openThread(thread.view)"
            />
          </AppTooltip>
        </div>
        <p v-if="thread.text" class="line-clamp-3 text-sm text-muted select-text">{{ thread.text }}</p>
      </AgentQuotedCard>

      <AgentQuotedCard v-else-if="lines" class="@container">
        <div class="flex items-center gap-1.5 text-sm">
          <span class="shrink-0 font-semibold text-toned">Lines</span>
          <CodePath :path="lines.path" :lines="lines.span" @copy="copyPath(lines.path, lines.span)" />
          <span class="flex-1" />
          <AppTooltip text="Open in Files">
            <UButton
              label="Open in Files"
              aria-label="Open in Files"
              icon="i-lucide-arrow-right"
              size="sm"
              variant="ghost"
              color="neutral"
              class="shrink-0"
              :ui="{ label: '@max-[30rem]:hidden' }"
              @click="openFileIn(conversation.prKey, lines.path)"
            />
          </AppTooltip>
        </div>
        <AgentSnippet
          v-if="lines.region && lines.base"
          :region="lines.region"
          :repo="pr.repo"
          :base="lines.base"
          :head="lines.head"
          code-only
        />
      </AgentQuotedCard>

      <AgentQuotedCard v-else-if="part" class="@container">
        <div class="flex items-center gap-1.5 text-sm">
          <UIcon :name="part.icon" class="size-4 shrink-0 text-muted" />
          <span class="shrink-0 font-semibold text-toned">Part</span>
          <span class="min-w-0 truncate text-toned select-text">{{ part.title }}</span>
          <span class="flex-1" />
          <AppTooltip v-if="part.open" text="Open in Breakdown">
            <UButton
              label="Open in Breakdown"
              aria-label="Open in Breakdown"
              icon="i-lucide-arrow-right"
              size="sm"
              variant="ghost"
              color="neutral"
              class="shrink-0"
              :ui="{ label: '@max-[30rem]:hidden' }"
              @click="part.open"
            />
          </AppTooltip>
        </div>
      </AgentQuotedCard>
    </AgentConversation>
  </section>
</template>
