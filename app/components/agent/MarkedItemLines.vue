<script setup lang="ts">
import { shownName } from '@core/agents/agent'
import { isShownUnder, itemStatus, type ShownPlace } from '@core/agents/reports'
import { AGENT_ICON } from '~/lib/badges'

/** A line for each item of the PR an agent marked to show under a comment or an item, with how it stands. */
const props = defineProps<{ prKey: string; place: ShownPlace }>()

const { itemsOf, reportOf } = useReports()
const { agents } = usePreferences()

const lines = computed(() =>
  itemsOf(props.prKey)
    .filter(item => isShownUnder(item, props.place))
    .map(item => {
      const status = itemStatus(item, agent => shownName(agent, agents.value))

      return {
        key: item.key,
        lead: reportOf(props.prKey, item.reportKey)?.actionName ?? 'Agent',
        text: [item.title, status?.text].filter(part => part).join(' · '),
      }
    }),
)

const open = (key: string) => openOnAgentTab(props.prKey, { kind: 'item', key })
</script>

<template>
  <div v-if="lines.length" class="space-y-2">
    <AgentThreadLine
      v-for="line in lines"
      :key="line.key"
      :icon="AGENT_ICON"
      :lead="line.lead"
      :text="line.text"
      button="Open in Agent"
      @open="open(line.key)"
      @button="open(line.key)"
    />
  </div>
</template>
