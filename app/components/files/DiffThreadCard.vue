<script setup lang="ts">
import { placeLabel } from '@core/domain/codeLocation'
import { previewOf } from '@core/domain/preview'
import { buildThreadTimeline } from '@core/domain/threadTimeline'
import type { DiffThread } from '@core/views/diffComments'
import { openExternal } from '~/platform/tauri'

const props = defineProps<{ thread: DiffThread; collapsed: boolean }>()
const emit = defineEmits<{ hover: [on: boolean]; focusLines: []; toggle: [] }>()

const { snapshots, policy } = useWorkspace()
const now = useNow(60_000)

/** The thread's messages, the viewer's pending ones included, without the pushes between them. */
const messages = computed(() => {
  const view = props.thread.view
  const snapshot = view && snapshots.value.get(view.pr.key)
  if (!view || !snapshot) return []
  return buildThreadTimeline(snapshot, view.thread, policy.value).flatMap(item =>
    item.kind === 'message' ? [item] : [],
  )
})

/** Who started it, how it starts, and how many answered. */
const summary = computed(() => {
  const first = messages.value[0]?.event ?? null
  const replies = Math.max(0, messages.value.length - 1)
  return {
    actor: first?.actor ?? props.thread.authors[0] ?? null,
    words: previewOf(first?.body ?? props.thread.pending?.body, 80),
    replies: replies === 1 ? '1 reply' : replies ? `${replies} replies` : '',
  }
})

/** Leaving for something inside the card, such as its editor, is still being on it. */
function onFocusOut(event: FocusEvent) {
  const card = event.currentTarget as HTMLElement
  if (!card.contains(event.relatedTarget as Node | null)) emit('hover', false)
}
</script>

<template>
  <UCard
    :ui="{ root: 'w-full overflow-visible', header: 'px-3 py-2 sm:px-3', body: 'p-0 sm:p-0' }"
    @mouseenter="emit('hover', true)"
    @mouseleave="emit('hover', false)"
    @focusin="emit('hover', true)"
    @focusout="onFocusOut"
  >
    <template #header>
      <div class="flex items-center gap-2">
        <AppTooltip :text="thread.place ? 'Show these lines' : 'The lines have changed since this comment'">
          <UButton
            :label="placeLabel(thread.place)"
            size="xs"
            variant="outline"
            :color="thread.needsYou ? 'warning' : 'neutral'"
            :disabled="!thread.place || thread.place.subject === 'file'"
            @click="emit('focusLines')"
          />
        </AppTooltip>
        <UBadge v-if="!thread.view" label="Pending" color="warning" variant="soft" />
        <UBadge v-else-if="thread.resolved" label="Resolved" color="neutral" variant="soft" />
        <button
          v-if="collapsed"
          type="button"
          class="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm"
          :aria-expanded="false"
          @click="emit('toggle')"
        >
          <DetailMessageAvatar :actor="summary.actor" small />
          <span class="shrink-0 font-medium text-toned">{{ summary.actor?.login ?? 'ghost' }}</span>
          <span class="min-w-0 truncate text-muted">{{ summary.words }}</span>
          <span v-if="summary.replies" class="shrink-0 text-dimmed">· {{ summary.replies }}</span>
        </button>
        <template v-else>
          <span class="flex-1" />
          <AppTooltip v-if="thread.view && (thread.resolved || !thread.place)" text="Collapse">
            <UButton
              icon="i-lucide-chevrons-down-up"
              size="xs"
              variant="ghost"
              color="neutral"
              aria-label="Collapse"
              :aria-expanded="true"
              @click="emit('toggle')"
            />
          </AppTooltip>
        </template>
      </div>
    </template>

    <template v-if="!collapsed">
      <template v-if="thread.view">
        <div class="thread-timeline thread-markdown space-y-3 p-3">
          <DetailMessageItem
            v-for="item in messages"
            :key="item.key"
            :data-message-id="item.event.id"
            :event="item.event"
            :view="thread.view"
            :counted="item.counted"
            :now="now"
          />
        </div>
        <DetailReplyBox :view="thread.view" in-diff />
      </template>
      <div v-else-if="thread.pending" class="space-y-2 p-3">
        <p class="text-sm whitespace-pre-wrap select-text">{{ thread.pending.body }}</p>
        <UButton
          label="Open on GitHub"
          icon="i-lucide-external-link"
          variant="ghost"
          color="neutral"
          class="-ms-2"
          @click="openExternal(thread.pending.url)"
        />
      </div>
    </template>
  </UCard>
</template>
