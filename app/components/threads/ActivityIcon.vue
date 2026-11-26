<script setup lang="ts">
import type { ActivityKind } from '@core/domain/threadActivity'
import { REVIEW_BADGES, type Badge } from '~/lib/badges'

defineProps<{ kind: ActivityKind }>()

const ICONS: Record<ActivityKind, Pick<Badge, 'icon' | 'text'>> = {
  review_requested: { icon: 'i-lucide-eye', text: 'text-muted' },
  // As a PR's approval in the sidebar.
  approved: REVIEW_BADGES.approved,
  changes_requested: REVIEW_BADGES.changes_requested,
  reviewed: { icon: 'i-lucide-message-square-text', text: 'text-muted' },
  code_changed: { icon: 'i-lucide-git-commit-horizontal', text: 'text-muted' },
  // Sent: the next move is someone else's.
  own: { icon: 'i-lucide-send-horizontal', text: 'text-muted' },
  mention: { icon: 'i-lucide-at-sign', text: 'text-primary' },
  reply: { icon: 'i-lucide-message-square-reply', text: 'text-muted' },
  comment: { icon: 'i-lucide-message-square', text: 'text-muted' },
  opened: { icon: 'i-lucide-git-pull-request', text: 'text-muted' },
  none: { icon: 'i-lucide-message-square', text: 'text-muted' },
}
</script>

<template>
  <!-- The text next to it says the same, so this is decoration to a screen reader. -->
  <UIcon :name="ICONS[kind].icon" class="size-4 shrink-0" :class="ICONS[kind].text" aria-hidden="true" />
</template>
