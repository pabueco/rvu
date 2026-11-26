<script setup lang="ts">
import { REVIEW_BADGES, type BadgeColor } from '~/lib/badges'

const props = defineProps<{ state: string }>()

// The same icons and colors as the review badge in the PR header.
const VERDICTS: Record<string, { label: string; icon: string; color: BadgeColor }> = {
  APPROVED: { label: 'Approved', ...REVIEW_BADGES.approved },
  CHANGES_REQUESTED: { label: 'Changes requested', ...REVIEW_BADGES.changes_requested },
  COMMENTED: { label: 'Commented', ...REVIEW_BADGES.commented },
  DISMISSED: { label: 'Dismissed', icon: 'i-lucide-circle-slash', color: 'neutral' },
}

const verdict = computed(() => VERDICTS[props.state] ?? { label: 'Reviewed', ...REVIEW_BADGES.commented })
</script>

<template>
  <UBadge variant="soft" :color="verdict.color" :icon="verdict.icon" :label="verdict.label" class="shrink-0" />
</template>
