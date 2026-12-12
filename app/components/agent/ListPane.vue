<script setup lang="ts">
import type { AgentSegment } from '@core/views/selection'
import type { Segment } from '../SegmentedControl.vue'

/** Agent tab's middle pane: Findings or Questions, picked on top, the tab remembering which. */
const { currentPr } = useWorkspace()
const { agentSegment, setAgentSegment } = usePreferences()
const { toCheckCount } = useAgentFindings()
const { prQuestions } = useAgentQuestions()

const SEGMENTS: Segment<AgentSegment>[] = [
  { value: 'findings', label: 'Findings' },
  { value: 'questions', label: 'Questions' },
]

/** Findings to check, and every question. */
const counts = computed((): Record<AgentSegment, number> => ({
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

    <AgentFindingList v-if="agentSegment === 'findings'" />
    <AgentQuestionList v-else />
  </section>
</template>
