<script setup lang="ts">
import { reviewLabel, reviewStatus, type ReviewStatus } from '@core/domain/prStatus'
import { reviewers } from '@core/domain/reviewers'
import type { PullSnapshot } from '@core/domain/types'
import { REVIEW_BADGES, type Badge } from '~/lib/badges'

// The review status, with who reviews on hover. For the PR's author it's a button that
// opens the picker, like the state beside it. One control, so a status is never
// contradicted by a picker beside it that only counts who hasn't reviewed yet.
const props = defineProps<{ snapshot: PullSnapshot; now: number; canRequest: boolean }>()

const { currentPr } = useWorkspace()
const { reviewBots } = usePreferences()
const commands = usePrCommands()

const BADGES = {
  approved: REVIEW_BADGES.approved,
  changes_requested: REVIEW_BADGES.changes_requested,
  review_required: { icon: 'i-lucide-eye', color: 'warning' },
  review_requested: { icon: 'i-lucide-eye', color: 'neutral' },
} as const satisfies Record<ReviewStatus, Pick<Badge, 'icon' | 'color'>>
const ONLY_COMMENTS = REVIEW_BADGES.commented
const NO_REVIEWERS = { icon: 'i-lucide-user', color: 'neutral', text: 'text-muted' } as const

const list = computed(() => reviewers(props.snapshot, reviewBots.value))
const status = computed(() => reviewStatus(props.snapshot, reviewBots.value))
const label = computed(() => reviewLabel(status.value, list.value.people))
const badge = computed(() => {
  if (!label.value) return { ...NO_REVIEWERS, label: 'No reviewers' }
  const { icon, color } = status.value ? BADGES[status.value] : ONLY_COMMENTS
  return { icon, color, label: label.value, text: undefined }
})
</script>

<template>
  <ReviewerSelect
    v-if="canRequest && currentPr"
    v-slot="{ open }"
    :repo="currentPr.repo"
    :chosen="commands.requestedReviewers.value"
    :exclude="currentPr.author ? [currentPr.author.login] : []"
    @apply="commands.setReviewers"
  >
    <!-- A span, as the picker's trigger is the button. Focus, which it hands back as it closes, can't open the list. -->
    <DetailReviewersPopover :list="list" :now="now" :shut="open">
      <UButton
        as="span"
        size="sm"
        variant="soft"
        trailing-icon="i-lucide-chevron-down"
        :icon="badge.icon"
        :color="badge.color"
        :label="badge.label"
        :class="badge.text"
      />
    </DetailReviewersPopover>
  </ReviewerSelect>
  <DetailReviewersPopover v-else :list="list" :now="now">
    <!-- As tall as the buttons beside it, which are a size up from a badge with the same text. -->
    <UBadge
      variant="soft"
      :icon="badge.icon"
      :color="badge.color"
      :label="badge.label"
      :class="['shrink-0 gap-1.5 px-2.5 py-1.5', badge.text]"
    />
  </DetailReviewersPopover>
</template>
