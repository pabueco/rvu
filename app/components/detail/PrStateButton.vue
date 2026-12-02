<script setup lang="ts">
import { CHANGEABLE_PR_STATES, PR_STATE_LABELS, type ChangeablePrState } from '@core/domain/prStatus'
import { PR_STATE_BADGES } from '~/lib/badges'

const props = defineProps<{ state: ChangeablePrState }>()

const { setPrState } = usePrCommands()

const menu = computed(() => [
  CHANGEABLE_PR_STATES.map(target => ({
    label: PR_STATE_LABELS[target],
    icon: PR_STATE_BADGES[target].icon,
    ui: { itemLeadingIcon: PR_STATE_BADGES[target].text },
    type: 'checkbox' as const,
    checked: target === props.state,
    onSelect: () => setPrState(target),
  })),
])
</script>

<template>
  <UDropdownMenu :items="menu" :content="{ align: 'start' }">
    <AppTooltip text="Change PR state">
      <UButton
        size="sm"
        variant="soft"
        trailing-icon="i-lucide-chevron-down"
        :icon="PR_STATE_BADGES[state].icon"
        :color="PR_STATE_BADGES[state].color"
        :label="PR_STATE_LABELS[state]"
        class="shrink-0"
      />
    </AppTooltip>
  </UDropdownMenu>
</template>
