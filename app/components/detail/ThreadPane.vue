<script setup lang="ts">
import { RESTACK_REASON, restackOnly, stateReason } from '@core/domain/changeUnderThread'
import { linesInHunk } from '@core/domain/codeLocation'
import type { ThreadView } from '@core/domain/threadView'
import { buildThreadTimeline } from '@core/domain/threadTimeline'
import { sinceLineBefore } from '@core/views/conversationSince'
import { canReplyIn } from '@core/domain/types'
import { useFollowMessage } from './useFollowMessage'

const props = defineProps<{
  view: ThreadView
  /** The message to light up, a new one on every opening. */
  highlight?: { messageId: string } | null
}>()

const { snapshots, policy, openedAt, currentPr } = useWorkspace()
const { filter } = useConversationSince()
const { replyPlacement } = usePreferences()
const { panelOfThread } = useAgentQuestions()

const isDescription = computed(() => props.view.thread.kind === 'description')
const hasInspectionStrip = computed(() => isDescription.value || props.view.thread.kind === 'main')

// The description can't be answered or marked done, nor can a thread only the user sees, so they have no reply box at all.
const hasReplyBox = computed(() => !isDescription.value && props.view.state !== 'pending')

/** The agent's panel, when it's this thread's. */
const agentPanel = computed(() => panelOfThread(props.view.thread.key))

/**
 * With nothing to write, there'd be only a few buttons next to the thread. Beside the agent's panel
 * there's no room for three columns at the pane's usual widths, so the reply goes below the thread.
 */
const replyOnSide = computed(
  () => replyPlacement.value === 'right' && canReplyIn(props.view.thread) && agentPanel.value === null,
)

const {
  el: replyPane,
  size: replyWidth,
  onMouseDown,
  onTouchStart,
  onDoubleClick,
} = useResizable('rvu-reply', {
  side: 'right',
  unit: 'px',
  storage: 'local',
  defaultSize: 420,
  minSize: 320,
  maxSize: 900,
})

const now = useNow(60_000)

const snapshot = computed(() => snapshots.value.get(props.view.pr.key) ?? null)

const timeline = computed(() => {
  if (!snapshot.value) return []
  if (isDescription.value) {
    const main = snapshot.value.threads.find(t => t.kind === 'main')
    return main
      ? buildThreadTimeline(snapshot.value, main, policy.value).filter(
          i => i.kind === 'message' && i.event.kind === 'description',
        )
      : []
  }
  return buildThreadTimeline(snapshot.value, props.view.thread, policy.value)
})

/** Where what came since the starting point begins, on the PR on screen. */
const sinceLine = computed(() => {
  const since = filter.value
  if (!since || props.view.pr.key !== currentPr.value?.key) return null

  const before = sinceLineBefore(timeline.value, since.since, { inclusive: since.inclusive })
  return before === null ? null : { before, label: since.label }
})

const noMessages = computed(() =>
  props.view.thread.kind === 'main' ? 'No description or comments yet.' : 'No messages yet.',
)

const { verdicts } = useThreadChanges(() => props.view.thread)

// A restack outdates a thread without touching its code, which the verdicts of its pushes show.
const outdatedNote = computed(() => {
  if (!props.view.thread.isOutdated) return null

  return restackOnly(verdicts.value.values())
    ? RESTACK_REASON
    : 'Outdated: the code here has changed since this comment.'
})

const reason = computed(() => stateReason(props.view, verdicts.value.values()))

