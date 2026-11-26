<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import type { PendingReviewComment, ReviewVerdict } from '@core/domain/types'
import { REVIEW_VERDICTS } from '~/lib/badges'

/** Whether the main thread's reply is a comment or a review, and with which verdict. */
const props = defineProps<{
  view: ThreadView
  review: ReviewVerdict | null
  /** Comments already in the viewer's pending review, which go out with the review. */
  pendingComments: PendingReviewComment[]
}>()

const { setReview } = useDrafts()

const verdict = computed(() => REVIEW_VERDICTS.find(v => v.value === props.review) ?? null)
const verdictMenu = computed(() => [
  REVIEW_VERDICTS.map(option => ({
    label: option.label,
    icon: option.icon,
    ui: { itemLeadingIcon: option.color === 'neutral' ? undefined : option.text },
    type: 'checkbox' as const,
    checked: option.value === props.review,
    onSelect: () => setReview(props.view, option.value),
  })),
])
</script>

<template>
  <div class="flex items-center gap-1" role="tablist" aria-label="Comment or review">
    <UButton
      label="Comment"
      role="tab"
      color="neutral"
      :aria-selected="!review"
      :variant="review ? 'ghost' : 'soft'"
      @click="setReview(view, null)"
    />
    <UDropdownMenu :items="verdictMenu" :content="{ align: 'start' }">
      <AppTooltip shortcut="reviewComment" text="Review the PR">
        <UButton
          :label="verdict ? `Review · ${verdict.label}` : 'Review'"
          :icon="verdict?.icon"
          trailing-icon="i-lucide-chevron-down"
          role="tab"
          :aria-selected="Boolean(verdict)"
          :color="verdict?.color ?? 'neutral'"
          :variant="verdict ? 'soft' : 'ghost'"
        />
      </AppTooltip>
    </UDropdownMenu>
  </div>

  <template v-if="pendingComments.length">
    <span class="text-dimmed" aria-hidden="true">·</span>
    <DetailPendingComments :comments="pendingComments" />
  </template>
</template>
