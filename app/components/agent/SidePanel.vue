<script setup lang="ts">
import type { QuestionSubject } from '@core/agents/conversation'
import { pathWithLines, type LineSpan } from '@core/domain/codeLocation'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { AgentPanel } from '~/composables/useAgentQuestions'

/**
 * A thread's or some lines' question, on the right of the pane they're in, with the edge to drag
 * its width by. A thread's first message starts its question.
 */
const props = defineProps<{ panel: AgentPanel }>()

const { panelConversation, closePanel, remove, sessionCommandOf, openInHerdr, herdrInstalled } = useAgentQuestions()
const { latestVerdict } = useAgentReviews()
const { snapshots } = useWorkspace()
const attempt = useAttempt()
const copy = useCopy()
usePanelOnScreen()

const {
  el,
  size: width,
  onMouseDown,
  onTouchStart,
  onDoubleClick,
} = useResizable('rvu-agent', {
  side: 'right',
  unit: 'px',
  storage: 'local',
  defaultSize: 380,
  minSize: 300,
  maxSize: 700,
})

const conversation = computed(() => panelConversation(props.panel))
const pr = computed(() => snapshots.value.get(props.panel.prKey)?.pr ?? null)

/** One per thread or lines, so what's typed stays with them, and a thread's first message keeps its box. */
const panelKey = computed(() => (props.panel.kind === 'thread' ? props.panel.threadKey : props.panel.conversationId))

const subject = computed((): QuestionSubject | null => {
  const { panel } = props
  if (panel.kind === 'thread') return { kind: 'thread', threadKey: panel.threadKey }
  return conversation.value?.subject ?? null
})

/** On a bot thread, what the review made of it, above the question. */
const verdict = computed(() =>
  props.panel.kind === 'thread' ? latestVerdict(props.panel.prKey, props.panel.threadKey) : null,
)

/** For lines, where they are, which the panel names above the messages. */
const lines = computed(() => {
  if (subject.value?.kind !== 'lines') return null

  const { path, place } = subject.value.anchor
  const span: LineSpan | null = place.subject === 'lines' ? { start: place.start, end: place.end } : null
  return { path, span }
})

/** Gone with its question, which there's nothing left of to show. */
async function deleteQuestion(conversationId: string) {
  if (await attempt(() => remove(conversationId))) closePanel()
}

const menu = computed(() => {
  const shown = conversation.value
  if (!shown) return []

  const sessionCommand = sessionCommandOf(shown.id)
  const session: DropdownMenuItem[] = []
  if (sessionCommand) {
    session.push({
      label: 'Copy session command',
      icon: 'i-lucide-terminal',
      onSelect: () => void copy(sessionCommand, 'session command'),
    })
  }
  if (sessionCommand && herdrInstalled.value) {
    session.push({
      label: 'Continue in Herdr',
      icon: 'i-lucide-square-arrow-out-up-right',
      onSelect: () => void attempt(() => openInHerdr(shown.id)),
    })
  }

  return [
    ...(session.length ? [session] : []),
    [
      {
        label: 'Delete',
        icon: 'i-lucide-trash-2',
        color: 'error' as const,
        onSelect: () => void deleteQuestion(shown.id),
      },
    ],
  ]
})

function copyPath(path: string, span: LineSpan | null) {
  void copy(pathWithLines(path, span), span ? 'path and lines' : 'path')
}
</script>

<template>
  <!-- Never so wide that the thread beside it has no room. -->
  <div ref="el" class="flex shrink-0 min-h-0 w-(--width) max-w-[calc(100%-280px)]" :style="{ '--width': `${width}px` }">
    <UDashboardResizeHandle @mousedown="onMouseDown" @touchstart="onTouchStart" @dblclick="onDoubleClick" />

    <aside class="flex-1 min-w-0 flex flex-col border-l border-default" aria-label="Agent">
      <div class="flex min-h-11 items-center gap-1 border-b border-default py-1.5 pr-2 pl-4">
        <UIcon name="i-lucide-lock" class="me-1 size-4 shrink-0 text-muted" />
        <span class="shrink-0 text-sm font-semibold text-highlighted">Agent</span>
        <span class="flex-1 min-w-0 truncate text-sm text-muted">· only you see this</span>

        <template v-if="conversation">
          <UDropdownMenu :items="menu" :content="{ align: 'end' }">
            <AppTooltip text="More">
              <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
            </AppTooltip>
          </UDropdownMenu>
          <AppTooltip text="Open in Agent › Questions">
            <UButton
              icon="i-lucide-maximize-2"
              size="sm"
              variant="ghost"
              color="neutral"
              aria-label="Open in Agent › Questions"
              @click="openQuestion(conversation.id)"
            />
          </AppTooltip>
        </template>
        <AppTooltip text="Close">
          <UButton
            icon="i-lucide-panel-right-close"
            size="sm"
            variant="ghost"
            color="neutral"
            aria-label="Close"
            @click="closePanel"
          />
        </AppTooltip>
      </div>

      <AgentConversation v-if="pr && subject" :key="panelKey" :conversation="conversation" :subject="subject" :pr="pr">
        <div v-if="lines" class="flex items-center gap-2 text-sm text-muted">
          <UIcon name="i-lucide-code" class="size-4 shrink-0" />
          <span class="shrink-0">Lines</span>
          <CodePath :path="lines.path" :lines="lines.span" @copy="copyPath(lines.path, lines.span)" />
        </div>
        <AgentVerdictCard v-if="verdict" :verdict="verdict.verdict" :review="verdict.review" />
      </AgentConversation>
    </aside>
  </div>
</template>
