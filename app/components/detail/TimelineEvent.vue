<script setup lang="ts">
import { inlineCommentsLabel, pushLabel, type TimelineItem } from '@core/domain/threadTimeline'
import { shortAgo } from '@core/domain/preview'

/** A line in a thread's timeline that isn't a message: pushes, or comments left on the code. */
const props = defineProps<{
  item: Exclude<TimelineItem, { kind: 'message' }>
  prKey: string
  now: number
}>()

const actor = computed(() => (props.item.kind === 'inline' ? (props.item.actor ?? 'ghost') : props.item.actor))

// Inline comments open in a popover, so only their count is text of its own.
const inline = computed(() =>
  props.item.kind === 'inline'
    ? { label: inlineCommentsLabel(props.item.count), reviewIds: props.item.reviewIds }
    : null,
)
const pushes = computed(() => (props.item.kind === 'pushes' ? pushLabel(props.item) : ''))

// A push's time is only an estimate when GitHub gave just the commit's date.
const approximate = computed(() => props.item.kind === 'pushes' && props.item.approx)

const ago = computed(() => `${approximate.value ? '~' : ''}${shortAgo(props.item.at, props.now)}`)

const title = computed(() =>
  approximate.value ? 'Time is the commit date, not when it was pushed' : new Date(props.item.at).toLocaleString(),
)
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
      <template v-if="inline">
        left
        <DetailInlineCommentsPopover :pr-key="prKey" :review-ids="inline.reviewIds">
          <span class="text-default underline decoration-dotted underline-offset-3">{{ inline.label }}</span>
        </DetailInlineCommentsPopover>
      </template>
      <template v-else> {{ pushes }}</template>
      <span> · </span>
      <span :title="title">{{ ago }}</span>
    </span>
  </div>
</template>
