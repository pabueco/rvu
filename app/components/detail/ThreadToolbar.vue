<script setup lang="ts">
import { lineSpan } from '@core/domain/codeLocation'
import { threadForAgent } from '@core/domain/threadForAgent'
import type { ThreadView } from '@core/domain/threadView'
import { AGENT_ICON } from '~/lib/badges'
import { shortcutKeys } from '~/lib/shortcuts'

/** Above the open thread: its state, what it's on, and ways to open or copy it. */
const props = defineProps<{ view: ThreadView; reason: string }>()

const commands = usePrCommands()
const { openInPrView } = useWorkspace()
const copy = useCopy()
const { panel, openPanel } = useAgentQuestions()

const isDescription = computed(() => props.view.thread.kind === 'description')

/** What a thread that isn't on a file is about. */
const subject = computed(() => {
  const kind = props.view.thread.kind
  if (kind === 'main') return 'Main conversation'
  if (kind === 'review_summary') return 'Review'
  if (kind === 'description') return 'Description'
  return ''
})

/** Pressed while the thread's panel is open. */
const askingAgent = computed(() => panel.value?.kind === 'thread' && panel.value.threadKey === props.view.thread.key)

function askAgent() {
  openPanel({ kind: 'thread', prKey: props.view.pr.key, threadKey: props.view.thread.key })
}

const place = useStackPlace(() => props.view.pr.key)

const lines = computed(() => lineSpan(props.view.thread.lineRange))

const menu = computed(() => {
  const copyForAgent = {
    label: 'Copy for agent',
    icon: 'i-lucide-bot',
    shortcut: 'copyForAgent' as const,
    onSelect: () => void copy(threadForAgent(props.view), 'thread for an agent', { showText: false }),
  }
  const forAgent = props.view.thread.kind === 'code' ? [copyForAgent] : []

  return [
    [
      ...forAgent,
      { label: 'Copy path', icon: 'i-lucide-copy', onSelect: commands.copyPlainPath },
      { label: 'Copy link to thread', icon: 'i-lucide-link', onSelect: () => void commands.copyThreadLink() },
    ],
  ]
})
</script>

<template>
  <!-- As the pane narrows, the buttons lose their labels, so the path keeps room. -->
  <div class="@container flex items-center gap-2 px-4 py-1.5 border-b border-default">
    <AppTooltip v-if="!isDescription" :text="reason">
      <StateBadge :state="view.state" class="shrink-0" />
    </AppTooltip>

    <StackPlace v-if="place !== null" openable :place="place" :pr="view.pr" @open="openInPrView(view)" />

    <div class="flex-1 min-w-0 flex">
      <CodePath v-if="view.thread.path" :path="view.thread.path" :lines="lines" @copy="commands.copyPath" />
      <p v-else class="truncate text-sm font-medium text-toned">
        {{ subject }}
      </p>
    </div>

    <!-- The description has no reply box, which an answer would go into. -->
    <AppTooltip v-if="!isDescription" text="Ask agent">
      <UButton
        :icon="AGENT_ICON"
        :variant="askingAgent ? 'soft' : 'ghost'"
        color="neutral"
        label="Ask agent"
        aria-label="Ask agent"
        class="shrink-0"
        :ui="{ label: '@max-[620px]:hidden' }"
        @click="askAgent"
      />
    </AppTooltip>

    <AppTooltip v-if="commands.canOpenInEditor.value" shortcut="openInEditor" text="Open in editor">
      <UButton
        icon="i-lucide-code"
        variant="ghost"
        color="neutral"
        label="Open in editor"
        aria-label="Open in editor"
        class="shrink-0"
        :ui="{ label: '@max-[560px]:hidden' }"
        @click="commands.openInEditor"
      />
    </AppTooltip>

    <AppTooltip shortcut="openThread" :text="`Open this thread on ${commands.hostName.value}`">
      <UButton
        icon="i-lucide-external-link"
        variant="ghost"
        color="neutral"
        label="Open thread"
        aria-label="Open thread"
        class="shrink-0"
        :ui="{ label: '@max-[440px]:hidden' }"
        @click="commands.openThread"
      />
    </AppTooltip>

    <UDropdownMenu v-if="view.thread.path" :items="menu" :content="{ align: 'end' }">
      <AppTooltip text="More">
        <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" aria-label="More" class="shrink-0" />
      </AppTooltip>
      <template #item-trailing="{ item }">
        <ShortcutKeys v-if="'shortcut' in item" :keys="shortcutKeys(item.shortcut)" class="ms-4" />
      </template>
    </UDropdownMenu>
  </div>
</template>
