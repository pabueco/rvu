<script setup lang="ts">
import type { ReportEntry } from '@core/views/agentList'

/** A report's heading with its items under it, unless the user folded it. */
const props = defineProps<{ entry: ReportEntry }>()

const { isSelected, isCollapsed, select, toggle } = useAgentTab()

const collapsed = computed(() => isCollapsed(props.entry))
const itemSelection = (key: string) => ({ kind: 'item', key }) as const
const reportSelection = computed(() => ({ kind: 'report', key: props.entry.report.key }) as const)
</script>

<template>
  <AgentReportRow
    :entry="entry"
    :collapsed="collapsed"
    :selected="isSelected(reportSelection)"
    @select="select(reportSelection)"
    @toggle="toggle(entry)"
  />
  <div v-if="!collapsed" class="space-y-px ps-5">
    <AgentItemRow
      v-for="item in entry.items"
      :key="item.key"
      :item="item"
      :selected="isSelected(itemSelection(item.key))"
      @click="select(itemSelection(item.key))"
    />
  </div>
</template>
