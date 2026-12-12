<script setup lang="ts">
import type { Review } from '@core/agents/review'
import { reviewCard } from '@core/views/runList'

// A review in the Actions folder, laid out as a run. It's a link: its PR's Agent tab shows what it found.
const props = defineProps<{ review: Review; now: number }>()

const { openReview } = useAgentReviews()
const { toCheckCount } = useAgentFindings()

const card = computed(() => reviewCard(props.review, toCheckCount(props.review.prKey), props.now))
const nameClass = computed(() => (card.value.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'))
// Findings to check are what it found, not something that went wrong.
const detailClass = computed(() => (card.value.status === 'failed' ? 'text-error' : 'text-muted'))
</script>

<template>
  <button
    type="button"
    class="block w-full rounded-md border border-transparent px-2.5 py-1.5 text-left transition-colors hover:bg-elevated/50"
    @click="openReview(review.prKey)"
  >
    <slot />
    <span class="flex items-center gap-1.5 text-sm">
      <ActionsRunStatusIcon :status="card.status" />
      <UnreadDot v-if="card.unread" />
      <span class="truncate" :class="nameClass">{{ card.name }}</span>
      <span v-if="card.detail" class="shrink-0" :class="detailClass">{{ card.detail }}</span>
      <span class="flex-1" />
      <span class="shrink-0 text-muted tabular-nums">{{ card.time }}</span>
    </span>
  </button>
</template>
