export interface CommandVariable {
  name: string
  description: string
}

/** What an agent's start and continue commands get to know about their run. */
export const AGENT_VARIABLES: readonly CommandVariable[] = [
  { name: 'RVU_SESSION_ID', description: 'The conversation’s session' },
  { name: 'RVU_MCP_URL', description: 'rvu’s tools for this conversation' },
  { name: 'RVU_MCP_CONFIG', description: 'The same, as an mcpServers file' },
  { name: 'RVU_RUN_DIR', description: 'The PR’s data for this run' },
]

/** The terminal command runs outside any one run, so it only knows the session. */
export const TERMINAL_VARIABLES: readonly CommandVariable[] = AGENT_VARIABLES.slice(0, 1)

export interface AgentRunValues {
  sessionId: string
  mcpUrl: string
  mcpConfig: string
  runDir: string
}

export function agentEnv(values: AgentRunValues): Record<string, string> {
  return {
    RVU_SESSION_ID: values.sessionId,
    RVU_MCP_URL: values.mcpUrl,
    RVU_MCP_CONFIG: values.mcpConfig,
    RVU_RUN_DIR: values.runDir,
  }
}

const SESSION_VARIABLE = /\$\{RVU_SESSION_ID\}|\$RVU_SESSION_ID(?![A-Za-z0-9_])/g

/** The command alone, filled in the same way, for Herdr, which gets the folder separately. */
export function fillSession(terminalCommand: string, sessionId: string): string {
  return terminalCommand.replace(SESSION_VARIABLE, () => sessionId)
}

/** `cd '<worktree>' && <command>`, with $RVU_SESSION_ID and ${RVU_SESSION_ID} filled in. */
export function sessionCommand(worktree: string, terminalCommand: string, sessionId: string): string {
  // fish, zsh and bash all read '\'' as a quote inside single quotes.
  const folder = `'${worktree.replaceAll("'", `'\\''`)}'`
  return `cd ${folder} && ${fillSession(terminalCommand, sessionId)}`
}
