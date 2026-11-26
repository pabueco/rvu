<script setup lang="ts">
import type { ActivityKind } from '@core/domain/threadActivity'
import { REVIEW_BADGES } from '~/badges'

defineProps<{ kind: ActivityKind }>()

const ICONS: Record<ActivityKind, { name: string; color: string }> = {
  review_requested: { name: 'i-lucide-eye', color: 'text-muted' },
  // As a PR's approval in the sidebar.
  approved: { name: REVIEW_BADGES.approved.icon, color: REVIEW_BADGES.approved.text },
  changes_requested: { name: REVIEW_BADGES.changes_requested.icon, color: REVIEW_BADGES.changes_requested.text },
  reviewed: { name: 'i-lucide-message-square-text', color: 'text-muted' },
  code_changed: { name: 'i-lucide-git-commit-horizontal', color: 'text-muted' },
  // Sent: the next move is someone else's.
  own: { name: 'i-lucide-send-horizontal', color: 'text-muted' },
  mention: { name: 'i-lucide-at-sign', color: 'text-primary' },
  reply: { name: 'i-lucide-message-square-reply', color: 'text-muted' },
  comment: { name: 'i-lucide-message-square', color: 'text-muted' },
  opened: { name: 'i-lucide-git-pull-request', color: 'text-muted' },
  none: { name: 'i-lucide-message-square', color: 'text-muted' },
}
</script>

<template>
  <!-- The text next to it says the same, so this is decoration to a screen reader. -->
  <UIcon :name="ICONS[kind].name" class="size-4 shrink-0" :class="ICONS[kind].color" aria-hidden="true" />
</template>
