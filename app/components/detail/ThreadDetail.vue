<script setup lang="ts">
import { vscodeLink } from '@core/domain/editorLink'
import { STATE_LABELS } from '@core/domain/threadState'
import { buildThreadTimeline, pushLabel } from '@core/domain/threadTimeline'
import { shortAgo } from '@core/domain/preview'
import { openExternal } from '~/platform/tauri'

const { selectedThread, snapshots, checkouts } = useWorkspace()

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
  if (thread.kind === 'review_summary') return 'Review summary'
  if (thread.kind === 'review_request') return 'Review requested'
  const range = thread.lineRange
  if (!range?.end) return thread.path ?? ''
  const lines = range.start && range.start !== range.end ? `L${range.start}–${range.end}` : `L${range.end}`
  return `${thread.path} ${lines}`
})

const editorUrl = computed(() => {
  const view = selectedThread.value
  const checkout = view && checkouts.value[view.pr.repo]
  if (!view?.thread.path || !checkout) return null
  return vscodeLink(checkout, view.thread.path, view.thread.lineRange?.end)
})

const stateColor = computed(() => {
  switch (selectedThread.value?.state) {
    case 'needs_you': return 'primary' as const
    case 'addressed': return 'warning' as const
    case 'resolved': return 'success' as const
    default: return 'neutral' as const
  }
})

// A resolved thread starts folded, like on GitHub.
const showResolved = ref(false)
watch(() => selectedThread.value?.thread.key, () => { showResolved.value = false })
const folded = computed(() => selectedThread.value?.thread.isResolved && !showResolved.value)
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Thread detail">
    <div v-if="!selectedThread" class="flex-1 flex items-center justify-center text-sm text-muted">
      Select a thread.
    </div>

    <template v-else>
      <header class="px-4 py-2.5 border-b border-default space-y-1">
        <div class="flex items-center gap-2">
          <h2 class="flex-1 truncate text-sm font-semibold text-highlighted select-text" :title="selectedThread.pr.title">
            #{{ selectedThread.pr.number }} {{ selectedThread.pr.title }}
          </h2>
          <UButton
            v-if="editorUrl"
            icon="i-lucide-code"
            size="xs"
            variant="ghost"
            color="neutral"
            label="Open in editor"
            @click="openExternal(editorUrl!)"
          />
          <UButton
            icon="i-lucide-external-link"
            size="xs"
            variant="ghost"
            color="neutral"
            label="GitHub"
            title="Open on GitHub (o)"
            @click="openExternal(selectedThread!.thread.url)"
          />
        </div>
        <p class="truncate font-mono text-xs text-muted select-text" :title="location">
          {{ location }}
        </p>
        <p class="flex items-center gap-1.5 text-xs text-muted">
          <UBadge size="sm" variant="subtle" :color="stateColor" :label="STATE_LABELS[selectedThread.state]" />
          <span class="truncate" :title="selectedThread.reason">{{ selectedThread.reason }}</span>
        </p>
      </header>

      <div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-4" :class="{ 'opacity-70': selectedThread.thread.isResolved }">
        <div v-if="selectedThread.thread.diffHunk" class="space-y-1">
          <p v-if="selectedThread.thread.isOutdated" class="flex items-center gap-1 text-xs text-warning">
            <UIcon name="i-lucide-history" class="size-3.5" />
            Outdated: the code here has changed since this comment.
          </p>
          <DetailDiffHunk :hunk="selectedThread.thread.diffHunk" :range="selectedThread.thread.lineRange" />
        </div>

        <button
          v-if="folded"
          type="button"
          class="w-full rounded-md border border-default px-3 py-2 text-left text-xs text-muted hover:bg-elevated"
          :aria-expanded="false"
          @click="showResolved = true"
        >
          Resolved. Show {{ timeline.length }} {{ timeline.length === 1 ? 'item' : 'items' }}.
        </button>

        <template v-else>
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
        </template>
      </div>

      <DetailReplyBox :key="selectedThread.thread.key" :view="selectedThread" />
    </template>
  </section>
</template>
