<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { inlineCommentsLabel } from '@core/domain/threadTimeline'
import type { DraftStatus } from '@core/drafts/drafts'
import type { ThreadCardModel } from '@core/views/threadCard'

const DRAFT_ICONS = {
  held: { icon: 'i-lucide-pencil', label: 'Has a draft' },
  sending: { icon: 'i-lucide-pencil', label: 'Has a draft' },
  queued: { icon: 'i-lucide-clock', label: 'Queued until next push' },
  failed: { icon: 'i-lucide-triangle-alert', label: 'Draft failed to send' },
} as const satisfies Record<DraftStatus, { icon: string; label: string }>

// Only draws what it's given, so the app and the menu bar's panel show the same card.
const props = defineProps<{
  card: ThreadCardModel
  /** For a card outside a PR's own list, which can't otherwise say which PR it's on. */
  withTitle: boolean
  now: number
  selected?: boolean
  dimmed?: boolean
  /** For a card outside the state sections, which can't otherwise say its state. */
  showState?: boolean
  /** Done here, but not resolved on the host yet. */
  openOnHost?: boolean
  /** For a card under its PR's header, which already says how big the PR is. */
  hideReviewSize?: boolean
}>()

const draftIcon = computed(() => (props.card.draft ? DRAFT_ICONS[props.card.draft] : null))
</script>

<template>
  <!--
    Block, not a button's inline-block: WebKit puts an inline-block's baseline on the last
    line of the clamped preview, hidden lines included, which left a gap under each card.
  -->
  <button
    type="button"
    class="relative block w-full rounded-md border border-transparent px-2.5 py-1.5 text-left transition-colors"
    :class="[selected ? 'list-item-selected' : 'hover:bg-elevated/50', dimmed ? 'opacity-60' : '']"
    :aria-current="selected ? 'true' : undefined"
    :title="card.reason"
  >
    <ThreadsPrTitleRow v-if="withTitle" :title="card.title" :capitalize="card.capitalize" :unread="card.unread">
      <template #icon>
        <ThreadsActivityIcon :kind="card.kind" />
      </template>
      <!-- Beside the title, as a mail's date, so the line below keeps its room for what was said. -->
      <span class="flex-1" />
      <span v-if="card.at" class="shrink-0 text-sm text-muted tabular-nums">{{ shortAgo(card.at, now) }}</span>
    </ThreadsPrTitleRow>

    <span class="flex items-center gap-1.5" :class="withTitle ? 'mt-1 pl-5.5 text-sm' : 'text-base'">
      <span v-if="withTitle" class="truncate text-toned">
        <span>{{ card.text }}</span>
        <template v-if="card.preview">
          <span>: </span>
          <span class="text-muted">{{ card.preview }}</span>
        </template>
      </span>
      <template v-else>
        <ThreadsActivityIcon :kind="card.kind" />
        <UnreadDot v-if="card.unread" />
        <span class="truncate" :class="card.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'">
          {{ card.compactText }}
        </span>
        <StateBadge v-if="showState && card.state !== 'quiet'" :state="card.state" class="shrink-0" />
      </template>
      <template v-if="card.reviewStats && !hideReviewSize">
        <span class="shrink-0 text-sm text-dimmed" aria-hidden="true">·</span>
        <PrStats :stats="card.reviewStats" class="shrink-0 text-sm text-muted" />
      </template>
      <template v-if="card.inlineComments">
        <span class="shrink-0 text-sm text-dimmed" aria-hidden="true">·</span>
        <span class="shrink-0 text-sm text-muted">{{ inlineCommentsLabel(card.inlineComments) }}</span>
      </template>
      <span class="flex-1" />
      <UIcon
        v-if="draftIcon"
        :name="draftIcon.icon"
        class="size-3.5 shrink-0"
        :class="card.draft === 'failed' ? 'text-error' : 'text-primary'"
        :aria-label="draftIcon.label"
      />
      <UIcon
        v-if="card.inReview"
        name="i-lucide-list-checks"
        class="size-3.5 shrink-0 text-primary"
        aria-label="Reply pending in your review"
      />
      <UIcon
        v-if="openOnHost"
        name="i-lucide-circle-dashed"
        class="size-3.5 shrink-0 text-muted"
        aria-label="Still open on GitHub"
      />
      <UIcon v-if="card.outdated" name="i-lucide-history" class="size-3.5 shrink-0 text-muted" aria-label="Outdated" />
      <span v-if="card.at && !withTitle" class="shrink-0 text-sm text-muted tabular-nums">{{
        shortAgo(card.at, now)
      }}</span>
    </span>

    <span v-if="!withTitle && card.compactPreview" class="mt-0.5 line-clamp-2 pl-5.5 text-sm text-muted">{{
      card.compactPreview
    }}</span>
  </button>
</template>
