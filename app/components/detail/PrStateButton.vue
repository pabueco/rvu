<script setup lang="ts">
import { CHANGEABLE_PR_STATES, PR_STATE_LABELS, type ChangeablePrState } from '@core/domain/prStatus'
import { PR_STATE_BADGES } from '~/prStateBadges'

const props = defineProps<{ state: ChangeablePrState }>()

const { setPrState } = usePrCommands()

const changing = ref(false)

async function change(target: ChangeablePrState) {
  changing.value = true
  await setPrState(target)
  changing.value = false
}

const menu = computed(() => [
  CHANGEABLE_PR_STATES.map(target => ({
    label: PR_STATE_LABELS[target],
    icon: PR_STATE_BADGES[target].icon,
    ui: { itemLeadingIcon: PR_STATE_BADGES[target].text },
    type: 'checkbox' as const,
    checked: target === props.state,
    onSelect: () => change(target),
  })),
])
</script>

<template>
  <UDropdownMenu :items="menu" :content="{ align: 'start' }" :disabled="changing">
    <AppTooltip text="Change PR state">
      <UButton
        size="sm"
        variant="soft"
        trailing-icon="i-lucide-chevron-down"
        :icon="PR_STATE_BADGES[state].icon"
        :color="PR_STATE_BADGES[state].color"
        :label="PR_STATE_LABELS[state]"
        :loading="changing"
        class="shrink-0"
      />
    </AppTooltip>
  </UDropdownMenu>
</template>
