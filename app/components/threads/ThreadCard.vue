<script setup lang="ts">
import { previewOf, shortAgo } from '@core/domain/preview'
import type { ThreadView } from '@core/domain/threadView'
import type { DraftStatus } from '@core/drafts/drafts'

const props = defineProps<{
  view: ThreadView
  showPr: boolean
  now: number
  dimmed?: boolean
  draft?: DraftStatus
  /** For a card outside the state sections, which can't otherwise say its state. */
  showState?: boolean
}>()
const { selectedThreadKey, openThread } = useWorkspace()

const selected = computed(() => selectedThreadKey.value === props.view.thread.key)

// Keyboard navigation can land outside the visible part of the list.
const element = ref<HTMLElement | null>(null)
watch(selected, (isSelected) => {
  if (isSelected) element.value?.scrollIntoView({ block: 'nearest' })
})

const where = computed(() => {
  const { thread } = props.view
  switch (thread.kind) {
    case 'main': return 'main thread'
    case 'review_request': return 'review requested'
    case 'review_summary': return ''
    case 'code': {
      const file = thread.path?.split('/').pop() ?? 'file'
      const line = thread.lineRange?.end
      return line ? `${file}:${line}` : file
    }
    default: return ''
  }
})

// A bot's review isn't a message, but it's still what the card is about.
const shown = computed(() => props.view.lastMessage ?? props.view.review)

const who = computed(() => {
  const actor = shown.value?.actor ?? props.view.pr.author
  return actor ? `@${actor.login}` : ''
})

const heading = computed(() => [
  props.showPr ? `#${props.view.pr.number}` : '',
  where.value,
  who.value,
].filter(Boolean).join(' · '))

const preview = computed(() => {
  if (props.view.thread.kind === 'review_request') return props.view.pr.title
  return previewOf(shown.value?.body) || (props.view.review ? 'No comment' : 'No messages yet')
})

const time = computed(() => {
  const at = shown.value?.at ?? props.view.awaitingSince
  return at ? shortAgo(at, props.now) : ''
})
</script>

<template>
  <button
    ref="element"
    type="button"
    class="relative w-full rounded-md border px-2.5 py-2 text-left transition-colors"
    :class="[
      selected ? 'border-primary/60 bg-primary/10' : 'border-transparent hover:bg-elevated',
      dimmed ? 'opacity-60' : '',
    ]"
    :aria-current="selected ? 'true' : undefined"
    :title="view.reason"
    @click="openThread(view)"
  >
    <span class="flex items-center gap-1.5 text-xs">
      <span
        v-if="view.unread"
        class="size-1.5 shrink-0 rounded-full bg-primary"
        aria-label="Unread"
        role="img"
      />
      <span class="truncate" :class="view.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'">
        {{ heading }}
      </span>
      <ReviewBadge v-if="view.review?.reviewState" :state="view.review.reviewState" class="shrink-0" />
      <StateBadge v-if="showState && view.state !== 'quiet'" :state="view.state" class="shrink-0" />
      <span class="flex-1" />
      <UIcon
        v-if="draft"
        :name="draft === 'queued' ? 'i-lucide-clock' : draft === 'failed' ? 'i-lucide-triangle-alert' : 'i-lucide-pencil'"
        class="size-3 shrink-0"
        :class="draft === 'failed' ? 'text-error' : 'text-primary'"
        :aria-label="draft === 'queued' ? 'Queued until next push' : draft === 'failed' ? 'Draft failed to send' : 'Has a draft'"
      />
      <UIcon v-if="view.thread.isOutdated" name="i-lucide-history" class="size-3 shrink-0 text-dimmed" aria-label="Outdated" />
      <span class="shrink-0 text-dimmed tabular-nums">{{ time }}</span>
    </span>
    <span class="mt-0.5 block truncate text-[13px] text-muted">{{ preview }}</span>
  </button>
</template>
