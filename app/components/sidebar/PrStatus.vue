<script setup lang="ts">
import { checksBreakdown, checksLabel, REVIEW_STATUS_LABELS, type ReviewStatus } from '@core/domain/prStatus'
import type { SidebarPr } from '@core/views/sidebar'

const props = defineProps<{ item: SidebarPr }>()

const REVIEW: Record<ReviewStatus, { icon: string, color: string }> = {
  approved: { icon: 'i-lucide-check', color: 'text-success' },
  changes_requested: { icon: 'i-lucide-file-diff', color: 'text-caution' },
  review_required: { icon: 'i-lucide-eye', color: 'text-warning' },
  review_requested: { icon: 'i-lucide-eye', color: 'text-dimmed' },
}

const reviewTitle = computed(() => {
  const reviewers = props.item.pr.reviewRequests.map(r => r.kind === 'user' ? `@${r.login}` : r.slug)
  return reviewers.length ? `Requested: ${reviewers.join(', ')}` : undefined
})

// Running and passing checks stay quiet, so a failure stands out.
const failing = computed(() => {
  const checks = props.item.pr.signals?.checks
  return checks?.state === 'failure' ? checks : null
})
</script>

<template>
  <span
    v-if="item.review"
    class="inline-flex items-center gap-0.5 whitespace-nowrap"
    :class="REVIEW[item.review].color"
    :title="reviewTitle"
  >
    <UIcon :name="REVIEW[item.review].icon" class="size-3 shrink-0" />
    {{ REVIEW_STATUS_LABELS[item.review] }}
  </span>
  <span
    v-if="failing"
    class="inline-flex items-center gap-0.5 whitespace-nowrap text-error"
    :title="checksBreakdown(failing)"
  >
    <UIcon name="i-lucide-circle-x" class="size-3 shrink-0" />
    {{ checksLabel(failing) }}
  </span>
  <span
    v-if="item.threads"
    class="inline-flex items-center gap-0.5 whitespace-nowrap tabular-nums"
    :title="`${item.threads.resolved} of ${item.threads.total} threads resolved`"
  >
    <UIcon name="i-lucide-message-square-check" class="size-3 shrink-0" />
    {{ item.threads.resolved }}/{{ item.threads.total }}
  </span>
</template>
