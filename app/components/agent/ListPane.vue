<script setup lang="ts">
import { selectionId, type AgentSelection } from '@core/domain/agentSelection'
import { selectionOf } from '@core/views/agentList'

/** The Agent tab's list: what agents reported on the PR, with its items, and the questions about comments and lines. */
const { currentPr } = useWorkspace()
const { entries, selected, select, isCollapsed, toggle } = useAgentTab()

const selectedId = computed(() =>
  selected.value && agentSelection.value ? selectionId(agentSelection.value.entry) : null,
)
const isSelected = (entry: AgentSelection) => selectionId(entry) === selectedId.value

const rows = computed(() =>
  entries.value.map(entry => {
    const selection = selectionOf(entry)
    return { entry, selection, id: selectionId(selection), collapsed: isCollapsed(entry) }
  }),
)
</script>

<template>
  <section class="h-full min-h-0 min-w-0 overflow-y-auto p-2" aria-label="Agent">
    <div v-if="!rows.length" class="flex flex-col items-center gap-3 px-2 py-6 text-sm text-muted">
      <p>Nothing from an agent yet.</p>
      <ActionsRunMenu v-if="currentPr" :pr="currentPr" />
    </div>

    <ul v-else class="space-y-1.5">
      <li v-for="{ entry, selection, id, collapsed } in rows" :key="id">
        <AgentQuestionRow
          v-if="entry.kind === 'question'"
          :conversation="entry.conversation"
          :selected="isSelected(selection)"
          @click="select(selection)"
        />

        <template v-else>
          <AgentReportRow
            :entry="entry"
            :collapsed="collapsed"
            :selected="isSelected(selection)"
            @select="select(selection)"
            @toggle="toggle(entry)"
          />
          <div v-if="!collapsed" class="space-y-px ps-5">
            <AgentItemRow
              v-for="item in entry.items"
              :key="item.key"
              :item="item"
              :selected="isSelected({ kind: 'item', key: item.key })"
              @click="select({ kind: 'item', key: item.key })"
            />
          </div>
        </template>
      </li>
    </ul>
  </section>
</template>
