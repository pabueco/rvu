<script setup lang="ts">
import type { Review } from '@core/agents/review'
import { reviewCard } from '@core/views/runList'

// A review in the Actions folder, laid out as a run. It's a link: its PR's Agent tab shows what it found.
const props = defineProps<{ review: Review; now: number }>()

const { openReview, stopReview } = useAgentReviews()
const { toCheckCount } = useAgentFindings()
const attempt = useAttempt()

const card = computed(() => reviewCard(props.review, toCheckCount(props.review.prKey), props.now))
const nameClass = computed(() => (card.value.unread ? 'font-semibold text-highlighted' : 'font-medium text-default'))
// Findings to check are what it found, not something that went wrong.
const detailClass = computed(() => (card.value.status === 'failed' ? 'text-error' : 'text-muted'))

const stop = () => void attempt(() => stopReview(props.review.prKey))
</script>

<template>
  <div class="flex items-center rounded-md border border-transparent transition-colors hover:bg-elevated/50">
    <button type="button" class="flex-1 min-w-0 px-2.5 py-1.5 text-left" @click="openReview(review.prKey, review.id)">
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
    <AppTooltip v-if="card.status === 'running'" text="Stop">
      <UButton
        icon="i-lucide-square"
        size="xs"
        variant="ghost"
        color="neutral"
        class="me-1 shrink-0"
        aria-label="Stop"
        @click="stop"
      />
    </AppTooltip>
  </div>
</template>
