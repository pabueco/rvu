import { shownName } from '@core/agents/agent'
import type { ResponseAgent } from '@core/agents/reports'
import { usePreferences } from './usePreferences'

/** Names an agent that responded as Settings › Agents has it now. */
export function useAgentName() {
  const { agents } = usePreferences()

  return (agent: ResponseAgent): string => shownName(agent, agents.value)
}