const scroller = ref<HTMLElement | null>(null)
const { onLoad, stopFollowing } = useFollowMessage(scroller, timeline, () => props.view.thread.key, openedAt)
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col min-w-0">
    <DetailThreadToolbar :view="view" :reason="reason" />

    <!-- The agent's panel goes beside the thread and its reply box. -->
    <div class="flex-1 min-h-0 flex">
      <!-- Only the classes change between placements, so the editor isn't rebuilt and keeps its state. -->
      <div class="flex-1 min-w-0 min-h-0 flex" :class="replyOnSide ? 'flex-row' : 'flex-col'">
        <div
          ref="scroller"
          tabindex="-1"
          data-arrow-scroll
          class="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 pb-16 space-y-4 outline-none"
          @load.capture="onLoad"
          @wheel.passive="stopFollowing()"
          @pointerdown="stopFollowing()"
        >
          <div v-if="view.thread.diffHunk" class="space-y-2">
            <CodeNote v-if="outdatedNote" icon="i-lucide-history" tone="warning">
              {{ outdatedNote }}
            </CodeNote>
            <DetailDiffHunk :hunk="view.thread.diffHunk" :path="view.thread.path" :range="linesInHunk(view.thread)" />
          </div>

          <AgentInspectionStrip v-if="hasInspectionStrip" :pr="view.pr" class="mx-auto max-w-(--content-max-width)" />

          <!-- One per thread, so writing on one PR doesn't carry over to the next. -->
          <DetailNewDescription
            v-if="view.thread.kind === 'main'"
            :key="view.thread.key"
            :view="view"
            class="mx-auto max-w-(--content-max-width)"
          />

          <!-- One per thread, as a message can be in two, and folding it in one shouldn't fold it in the other. -->
          <div v-if="timeline.length" :key="view.thread.key" class="thread-timeline">
            <template v-for="item in timeline" :key="item.key">
              <!-- Spaced as a marker is. -->
              <USeparator v-if="item.key === sinceLine?.before" :label="sinceLine.label" data-event />
              <DetailMessageItem
                v-if="item.kind === 'message'"
                card
                :data-message-id="item.event.id"
                :event="item.event"
                :view="view"
                :counted="item.counted"
                :now="now"
                :highlight="highlight"
              />
              <DetailTimelineEvent
                v-else
                :item="item"
                :pr-key="view.pr.key"
                :now="now"
                :change="verdicts.get(item.key)"
                :path="view.thread.path"
              />
            </template>
          </div>

          <p v-else class="text-sm text-muted">{{ noMessages }}</p>

          <AgentThreadLines :thread-key="view.thread.key" class="mx-auto max-w-(--content-max-width)" />
        </div>

        <UDashboardResizeHandle
          v-if="replyOnSide"
          @mousedown="onMouseDown"
          @touchstart="onTouchStart"
          @dblclick="onDoubleClick"
        />
        <div
          v-if="hasReplyBox"
          ref="replyPane"
          class="min-w-0 shrink-0"
          :class="{ 'w-(--width) max-w-[calc(100%-280px)]': replyOnSide }"
          :style="replyOnSide ? { '--width': `${replyWidth}px` } : undefined"
        >
          <!-- Below the thread, its border spans the pane while what's in it is centered with the cards. -->
          <DetailReplyBox
            :key="view.thread.key"
            :view="view"
            :side="replyOnSide"
            :class="{ '*:mx-auto *:w-full *:max-w-(--content-max-width)': !replyOnSide }"
          />
        </div>
      </div>

      <AgentSidePanel v-if="agentPanel" :panel="agentPanel" />
    </div>
  </div>
</template>

<style scoped>
/*
 * A thread hangs off one line down its avatars, with its pushes on the line between the
 * messages. An open message gets room on both sides, so it reads as one block, and the
 * lines that aren't messages sit closer together.
 */
.thread-timeline {
  position: relative;
  max-width: var(--content-max-width);
  margin-inline: auto;
  /* A card's border and padding. Rows that aren't cards are inset by it, so all avatars share the line. */
  --card-inset: calc(1px + 0.875rem);
}
/* Through the middle of the cards' 20px avatars. */
.thread-timeline::before {
  content: '';
  position: absolute;
  inset-block: 12px;
  left: calc(var(--card-inset) + 0.625rem - 0.5px);
  width: 1px;
  background-color: var(--ui-border-accented);
}
.thread-timeline > * + * {
  margin-top: 1.25rem;
}
.thread-timeline > :is([data-event], [data-collapsed]) + :is([data-event], [data-collapsed]) {
  margin-top: 0.75rem;
}
.thread-timeline > [data-collapsed] + [data-collapsed] {
  margin-top: 6px;
}
</style>
