<script setup lang="ts">
const props = defineProps<{ state: string }>()

// The same icons and colors as the review badge in the PR header.
const VERDICTS: Record<string, { label: string; icon: string; color: 'success' | 'caution' | 'neutral' }> = {
  APPROVED: { label: 'Approved', icon: 'i-lucide-circle-check', color: 'success' },
  CHANGES_REQUESTED: { label: 'Changes requested', icon: 'i-lucide-file-diff', color: 'caution' },
  COMMENTED: { label: 'Commented', icon: 'i-lucide-message-square', color: 'neutral' },
  DISMISSED: { label: 'Dismissed', icon: 'i-lucide-circle-slash', color: 'neutral' },
}

const verdict = computed(
  () => VERDICTS[props.state] ?? { label: 'Reviewed', icon: 'i-lucide-message-square', color: 'neutral' as const },
)
</script>

<template>
  <UBadge
    size="sm"
    variant="soft"
    :color="verdict.color"
    :icon="verdict.icon"
    :label="verdict.label"
    class="shrink-0"
  />
</template>
