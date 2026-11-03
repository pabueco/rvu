<script setup lang="ts">
import { buildThreadTimeline, pushLabel } from '@core/domain/threadTimeline'
import { shortAgo } from '@core/domain/preview'
import { shortcutHint } from '~/shortcuts'

const { selectedThread, selection, snapshots, currentPr, prLoad } = useWorkspace()
const actions = usePrActions()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 60_000) })
onUnmounted(() => clearInterval(timer))

const snapshot = computed(() =>
  selectedThread.value ? snapshots.value.get(selectedThread.value.pr.key) ?? null : null)

const timeline = computed(() => {
  const view = selectedThread.value
  if (!view || !snapshot.value) return []
  if (view.thread.kind === 'review_request') {
    const main = snapshot.value.threads.find(t => t.kind === 'main')
    return main ? buildThreadTimeline(snapshot.value, main).filter(i => i.kind === 'message' && i.event.kind === 'description') : []
  }
  return buildThreadTimeline(snapshot.value, view.thread)
})

const location = computed(() => {
  const thread = selectedThread.value?.thread
  if (!thread) return ''
  if (thread.kind === 'main') return 'Main conversation'
  if (thread.kind === 'review_summary') return 'Review'
  if (thread.kind === 'review_request') return 'Review requested'
  const range = thread.lineRange
  if (!range?.end) return thread.path ?? ''
  const lines = range.start && range.start !== range.end ? `L${range.start}–${range.end}` : `L${range.end}`
  return `${thread.path} ${lines}`
})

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
        <StateBadge :state="selectedThread.state" class="shrink-0" :title="selectedThread.reason" />
        <p class="flex-1 min-w-0 truncate font-mono text-xs text-muted select-text" :title="location">
          {{ location }}
        </p>
        <UButton
          v-if="actions.editorUrl.value"
          icon="i-lucide-code"
          size="xs"
          variant="ghost"
          color="neutral"
          label="Open in editor"
          :title="`Open in editor (${shortcutHint('openInEditor')})`"
          class="shrink-0"
          @click="actions.openInEditor"
        />
        <UButton
          icon="i-lucide-external-link"
          size="xs"
          variant="ghost"
          color="neutral"
          label="Open thread"
          :title="`Open this thread on ${actions.hostName.value} (${shortcutHint('openThread')})`"
          class="shrink-0"
          @click="actions.openThread"
        />
      </div>

      <div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-4" :class="{ 'opacity-70': selectedThread.thread.isResolved }">
        <div v-if="selectedThread.thread.diffHunk" class="space-y-1">
          <p v-if="selectedThread.thread.isOutdated" class="flex items-center gap-1 text-xs text-warning">
            <UIcon name="i-lucide-history" class="size-3.5" />
            Outdated: the code here has changed since this comment.
          </p>
          <DetailDiffHunk :hunk="selectedThread.thread.diffHunk" :range="selectedThread.thread.lineRange" />
        </div>

        <template v-for="item in timeline" :key="item.key">
          <DetailMessageItem
            v-if="item.kind === 'message'"
            :event="item.event"
            :counted="item.counted"
            :now="now"
          />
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

      <DetailReplyBox :key="selectedThread.thread.key" :view="selectedThread" />
    </template>
  </section>
</template>
