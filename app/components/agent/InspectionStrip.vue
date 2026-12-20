<script setup lang="ts">
import { agentFor } from '@core/actions/action'
import { defaultAgent } from '@core/agents/agent'
import { endedEarly, inspectionActions, inspectionLine, inspectionOpening, stripState } from '@core/actions/inspection'
import type { PullRequest } from '@core/domain/types'
import type { ButtonProps } from '@nuxt/ui'

/** Above the description and the main thread: reads the PR by behavior, or says how its inspection stands. */
const props = defineProps<{ pr: PullRequest }>()

const { actions, agents, defaultAgentId, inspection: setting } = usePreferences()
const { openSettings } = useAppDialogs()
const { inspectionOf, branchesOf, isGoing, inspect, stop } = useInspections()

const state = computed(() => stripState(inspectionOf(props.pr.key), isGoing(props.pr.key), props.pr.headOid))

/** Who reads the PR and who checks it, which Settings › Inspection and Settings › Agents decide. */
const agentsOf = computed(() => {
  const { steps, check } = inspectionActions(setting.value, actions.value)
  // Without steps, Inspect says so itself, so the strip only needs to know there's an agent.
  const reads = steps[0]
    ? agentFor(steps[0], agents.value, defaultAgentId.value)
    : defaultAgent(agents.value, defaultAgentId.value)
  const checks = check && agentFor(check, agents.value, defaultAgentId.value)
  return { reads, checks }
})

const notRunDescription = computed(() => {
  const { reads, checks } = agentsOf.value
  if (!reads) return 'Inspect needs an agent.'

  const reading = `${reads.name} reads it by behavior and looks for problems`
  if (!checks) return `${reading}.`
  if (checks.id === reads.id) return `${reading}, then checks every point in a fresh session.`
  return `${reading}. ${checks.name} checks every point.`
})

function openInspection() {
  const opening = inspectionOpening(props.pr.key, branchesOf(props.pr.key))
  if (opening?.kind === 'agent') openOnAgentTab(opening.prKey, opening.entry)
  else if (opening) void openRun(opening.runId)
}

const button = (label: string, onClick: () => void) =>
  ({ label, size: 'xs', color: 'neutral', variant: 'outline', onClick }) satisfies ButtonProps

const inspectPr = () => void inspect(props.pr)

/** What the strip says and offers in each state. */
const content = computed<{ title: string; description?: string; actions: ButtonProps[] }>(() => {
  const all = branchesOf(props.pr.key)
  const line = inspectionLine(all)
  const again = button('Inspect again', inspectPr)

  switch (state.value) {
    case 'notRun':
      return {
        title: 'Read this PR by behavior',
        description: notRunDescription.value,
        actions: [
          agentsOf.value.reads ? button('Inspect', inspectPr) : button('Add an agent…', () => openSettings('agents')),
        ],
      }
    case 'running':
      return { title: line, actions: [button('Stop', () => void stop(props.pr.key))] }
    case 'done':
      return { title: line, actions: [button('Open', openInspection), ...(endedEarly(all) ? [again] : [])] }
    case 'pushedSince':
      return {
        title: `${line} · read before the last push`,
        actions: [button('Open', openInspection), again],
      }
  }
})
</script>

<template>
  <UAlert
    color="neutral"
    variant="subtle"
    orientation="horizontal"
    :title="content.title"
    :description="content.description"
    :actions="content.actions"
  />
</template>
