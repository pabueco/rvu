export interface CommandVariable {
  name: string
  description: string
}

/** What an agent's start and continue commands get to know about their run. */
export const AGENT_VARIABLES: readonly CommandVariable[] = [
  { name: 'RVU_SESSION_ID', description: 'The conversation’s session' },
  { name: 'RVU_MCP_URL', description: 'rvu’s tools for this conversation' },
  { name: 'RVU_MCP_CONFIG', description: 'The same, as an mcpServers file' },
  { name: 'RVU_RUN_DIR', description: 'The run’s folder, with the PR’s data when in the background' },
]

/** What an agent's fork command gets: the same for its new session, and the one it comes from. */
export const FORK_VARIABLES: readonly CommandVariable[] = [
  ...AGENT_VARIABLES,
  { name: 'RVU_FORKED_SESSION_ID', description: 'The session to fork' },
]

/** What an agent's terminal start command gets: the same, and the prompt to start with. */
export const TERMINAL_START_VARIABLES: readonly CommandVariable[] = [
  ...AGENT_VARIABLES,
  { name: 'RVU_PROMPT', description: 'The prompt to start with' },
]

export interface AgentRunValues {
  sessionId: string
  mcpUrl: string
  mcpConfig: string
  runDir: string
}

export const forkEnv = (forkedFrom: string): Record<string, string> => ({ RVU_FORKED_SESSION_ID: forkedFrom })

export function agentEnv(values: AgentRunValues): Record<string, string> {
  return {
    RVU_SESSION_ID: values.sessionId,
    RVU_MCP_URL: values.mcpUrl,
    RVU_MCP_CONFIG: values.mcpConfig,
    RVU_RUN_DIR: values.runDir,
  }
}
