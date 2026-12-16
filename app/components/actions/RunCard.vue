<script setup lang="ts">
import { isRunning, type ActionRun } from '@core/actions/run'
import { runCard, STATUS_LABELS } from '@core/views/runList'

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

const { cancel, dismiss, markRead, markUnread, cancelling, states, hasNews } = useActionRuns()
const { runAgain, canRunAgain } = usePrActions()
const copy = useCopy()

const card = computed(() => runCard(props.run, states.value.get(props.run.id), hasNews(props.run), props.now))
const isCancelling = computed(() => cancelling.value.has(props.run.id))
const nameClass = computed(() => (card.value.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'))

const menu = computed(() => [
  ...(canRunAgain(props.run)
    ? [[{ label: 'Run again', icon: 'i-lucide-rotate-cw', onSelect: () => void runAgain(props.run) }]]
    : []),
  [
    card.value.unread
      ? { label: 'Mark as read', icon: 'i-lucide-mail-open', onSelect: () => void markRead(props.run) }
      : {
          label: 'Mark as unread',
          icon: 'i-lucide-mail',
          disabled: isRunning(props.run),
          onSelect: () => void markUnread(props.run),
        },
    {
      label: 'Copy command',
      icon: 'i-lucide-copy',
      onSelect: () => void copy(props.run.command, 'command', { showText: false }),
    },
  ],
  ...(props.inFolder
    ? []
    : [
        [
          {
            label: 'Dismiss',
            icon: 'i-lucide-x',
            disabled: isRunning(props.run),
            onSelect: () => void dismiss(props.run),
          },
        ],
      ]),
])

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
            class="shrink-0 text-primary"
            :title="card.message ?? undefined"
          >
            {{ STATUS_LABELS.needs_you }}
          </span>
          <span v-else-if="card.detail" class="shrink-0 text-error">{{ card.detail }}</span>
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
