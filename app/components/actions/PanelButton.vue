<script setup lang="ts">
import { isBusy } from '@core/actions/runState'

// Opens the run panel from the bar on top of a PR, which has it closed until then.
const { states, hasNews } = useActionRuns()
const { currentPrRuns, panelAvailable, panelVisible, openPanel } = useRunPanel()

const busy = computed(() => currentPrRuns.value.some(run => isBusy(run, states.value.get(run.id))))
const hasUnread = computed(() => currentPrRuns.value.some(hasNews))
</script>

<template>
  <AppTooltip v-if="panelAvailable && !panelVisible" shortcut="toggleRunPanel">
    <UButton
      :icon="busy ? 'i-lucide-loader-circle' : 'i-lucide-panel-right-open'"
      variant="ghost"
      color="neutral"
      class="shrink-0"
      :ui="{ leadingIcon: busy ? 'animate-spin' : '' }"
      aria-label="Show the runs"
      @click="openPanel"
    >
      <template v-if="hasUnread" #trailing>
        <UnreadDot />
      </template>
    </UButton>
  </AppTooltip>
</template>
