<script setup lang="ts">
const props = defineProps<{ state: string }>()

const VERDICTS: Record<string, { label: string, color: 'success' | 'error' | 'neutral' }> = {
  APPROVED: { label: 'Approved', color: 'success' },
  CHANGES_REQUESTED: { label: 'Changes requested', color: 'error' },
  COMMENTED: { label: 'Commented', color: 'neutral' },
  DISMISSED: { label: 'Dismissed', color: 'neutral' },
}

const verdict = computed(() => VERDICTS[props.state] ?? { label: 'Reviewed', color: 'neutral' as const })
</script>

<template>
  <UBadge size="sm" variant="subtle" :color="verdict.color" :label="verdict.label" />
</template>
