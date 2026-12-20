<script setup lang="ts">
import { agentFor } from '@core/actions/action'
import { defaultAgent } from '@core/agents/agent'
import { inspectionActions, inspectionLine, stripState } from '@core/actions/inspection'
import type { PullRequest } from '@core/domain/types'

/** Above the description and the main thread: reads the PR by behavior, or says how its inspection stands. */
const props = defineProps<{ pr: PullRequest }>()

const { actions, agents, defaultAgentId, inspection: setting } = usePreferences()
const { openSettings } = useAppDialogs()
const { prTab } = useWorkspace()
const { inspectionOf, branchesOf, isGoing, inspect, stop } = useInspections()

const state = computed(() => stripState(inspectionOf(props.pr.key), isGoing(props.pr.key), props.pr.headOid))
const line = computed(() => inspectionLine(branchesOf(props.pr.key)))

/** Who reads the PR and who checks it, which Settings › Inspection and Settings › Agents decide. */
const agentNames = computed(() => {
  const { steps, check } = inspectionActions(setting.value, actions.value)
  // Without steps, Inspect says so itself, so the strip only needs to know there's an agent.
  const reads = steps[0]
    ? agentFor(steps[0], agents.value, defaultAgentId.value)
    : defaultAgent(agents.value, defaultAgentId.value)
  const checks = check && agentFor(check, agents.value, defaultAgentId.value)
  return { reads: reads?.name ?? null, checks: checks?.name ?? null }
})

const notRun = computed(() => {
  const { reads, checks } = agentNames.value
  if (!reads) return { text: 'Inspect needs an agent.', needsAgent: true }

  const reading = `${reads} reads it by behavior and looks for problems.`
  if (!checks) return { text: reading, needsAgent: false }
  if (checks === reads) {
    return {
      text: `${reads} reads it by behavior and looks for problems, then checks every point in a fresh session.`,
      needsAgent: false,
    }
  }
  return { text: `${reading} ${checks} checks every point.`, needsAgent: false }
})

/** The first report there is, as the group lists them. */
function openReport() {
  const first = branchesOf(props.pr.key).find(({ report }) => report)?.report
  if (first) openOnAgentTab(props.pr.key, { kind: 'report', key: first.key })
  else prTab.value = 'agent'
}

const inspectPr = () => void inspect(props.pr)
</script>

<template>
  <div class="flex items-center gap-3 rounded-lg bg-elevated/50 px-3 py-2 text-sm">
    <div class="min-w-0 flex-1">
      <template v-if="state === 'notRun'">
        <p class="font-medium text-highlighted">Read this PR by behavior</p>
        <p class="text-muted">{{ notRun.text }}</p>
      </template>
      <p v-else class="text-toned">
        {{ line }}
        <template v-if="state === 'pushedSince'">
          <span class="text-muted"> · </span>
          <span class="text-muted">read before the last push</span>
        </template>
      </p>
    </div>

    <template v-if="state === 'notRun'">
      <UButton
        v-if="notRun.needsAgent"
        label="Add an agent…"
        size="xs"
        color="neutral"
        variant="outline"
        @click="openSettings('agents')"
      />
      <UButton v-else label="Inspect" size="xs" color="neutral" variant="outline" @click="inspectPr" />
    </template>
    <UButton
      v-else-if="state === 'running'"
      label="Stop"
      size="xs"
      color="neutral"
      variant="outline"
      @click="stop(pr.key)"
    />
    <template v-else>
      <UButton label="Open" size="xs" color="neutral" variant="outline" @click="openReport" />
      <UButton
        v-if="state === 'pushedSince'"
        label="Inspect again"
        size="xs"
        color="neutral"
        variant="outline"
        @click="inspectPr"
      />
    </template>
  </div>
</template>
