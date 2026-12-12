import type { Agent } from '@core/agents/agent'
import { AGENT_PRESETS } from '../../app/lib/agentPresets'

/** The viewer's agents, as Settings › Agents keeps them: each preset saved as it is. */
export const agents: Agent[] = AGENT_PRESETS.map((preset, index) => ({ id: `agent-${index}`, ...preset.agent }))
