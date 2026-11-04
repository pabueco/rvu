<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { threadActivity } from '@core/domain/threadActivity'
import { inlineCommentsLabel } from '@core/domain/threadTimeline'
import type { ThreadView } from '@core/domain/threadView'
import type { DraftStatus } from '@core/drafts/drafts'

const props = defineProps<{
  view: ThreadView
  /** For a card outside a PR's own list, which can't otherwise say which PR it's on. */
  withTitle: boolean
  now: number
  dimmed?: boolean
  draft?: DraftStatus
  /** For a card outside the state sections, which can't otherwise say its state. */
  showState?: boolean
}>()
const { selectedThreadKey, selection, openThread, openInPrView, markRead, markUnread, viewer } = useWorkspace()

const selected = computed(() => selectedThreadKey.value === props.view.thread.key)

// Keyboard navigation can land outside the visible part of the list.
const element = ref<HTMLElement | null>(null)
watch(selected, (isSelected) => {
  if (isSelected) element.value?.scrollIntoView({ block: 'nearest' })
})

const activity = computed(() => threadActivity(props.view, viewer.value?.login ?? ''))
const time = computed(() => activity.value.at ? shortAgo(activity.value.at, props.now) : '')

// How big a review is decides when to do it, and there's no message to preview instead.
const reviewStats = computed(() => activity.value.kind === 'review_requested' ? props.view.pr.stats : null)

const inlineComments = computed(() => props.view.review?.inlineCommentCount ?? 0)

const menu = computed(() => [
  ...selection.value.kind === 'folder'
    ? [[{ label: 'Open in PR view', icon: 'i-lucide-git-pull-request', onSelect: () => void openInPrView(props.view) }]]
    : [],
  [props.view.unread
    ? { label: 'Mark as read', icon: 'i-lucide-mail-open', onSelect: () => void markRead(props.view) }
    : { label: 'Mark as unread', icon: 'i-lucide-mail', onSelect: () => void markUnread(props.view) },
  ],
])
</script>

<template>
  <UContextMenu :items="menu">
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
      <ThreadsPrTitleRow v-if="withTitle" :pr="view.pr" :unread="view.unread">
        <template #icon>
          <ThreadsActivityIcon :kind="activity.kind" />
        </template>
      </ThreadsPrTitleRow>

      <span class="flex items-center gap-1.5 text-xs" :class="{ 'mt-1 pl-5': withTitle }">
        <span v-if="withTitle" class="truncate text-muted">
          {{ activity.text }}<template v-if="activity.preview">: <span class="text-dimmed">{{ activity.preview }}</span></template>
        </span>
        <template v-else>
          <ThreadsActivityIcon :kind="activity.kind" />
          <span
            v-if="view.unread"
            class="size-1.5 shrink-0 rounded-full bg-primary"
            aria-label="Unread"
            role="img"
          />
          <span class="truncate" :class="view.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'">
            {{ activity.compactText }}
          </span>
          <StateBadge v-if="showState && view.state !== 'quiet'" :state="view.state" class="shrink-0" />
        </template>
        <template v-if="reviewStats">
          <span class="shrink-0 text-dimmed" aria-hidden="true">·</span>
          <PrStats :stats="reviewStats" class="shrink-0 text-muted" />
        </template>
        <template v-if="inlineComments">
          <span class="shrink-0 text-dimmed" aria-hidden="true">·</span>
          <span class="shrink-0 text-muted">{{ inlineCommentsLabel(inlineComments) }}</span>
        </template>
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

      <span v-if="!withTitle && activity.preview" class="mt-0.5 block truncate pl-5 text-[13px] text-muted">{{ activity.preview }}</span>
    </button>
  </UContextMenu>
</template>
