<script setup lang="ts">
import { buildThreadTimeline, inlineCommentsLabel, pushLabel } from '@core/domain/threadTimeline'
import { shortAgo } from '@core/domain/preview'
import { canReplyIn } from '@core/domain/types'

const { selectedThread, selection, snapshots, currentPr, prLoad, openedAt, policy, replyPlacement } = useWorkspace()
const actions = usePrActions()

const PANE_PADDING = 16
const RESIZE_HANDLE = 'before:transition-colors hover:before:bg-primary/40 active:before:bg-primary/60'

// The description can't be answered or marked done, so it has no reply box at all.
const hasReplyBox = computed(() => selectedThread.value?.thread.kind !== 'description')

// With nothing to write, there'd be only a few buttons next to the thread.
const replyOnSide = computed(() =>
  replyPlacement.value === 'right' && selectedThread.value !== null && canReplyIn(selectedThread.value.thread))

const {
  el: replyPane, size: replyWidth, onMouseDown, onTouchStart, onDoubleClick,
} = useResizable('codecomms-reply', { side: 'right', unit: 'px', storage: 'local', defaultSize: 420, minSize: 320, maxSize: 900 })

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 60_000) })
onUnmounted(() => clearInterval(timer))

const snapshot = computed(() =>
  selectedThread.value ? snapshots.value.get(selectedThread.value.pr.key) ?? null : null)

const timeline = computed(() => {
  const view = selectedThread.value
  if (!view || !snapshot.value) return []
  if (view.thread.kind === 'review_request' || view.thread.kind === 'description') {
    const main = snapshot.value.threads.find(t => t.kind === 'main')
    return main ? buildThreadTimeline(snapshot.value, main, policy.value).filter(i => i.kind === 'message' && i.event.kind === 'description') : []
  }
  return buildThreadTimeline(snapshot.value, view.thread, policy.value)
})

const location = computed(() => {
  const thread = selectedThread.value?.thread
  if (!thread) return ''
  if (thread.kind === 'main') return 'Main conversation'
  if (thread.kind === 'review_summary') return 'Review'
  if (thread.kind === 'review_request') return 'Review requested'
  if (thread.kind === 'description') return 'Description'
  const range = thread.lineRange
  if (!range?.end) return thread.path ?? ''
  const lines = range.start && range.start !== range.end ? `L${range.start}–${range.end}` : `L${range.end}`
  return `${thread.path} ${lines}`
})

const scroller = ref<HTMLElement | null>(null)
/**
 * Images load late and push the message down, and a draft's editor grows and shrinks
 * the pane, so this stays on the message until the viewer takes over.
 */
let following = false

function openedMessage() {
  const id = openedAt.value.messageId
  return id ? scroller.value?.querySelector(`[data-message-id="${CSS.escape(id)}"]`) ?? null : null
}

function scrollToOpened() {
  const pane = scroller.value
  if (!pane) return
  const target = openedMessage()
  // Not `scrollIntoView`, which can also move the page behind the pane.
  pane.scrollTop = target
    ? pane.scrollTop + target.getBoundingClientRect().top - pane.getBoundingClientRect().top - PANE_PADDING
    : 0
}

/** Removing the class first, with a layout between, restarts it on a thread opened again. */
function highlightOpened() {
  scroller.value?.querySelector('.message-highlight')?.classList.remove('message-highlight')
  const target = openedMessage()
  if (!target) return
  void target.getBoundingClientRect()
  target.classList.add('message-highlight')
  target.addEventListener('animationend', () => target.classList.remove('message-highlight'), { once: true })
}

watch(openedAt, () => {
  following = true
  scrollToOpened()
  highlightOpened()
}, { flush: 'post', immediate: true })

const paneSize = new ResizeObserver(() => following && scrollToOpened())
watch(scroller, (pane, previous) => {
  if (previous) paneSize.unobserve(previous)
  if (pane) paneSize.observe(pane)
})
onUnmounted(() => paneSize.disconnect())

