<script setup lang="ts">
import { previewOf } from '@core/domain/preview'
import type { Draft } from '@core/drafts/drafts'

const { drafts, send, discard } = useDrafts()
const { snapshots, threads, openThread } = useWorkspace()

const groups = computed(() => {
  const byPr = new Map<string, Draft[]>()
  const newestFirst = [...drafts.value.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  for (const draft of newestFirst) {
    if (!draft.body.trim()) continue
    const group = byPr.get(draft.prKey)
    if (group) group.push(draft)
    else byPr.set(draft.prKey, [draft])
  }
  return [...byPr.entries()].map(([prKey, items]) => ({
    prKey,
    pr: snapshots.value.get(prKey)?.pr ?? null,
    items,
  }))
})

function where(threadKey: string) {
  const view = threads.value.find(t => t.thread.key === threadKey)
  if (!view) return 'thread'
  if (view.thread.kind === 'main') return 'main thread'
  if (view.thread.kind === 'review_summary') return 'review'
  return view.thread.path?.split('/').pop() ?? 'thread'
}

function open(threadKey: string) {
  const view = threads.value.find(t => t.thread.key === threadKey)
  if (view) void openThread(view)
}

const statusLabel = {
  held: 'Draft',
  queued: 'After next push',
  sending: 'Sending…',
  failed: 'Failed',
}
const statusColor = { held: 'neutral', queued: 'primary', sending: 'primary', failed: 'error' } as const
</script>

<template>
  <div class="space-y-3">
    <div v-for="group in groups" :key="group.prKey" class="space-y-0.5">
      <h2 class="truncate px-1 text-xs font-medium text-muted">
        <template v-if="group.pr">
          #{{ group.pr.number }} {{ group.pr.title }}
          <span v-if="group.pr.status !== 'open'" class="text-warning">(closed)</span>
        </template>
        <template v-else>
          {{ group.prKey }}
        </template>
      </h2>

      <div
        v-for="draft in group.items"
        :key="draft.threadKey"
        class="rounded-md px-2.5 py-2 hover:bg-elevated space-y-1"
      >
        <button type="button" class="block w-full text-left" @click="open(draft.threadKey)">
          <span class="flex items-center gap-1.5 text-xs">
            <span class="truncate font-medium text-default">{{ where(draft.threadKey) }}</span>
            <span class="flex-1" />
            <UBadge size="sm" variant="subtle" :color="statusColor[draft.status]" :label="statusLabel[draft.status]" />
          </span>
          <span class="mt-0.5 block truncate text-[13px] text-muted">{{ previewOf(draft.body) }}</span>
        </button>
        <p v-if="draft.error" class="text-xs text-error select-text" role="alert">
          {{ draft.error }}
        </p>
        <div class="flex gap-1">
          <UButton label="Send now" size="xs" variant="soft" :disabled="draft.status === 'sending'" @click="send(draft)" />
          <UButton label="Discard" size="xs" variant="ghost" color="neutral" @click="discard(draft.threadKey)" />
        </div>
      </div>
    </div>
  </div>
</template>
