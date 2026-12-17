<script setup lang="ts">
import { isRunning, type ActionRun } from '@core/actions/run'
import { sessionOf } from '@core/actions/session'
import { runCard, STATUS_LABELS } from '@core/views/runList'
import type { ContextMenuItem } from '@nuxt/ui'
import { AGENT_ICON, CONTINUE_ICON, RUN_STATUS_BADGES } from '~/lib/badges'

const props = defineProps<{
  run: ActionRun
  now: number
  selected: boolean
  /**
   * The folder lists every run, so it has no dismissing, which only hides one from
   * the panel. It also takes the terminal away, which the folder may be showing.
   */
  inFolder?: boolean
}>()
defineEmits<{ select: [] }>()

const { cancel, dismiss, markRead, markUnread, cancelling, states, hasNews, reportOf } = useActionRuns()
const { runAgain, canRunAgain } = usePrActions()
const { copySessionCommand, continueSession } = useSessionActions()
const { agents } = usePreferences()
const copy = useCopy()

const report = computed(() => reportOf(props.run))
const card = computed(() =>
  runCard(props.run, states.value.get(props.run.id), report.value, hasNews(props.run), props.now),
)
const isCancelling = computed(() => cancelling.value.has(props.run.id))
const nameClass = computed(() => (card.value.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'))
const detailClass = computed(() => (card.value.status === 'failed' ? 'text-error' : 'text-muted'))

const menu = computed((): ContextMenuItem[][] => {
  const { run, inFolder } = props
  const session = sessionOf(run, agents.value)

  const goOn: ContextMenuItem[] = []
  if (report.value) {
    const { prKey, key } = report.value
    goOn.push({
      label: 'Open report',
      icon: AGENT_ICON,
      onSelect: () => openOnAgentTab(prKey, { kind: 'report', key }),
    })
  }
  if (session) {
    goOn.push({ label: 'Continue', icon: CONTINUE_ICON, onSelect: () => void continueSession(session) })
  }
  if (canRunAgain(run)) {
    goOn.push({ label: 'Run again', icon: 'i-lucide-rotate-cw', onSelect: () => void runAgain(run) })
  }

  const about: ContextMenuItem[] = [
    card.value.unread
      ? { label: 'Mark as read', icon: 'i-lucide-mail-open', onSelect: () => void markRead(run) }
      : {
          label: 'Mark as unread',
          icon: 'i-lucide-mail',
          disabled: isRunning(run),
          onSelect: () => void markUnread(run),
        },
  ]
  // An agent's command says nothing about the run, as what it got came in variables.
  if (!run.agent) {
    about.push({
      label: 'Copy command',
      icon: 'i-lucide-copy',
      onSelect: () => void copy(run.command, 'command', { showText: false }),
    })
  }
  if (session) {
    about.push({
      label: 'Copy session command',
      icon: 'i-lucide-terminal',
      onSelect: () => void copySessionCommand(session),
    })
  }

  const dismissing: ContextMenuItem[] = inFolder
    ? []
    : [{ label: 'Dismiss', icon: 'i-lucide-x', disabled: isRunning(run), onSelect: () => void dismiss(run) }]

  return [goOn, about, dismissing].filter(group => group.length > 0)
})

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)
</script>

<template>
  <UContextMenu :items="menu">
    <div
      ref="root"
      class="flex items-center rounded-md border border-transparent transition-colors"
      :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    >
      <button
        type="button"
        class="flex-1 min-w-0 px-2.5 py-1.5 text-left"
        :aria-current="selected ? 'true' : undefined"
        @click="$emit('select')"
      >
        <slot />
        <span class="flex items-center gap-1.5 text-sm">
          <ActionsRunStatusIcon :status="card.status" />
          <UnreadDot v-if="card.unread" />
          <span class="truncate" :class="nameClass">{{ card.name }}</span>
          <span v-if="isCancelling" class="shrink-0 text-muted">Cancelling…</span>
          <span
            v-else-if="card.status === 'needs_you'"
            class="shrink-0"
            :class="RUN_STATUS_BADGES.needs_you.text"
            :title="card.message ?? undefined"
          >
            {{ STATUS_LABELS.needs_you }}
          </span>
          <span v-else-if="card.detail" class="shrink-0" :class="detailClass">{{ card.detail }}</span>
          <span class="flex-1" />
          <span class="shrink-0 text-muted tabular-nums">{{ card.time }}</span>
        </span>
      </button>
      <AppTooltip v-if="isRunning(run)" text="Cancel">
        <UButton
          icon="i-lucide-square"
          size="xs"
          variant="ghost"
          color="neutral"
          class="me-1 shrink-0"
          aria-label="Cancel"
          :loading="isCancelling"
          @click="cancel(run)"
        />
      </AppTooltip>
      <AppTooltip v-else-if="!inFolder" text="Dismiss">
        <UButton
          icon="i-lucide-x"
          size="xs"
          variant="ghost"
          color="neutral"
          class="me-1 shrink-0"
          aria-label="Dismiss"
          @click="dismiss(run)"
        />
      </AppTooltip>
    </div>
  </UContextMenu>
</template>
