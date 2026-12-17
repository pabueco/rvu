<script setup lang="ts">
import type { QuestionSubject } from '@core/agents/conversation'
import type { AgentSelection } from '@core/domain/agentSelection'
import { pathWithLines, type LineSpan } from '@core/domain/codeLocation'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { AgentPanel } from '~/composables/useAgentQuestions'
import { AGENT_ICON } from '~/lib/badges'

/**
 * A thread's, an item's or some lines' question, on the right of the pane they're in, with the edge to drag
 * its width by. A thread's or an item's first message starts its question.
 */
const props = defineProps<{ panel: AgentPanel }>()

const { panelConversation, closePanel, remove, terminalSession } = useAgentQuestions()
const { sessionItems } = useSessionActions()
const { snapshots } = useWorkspace()
const { itemOf } = useReports()
const attempt = useAttempt()
const copy = useCopy()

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
useConversationShown(() => conversation.value?.id ?? null)
const pr = computed(() => snapshots.value.get(props.panel.prKey)?.pr ?? null)

/** One per thread, item or lines, so what's typed stays with them, and a first message keeps its box. */
const panelKey = computed(() => {
  const { panel } = props
  switch (panel.kind) {
    case 'thread':
      return panel.threadKey
    case 'lines':
      return panel.conversationId
    case 'item':
      return `${panel.prKey}:${panel.itemKey}`
  }
})

const subject = computed((): QuestionSubject | null => {
  const { panel } = props
  switch (panel.kind) {
    case 'thread':
      return { kind: 'thread', threadKey: panel.threadKey }
    case 'lines':
      return conversation.value?.subject ?? null
    case 'item':
      return { kind: 'item', itemKey: panel.itemKey }
  }
})

/** Where the Agent tab shows it: an item's chat with the item, any other once it has started. */
const onAgentTab = computed((): AgentSelection | null => {
  if (props.panel.kind === 'item') return { kind: 'item', key: props.panel.itemKey }
  return conversation.value && { kind: 'question', id: conversation.value.id }
})

/** The panel names it above the messages. */
const item = computed(() => (props.panel.kind === 'item' ? itemOf(props.panel.prKey, props.panel.itemKey) : null))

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

const menu = computed((): DropdownMenuItem[][] => {
  const shown = conversation.value
  if (!shown) return []

  const session = sessionItems(terminalSession(shown.id))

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

        <UDropdownMenu v-if="conversation" :items="menu" :content="{ align: 'end' }">
          <AppTooltip text="More">
            <UButton icon="i-lucide-ellipsis" size="sm" variant="ghost" color="neutral" aria-label="More" />
          </AppTooltip>
        </UDropdownMenu>
        <AppTooltip v-if="onAgentTab" text="Open on the Agent tab">
          <UButton
            icon="i-lucide-maximize-2"
            size="sm"
            variant="ghost"
            color="neutral"
            aria-label="Open on the Agent tab"
            @click="openOnAgentTab(panel.prKey, onAgentTab)"
          />
        </AppTooltip>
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
        <div v-if="item" class="flex gap-2 text-sm">
          <UIcon :name="AGENT_ICON" class="mt-0.5 size-4 shrink-0 text-muted" />
          <span class="min-w-0 text-toned select-text">{{ item.title }}</span>
        </div>
      </AgentConversation>
    </aside>
  </div>
</template>
