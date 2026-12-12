<script setup lang="ts">
import { breakdownCount } from '@core/views/partList'
import type { AgentSegment } from '@core/views/selection'
import type { Segment } from '../SegmentedControl.vue'

/** Agent tab's middle pane: Breakdown, Findings or Questions, picked on top, the tab remembering which. */
const { currentPr } = useWorkspace()
const { agentSegment, setAgentSegment } = usePreferences()
const { shownMap } = useAgentParts()
const { toCheckCount } = useAgentFindings()
const { prQuestions } = useAgentQuestions()

const SEGMENTS: Segment<AgentSegment>[] = [
  { value: 'breakdown', label: 'Breakdown' },
  { value: 'findings', label: 'Findings' },
  { value: 'questions', label: 'Questions' },
]

/** The map's claims and what the description leaves out, findings to check, and every question. */
const counts = computed((): Record<AgentSegment, number> => ({
  breakdown: breakdownCount(shownMap.value?.parts ?? []),
  findings: currentPr.value ? toCheckCount(currentPr.value.key) : 0,
  questions: prQuestions.value.length,
}))
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Agent">
    <header class="px-3 py-2 border-b border-default">
      <SegmentedControl
        :model-value="agentSegment"
        :items="SEGMENTS"
        full
        aria-label="What the agent has to show"
        @update:model-value="setAgentSegment"
      >
        <template #trailing="{ item }">
          <span v-if="counts[item.value]" class="font-normal text-dimmed tabular-nums">{{ counts[item.value] }}</span>
        </template>
      </SegmentedControl>
    </header>

    <AgentPartList v-if="agentSegment === 'breakdown'" />
    <AgentFindingList v-else-if="agentSegment === 'findings'" />
    <AgentQuestionList v-else />
  </section>
</template>