const emptyMessage = computed(() => {
  const pr = currentPr.value
  if (pr?.status === 'closed') return pr.merged ? 'This PR was merged.' : 'This PR was closed.'
  if (selection.value.kind === 'pr' && prLoad.value[selection.value.prKey] === 'loading') return 'Loading…'
  return 'Select a thread.'
})
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Thread detail">
    <DetailPrHeader v-if="selection.kind === 'folder' && selectedThread" />

    <div v-if="!selectedThread" class="flex-1 flex items-center justify-center text-sm text-muted">
      {{ emptyMessage }}
    </div>

    <template v-else>
      <div class="flex items-center gap-2 px-4 py-1.5 border-b border-default">
        <AppTooltip v-if="selectedThread.thread.kind !== 'description'" :text="selectedThread.reason">
          <StateBadge :state="selectedThread.state" class="shrink-0" />
        </AppTooltip>
        <p class="flex-1 min-w-0 truncate font-mono text-xs text-muted select-text" :title="location">
          {{ location }}
        </p>
        <AppTooltip v-if="actions.editorUrl.value" shortcut="openInEditor" text="Open in editor">
          <UButton
            icon="i-lucide-code"
            size="xs"
            variant="ghost"
            color="neutral"
            label="Open in editor"
            class="shrink-0"
            @click="actions.openInEditor"
          />
        </AppTooltip>
        <AppTooltip shortcut="openThread" :text="`Open this thread on ${actions.hostName.value}`">
          <UButton
            icon="i-lucide-external-link"
            size="xs"
            variant="ghost"
            color="neutral"
            label="Open thread"
            class="shrink-0"
            @click="actions.openThread"
          />
        </AppTooltip>
      </div>

      <!-- Only the classes change between placements, so the editor isn't rebuilt and keeps its state. -->
      <div class="flex-1 min-h-0 flex" :class="replyOnSide ? 'flex-row' : 'flex-col'">
        <div
          ref="scroller"
          class="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 space-y-4"
          :class="{ 'opacity-70': selectedThread.thread.isResolved }"
          @load.capture="following && scrollToOpened()"
          @wheel.passive="following = false"
          @pointerdown="following = false"
        >
          <div v-if="selectedThread.thread.diffHunk" class="space-y-1">
            <p v-if="selectedThread.thread.isOutdated" class="flex items-center gap-1 text-xs text-warning">
              <UIcon name="i-lucide-history" class="size-3.5" />
              Outdated: the code here has changed since this comment.
            </p>
            <DetailDiffHunk :hunk="selectedThread.thread.diffHunk" :range="selectedThread.thread.lineRange" />
          </div>

          <template v-for="(item, index) in timeline" :key="item.key">
            <!-- The other items carry their own lines. -->
            <hr v-if="item.kind === 'message' && timeline[index - 1]?.kind === 'message'" class="border-default">
            <DetailMessageItem
              v-if="item.kind === 'message'"
              :data-message-id="item.event.id"
              :event="item.event"
              :view="selectedThread"
              :counted="item.counted"
              :now="now"
            />
            <div v-else-if="item.kind === 'inline'" class="flex items-center gap-2 text-xs text-dimmed" role="note">
              <span class="h-px flex-1 border-t border-dashed border-default" />
              <UIcon name="i-lucide-message-square" class="size-3.5" />
              <span :title="new Date(item.at).toLocaleString()">
                @{{ item.actor ?? 'ghost' }} left {{ inlineCommentsLabel(item.count) }} · {{ shortAgo(item.at, now) }}
              </span>
              <span class="h-px flex-1 border-t border-dashed border-default" />
            </div>
            <div v-else class="flex items-center gap-2 text-xs text-dimmed" role="note">
              <span class="h-px flex-1 border-t border-dashed border-default" />
              <UIcon name="i-lucide-git-commit-horizontal" class="size-3.5" />
              <span :title="item.approx ? 'Time is the commit date, not when it was pushed' : new Date(item.at).toLocaleString()">
                {{ item.actor ? `@${item.actor} ` : '' }}{{ pushLabel(item) }} · {{ item.approx ? '~' : '' }}{{ shortAgo(item.at, now) }}
              </span>
              <span class="h-px flex-1 border-t border-dashed border-default" />
            </div>
          </template>
          <p v-if="!timeline.length" class="text-sm text-muted">
            {{ selectedThread.thread.kind === 'main' ? 'No description or comments yet.' : 'No messages yet.' }}
          </p>
        </div>

        <UDashboardResizeHandle
          v-if="replyOnSide"
          :class="RESIZE_HANDLE"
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
          <DetailReplyBox :key="selectedThread.thread.key" :view="selectedThread" :side="replyOnSide" />
        </div>
      </div>
    </template>
  </section>
</template>
