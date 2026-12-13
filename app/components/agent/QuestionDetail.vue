<script setup lang="ts">
import { askedLines, type Conversation } from '@core/agents/conversation'
import type { Region } from '@core/agents/regions'
import { lineSpan, pathWithLines, type LineSpan } from '@core/domain/codeLocation'
import { previewOf } from '@core/domain/preview'
import type { Actor } from '@core/domain/types'
import { PART_ICONS } from '~/lib/badges'

/** Agent › Questions' right pane: what the question is about, quoted, then its conversation. */
const props = defineProps<{ conversation: Conversation }>()

const { remove, terminalSession } = useAgentQuestions()
const { sessionItems } = useSessionActions()
const { snapshots, findThread, openThread } = useWorkspace()
const { shownMap, openPart } = useAgentParts()
const { reviews } = useAgentReviews()
const { openFileIn } = useFiles()
const attempt = useAttempt()
const copy = useCopy()

const pr = computed(() => snapshots.value.get(props.conversation.prKey)?.pr ?? null)
useConversationShown(() => props.conversation.id)

/** As the pane narrows, the later button drops its label first. */
const LABEL_HIDDEN_BELOW = ['@max-[20rem]:hidden', '@max-[34rem]:hidden']

/** Copy session command, and Continue in terminal once there's a terminal command, as buttons. */
const sessionButtons = computed(() =>
  sessionItems(terminalSession(props.conversation.id)).map((item, index) => ({
    ...item,
    labelClass: LABEL_HIDDEN_BELOW[index],
  })),
)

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

/** Where a quote's "Open in …" button goes. */
interface Open {
  label: string
  run: () => void
}

/** What the question is about, quoted above it: a thread, lines of a file, or a part of the review's map. */
interface About {
  label: string
  /** Before the label: a thread's author, or a part's group. */
  mark?: { kind: 'avatar'; actor: Actor | null } | { kind: 'icon'; name: string }
  /** "on" before a thread's path; lines have only theirs. */
  placeWord?: string
  place?: { path: string; lines: LineSpan | null }
  title?: string
  text?: string
  /** The asked lines, drawn as they are. */
  code?: { region: Region; base: string; head: string }
  open: Open | null
}

const about = computed((): About | null => {
  const { subject, prKey } = props.conversation

  switch (subject.kind) {
    case 'thread': {
      const view = findThread(subject.threadKey)
      if (!view) return null

      const first = view.messages[0]
      const author = first?.actor ?? null
      const { path, lineRange } = view.thread
      return {
        label: author?.login ?? 'ghost',
        mark: { kind: 'avatar', actor: author },
        placeWord: 'on',
        place: path ? { path, lines: lineSpan(lineRange) } : undefined,
        // Whole sentences, for the three lines it gets.
        text: previewOf(first?.body, 600),
        open: { label: 'Open in Conversation', run: () => void openThread(view) },
      }
    }

    case 'lines': {
      const { anchor } = subject
      const { place, path } = anchor
      const base = pr.value?.baseOid
      const region = base ? askedLines(anchor, base) : null
      return {
        label: 'Lines',
        place: { path, lines: place.subject === 'lines' ? { start: place.start, end: place.end } : null },
        code: region && base ? { region, base, head: anchor.commit } : undefined,
        open: { label: 'Open in Files', run: () => openFileIn(prKey, path) },
      }
    }

    case 'part': {
      // Its group's icon, which turns neutral once its review is gone. It opens in Breakdown only while its map is
      // the one shown there.
      const review = reviews.value.find(({ id }) => id === subject.reviewId)
      const found = review?.parts.find(({ id }) => id === subject.partId)
      const shown = found && shownMap.value?.id === subject.reviewId
      return {
        label: 'Part',
        mark: { kind: 'icon', name: found ? PART_ICONS[found.kind] : 'i-lucide-square-dashed' },
        title: subject.title,
        open: shown
          ? { label: 'Open in Breakdown', run: () => openPart(prKey, subject.reviewId, subject.partId) }
          : null,
      }
    }

    case 'finding':
      return null
  }
})

function copyPath(path: string, span: LineSpan | null) {
  void copy(pathWithLines(path, span), span ? 'path and lines' : 'path')
}
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Question">
    <!-- As the pane narrows, the sentence leaves its lock, then the buttons their labels. -->
    <div class="@container flex min-h-11 items-center gap-2 border-b border-default px-4 py-1.5">
      <AppTooltip text="Only you see this">
        <UIcon name="i-lucide-lock" class="size-4 shrink-0 text-muted" />
      </AppTooltip>
      <span class="min-w-0 truncate text-sm text-muted @max-[38rem]:sr-only">Only you see this</span>
      <span class="flex-1" />
      <AppTooltip v-for="button in sessionButtons" :key="button.label" :text="button.label">
        <UButton
          :label="button.label"
          :aria-label="button.label"
          :icon="button.icon"
          size="sm"
          variant="ghost"
          color="neutral"
          class="shrink-0"
          :ui="{ label: button.labelClass }"
          @click="button.onSelect"
        />
      </AppTooltip>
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
      <AgentQuotedCard v-if="about" class="@container">
        <div class="flex items-center gap-1.5 text-sm">
          <DetailMessageAvatar v-if="about.mark?.kind === 'avatar'" :actor="about.mark.actor" size="card" />
          <UIcon v-else-if="about.mark" :name="about.mark.name" class="size-4 shrink-0 text-muted" />
          <span class="shrink-0 font-semibold text-toned">{{ about.label }}</span>
          <template v-if="about.place">
            <span v-if="about.placeWord" class="shrink-0 text-muted">{{ about.placeWord }}</span>
            <CodePath
              :path="about.place.path"
              :lines="about.place.lines"
              @copy="copyPath(about.place.path, about.place.lines)"
            />
          </template>
          <span v-if="about.title" class="min-w-0 truncate text-toned select-text">{{ about.title }}</span>
          <span class="flex-1" />
          <AppTooltip v-if="about.open" :text="about.open.label">
            <UButton
              :label="about.open.label"
              :aria-label="about.open.label"
              icon="i-lucide-arrow-right"
              size="sm"
              variant="ghost"
              color="neutral"
              class="shrink-0"
              :ui="{ label: '@max-[30rem]:hidden' }"
              @click="about.open.run"
            />
          </AppTooltip>
        </div>
        <p v-if="about.text" class="line-clamp-3 text-sm text-muted select-text">{{ about.text }}</p>
        <AgentSnippet
          v-if="about.code"
          :region="about.code.region"
          :repo="pr.repo"
          :base="about.code.base"
          :head="about.code.head"
          code-only
        />
      </AgentQuotedCard>
    </AgentConversation>
  </section>
</template>
