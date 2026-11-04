<script setup lang="ts">
import type { ActivityKind } from '@core/domain/threadActivity'

defineProps<{ kind: ActivityKind }>()

const ICONS: Record<ActivityKind, { name: string, color: string }> = {
  review_requested: { name: 'i-lucide-eye', color: 'text-dimmed' },
  approved: { name: 'i-lucide-check', color: 'text-success' },
  changes_requested: { name: 'i-lucide-file-diff', color: 'text-caution' },
  reviewed: { name: 'i-lucide-message-square-text', color: 'text-dimmed' },
  code_changed: { name: 'i-lucide-git-commit-horizontal', color: 'text-dimmed' },
  own: { name: 'i-lucide-corner-down-right', color: 'text-dimmed' },
  mention: { name: 'i-lucide-at-sign', color: 'text-primary' },
  reply: { name: 'i-lucide-quote', color: 'text-dimmed' },
  comment: { name: 'i-lucide-message-square', color: 'text-dimmed' },
  opened: { name: 'i-lucide-git-pull-request', color: 'text-dimmed' },
  none: { name: 'i-lucide-message-square', color: 'text-dimmed' },
}
</script>

<template>
  <!-- The text next to it says the same, so this is decoration to a screen reader. -->
  <UIcon :name="ICONS[kind].name" class="size-3.5 shrink-0" :class="ICONS[kind].color" aria-hidden="true" />
</template>
