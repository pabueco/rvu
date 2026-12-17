<script setup lang="ts">
import { askedCode, type Conversation } from '@core/agents/conversation'
import type { CodeLines } from '@core/agents/references'
import { lineSpan, pathWithLines, type LineSpan } from '@core/domain/codeLocation'
import { previewOf } from '@core/domain/preview'
import type { Actor } from '@core/domain/types'

/** A question on the Agent tab: what it's about, quoted, then its conversation. */
const props = defineProps<{ conversation: Conversation }>()

const { remove, terminalSession } = useAgentQuestions()
const { sessionItems } = useSessionActions()
const { snapshots, findThread, openThread } = useWorkspace()
const { openFileIn } = useFiles()
const attempt = useAttempt()
const copy = useCopy()

const pr = computed(() => snapshots.value.get(props.conversation.prKey)?.pr ?? null)
useConversationShown(() => props.conversation.id)

/** As the pane narrows, the later button drops its label first. */
const LABEL_HIDDEN_BELOW = ['@max-[20rem]:hidden', '@max-[34rem]:hidden']

/** Copy session command and Continue in terminal, as buttons. */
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

/** What the question is about, quoted above it: a thread or lines of a file. */
interface About {
  label: string
  /** Before the label: a thread's author, or null for a deleted account. */
  author?: Actor | null
  /** "on" before a thread's path; lines have only theirs. */
  placeWord?: string
  place?: { path: string; lines: LineSpan | null }
  text?: string
  /** The asked lines, drawn as they are. */
  code?: { lines: CodeLines; base: string; head: string }
  open: Open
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
        author,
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
      const prBase = pr.value?.baseOid
      const code = prBase ? askedCode(anchor, props.conversation.turns, prBase) : null
      return {
        label: 'Lines',
        place: { path, lines: place.subject === 'lines' ? { start: place.start, end: place.end } : null },
        code: code ?? undefined,
        open: { label: 'Open in Files', run: () => openFileIn(prKey, path) },
      }
    }

    case 'item':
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
      <blockquote v-if="about" class="quoted-card @container">
        <div class="flex items-center gap-1.5 text-sm">
          <DetailMessageAvatar v-if="about.author !== undefined" :actor="about.author" size="card" />
          <span class="shrink-0 font-semibold text-toned">{{ about.label }}</span>
          <template v-if="about.place">
            <span v-if="about.placeWord" class="shrink-0 text-muted">{{ about.placeWord }}</span>
            <CodePath
              :path="about.place.path"
              :lines="about.place.lines"
              @copy="copyPath(about.place.path, about.place.lines)"
            />
          </template>
          <span class="flex-1" />
          <AppTooltip :text="about.open.label">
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
          :lines="about.code.lines"
          :repo="pr.repo"
          :base="about.code.base"
          :head="about.code.head"
          code-only
        />
      </blockquote>
    </AgentConversation>
  </section>
</template>

<style scoped>
/* Set apart from the messages below it, as a quote is. */
.quoted-card {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 0.75rem 0.875rem;
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
}
</style>
