<script setup lang="ts">
import { inlineCommentsLabel, pushLabel, type TimelineItem } from '@core/domain/threadTimeline'
import { agoLabel } from '@core/domain/preview'
import type { StepVerdict } from '@core/domain/changeUnderThread'
import { ADDRESSED_BADGE } from '~/lib/badges'

/** A line in a thread's timeline that isn't a message: pushes, or comments left on the code. */
const props = defineProps<{
  item: Exclude<TimelineItem, { kind: 'message' }>
  prKey: string
  now: number
  /** What this push did under the thread's lines, when it's a code thread's. */
  change?: StepVerdict
  /** The thread's file, for the code a change shows. */
  path?: string | null
}>()

const actor = computed(() => (props.item.kind === 'inline' ? (props.item.actor ?? 'ghost') : props.item.actor))

// Inline comments open in a popover, so only their count is text of its own.
const inline = computed(() =>
  props.item.kind === 'inline'
    ? { label: inlineCommentsLabel(props.item.count), reviewIds: props.item.reviewIds }
    : null,
)
// What the actor did: left the inline comments, or pushed.
const verb = computed(() => (props.item.kind === 'pushes' ? pushLabel(props.item) : 'left'))

// A push's time is only an estimate when GitHub gave just the commit's date.
const approximate = computed(() => props.item.kind === 'pushes' && props.item.approx)

const ago = computed(() => agoLabel(props.item.at, props.now, approximate.value))

const title = computed(() =>
  approximate.value ? 'Time is the commit date, not when it was pushed' : new Date(props.item.at).toLocaleString(),
)

// A push says whether it changed the code under the comment. Without a clear answer it says nothing.
const verdict = computed(() => {
  switch (props.change?.kind) {
    case 'changed':
      return { label: 'changed the code here', class: ADDRESSED_BADGE.text }
    case 'unchanged':
      return { label: 'didn’t change the code here', class: 'text-dimmed' }
    case 'restacked':
      return { label: 'only restacked', class: 'text-dimmed' }
    default:
      return null
  }
})

const changedHunk = computed(() => (props.change?.kind === 'changed' ? props.change.hunk : null))

// A failed compare leaves the marker as it is, with the reason on hover.
const timeTitle = computed(() => (props.change?.kind === 'unavailable' ? props.change.reason : title.value))
</script>

<template>
  <div
    data-event
    class="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-1.5 ps-(--card-inset) text-xs text-muted"
    role="note"
  >
    <!-- Positioned, so it paints over the thread's line and cuts it, as the avatars do. -->
    <span class="relative flex h-4 justify-center bg-default">
      <UIcon
        :name="item.kind === 'inline' ? 'i-lucide-message-square' : 'i-lucide-git-commit-horizontal'"
        class="size-3.5 self-center"
      />
    </span>
    <span :title="inline ? undefined : title">
      <span v-if="actor" class="font-medium text-toned">{{ actor }}</span>
      {{ verb }}
      <DetailInlineCommentsPopover v-if="inline" :pr-key="prKey" :review-ids="inline.reviewIds">
        <span class="text-default underline decoration-dotted underline-offset-3">{{ inline.label }}</span>
      </DetailInlineCommentsPopover>
      <span> · </span>
      <span :title="timeTitle">{{ ago }}</span>
      <template v-if="verdict">
        <span> · </span>
        <span :class="verdict.class">{{ verdict.label }}</span>
      </template>
    </span>
    <DetailDiffHunk
      v-if="changedHunk"
      class="col-start-2 mt-1.5"
      :hunk="changedHunk"
      :path="path ?? null"
      :range="null"
      fold="start"
    />
  </div>
</template>
