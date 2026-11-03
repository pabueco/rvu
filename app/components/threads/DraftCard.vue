<script setup lang="ts">
import { previewOf } from '@core/domain/preview'
import type { Draft } from '@core/drafts/drafts'

const props = defineProps<{
  draft: Draft
  /** For a card outside a PR's group, which can't otherwise say which PR it's on. */
  showPr?: boolean
}>()

const { send, discard } = useDrafts()
const { snapshots, threads, openThread } = useWorkspace()

const view = computed(() => threads.value.find(t => t.thread.key === props.draft.threadKey) ?? null)
const pr = computed(() => snapshots.value.get(props.draft.prKey)?.pr ?? null)

const where = computed(() => {
  const thread = view.value?.thread
  if (!thread) return 'thread'
  if (thread.kind === 'main') return 'main thread'
  if (thread.kind === 'review_summary') return 'review'
  return thread.path?.split('/').pop() ?? 'thread'
})

const heading = computed(() => {
  if (!props.showPr) return where.value
  return `${pr.value ? `#${pr.value.number}` : props.draft.prKey} · ${where.value}`
})

const statusLabel = {
  held: 'Draft',
  queued: 'After next push',
  sending: 'Sending…',
  failed: 'Failed',
}
const statusColor = { held: 'neutral', queued: 'primary', sending: 'primary', failed: 'error' } as const
</script>

<template>
  <div class="rounded-md px-2.5 py-2 hover:bg-elevated space-y-1">
    <button type="button" class="block w-full text-left" @click="view && openThread(view)">
      <span class="flex items-center gap-1.5 text-xs">
        <span class="truncate font-medium text-default">{{ heading }}</span>
        <span v-if="showPr && pr && pr.status !== 'open'" class="shrink-0 text-warning">(closed)</span>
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
</template>
