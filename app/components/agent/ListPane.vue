<script setup lang="ts">
import { selectionId } from '@core/domain/agentSelection'
import { selectionOf } from '@core/views/agentList'

/** The Agent tab's list: the newest inspection's reports in a group, then what other agents reported on the PR, with its items, and the questions about comments and lines. */
const { currentPr } = useWorkspace()
const { group, others, isSelected, select } = useAgentTab()

const rows = computed(() =>
  others.value.map(entry => {
    const selection = selectionOf(entry)
    return { entry, selection, id: selectionId(selection) }
  }),
)
</script>

<template>
  <section class="h-full min-h-0 min-w-0 overflow-y-auto p-2" aria-label="Agent">
    <div v-if="!group && !others.length" class="flex flex-col items-center gap-3 px-2 py-6 text-sm text-muted">
      <p>Nothing from an agent yet.</p>
      <ActionsRunMenu v-if="currentPr" :pr="currentPr" />
    </div>

    <div v-else class="space-y-1.5">
      <div v-if="group && currentPr" class="rounded-lg border border-accented p-1.5">
        <AgentInspectionHeader :pr="currentPr" :inspection="group.inspection" :branches="group.branches" />
        <ul class="space-y-1.5">
          <li v-for="entry in group.entries" :key="entry.report.key">
            <AgentReportEntry :entry="entry" />
          </li>
        </ul>
      </div>

      <ul class="space-y-1.5">
        <li v-for="{ entry, selection, id } in rows" :key="id">
          <AgentQuestionRow
            v-if="entry.kind === 'question'"
            :conversation="entry.conversation"
            :selected="isSelected(selection)"
            @click="select(selection)"
          />
          <AgentReportEntry v-else :entry="entry" />
        </li>
      </ul>
    </div>
  </section>
</template>
