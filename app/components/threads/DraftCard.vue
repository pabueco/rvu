<script setup lang="ts">
import { previewOf } from '@core/domain/preview'
import type { Draft } from '@core/drafts/drafts'

const props = defineProps<{
  draft: Draft
  /** For a card outside a PR's group, which can't otherwise say which PR it's on. */
  withTitle?: boolean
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

const preview = computed(() => previewOf(props.draft.body))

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
      <template v-if="withTitle">
        <ThreadsPrTitleRow v-if="pr" :pr="pr">
          <span v-if="pr.status !== 'open'" class="shrink-0 text-xs text-warning">(closed)</span>
        </ThreadsPrTitleRow>
        <span v-else class="block truncate text-[13px] leading-tight text-default">{{ draft.prKey }}</span>
      </template>

      <span class="flex items-center gap-1.5 text-xs" :class="{ 'mt-1': withTitle }">
        <UIcon name="i-lucide-pencil" class="size-3.5 shrink-0 text-dimmed" aria-hidden="true" />
        <span v-if="withTitle" class="truncate text-muted">
          {{ where }}: <span class="text-dimmed">{{ preview }}</span>
        </span>
        <span v-else class="truncate font-medium text-default">{{ where }}</span>
        <span class="flex-1" />
        <UBadge size="sm" variant="subtle" :color="statusColor[draft.status]" :label="statusLabel[draft.status]" class="shrink-0" />
      </span>

      <span v-if="!withTitle" class="mt-0.5 block truncate pl-5 text-[13px] text-muted">{{ preview }}</span>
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
