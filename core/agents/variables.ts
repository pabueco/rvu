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

/** What an agent's terminal start command gets: the same, and the prompt to start with. */
export const TERMINAL_START_VARIABLES: readonly CommandVariable[] = [
  ...AGENT_VARIABLES,
  { name: 'RVU_PROMPT', description: 'The prompt to start with' },
]

/** What the user's command for opening a session in a terminal gets. */
export const TERMINAL_COMMAND_VARIABLES: readonly CommandVariable[] = [
  { name: 'RVU_SESSION_COMMAND', description: 'The command that continues the session, in its folder' },
]

/** A session that can be continued in a terminal: where it ran, and its agent's command to continue it. */
export interface TerminalSession {
  worktree: string
  resumeCommand: string
  sessionId: string
}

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

/** `cd '<worktree>' && <command>`, with $RVU_SESSION_ID and ${RVU_SESSION_ID} filled in. */
export function sessionCommand({ worktree, resumeCommand, sessionId }: TerminalSession): string {
  // fish, zsh and bash all read '\'' as a quote inside single quotes.
  const folder = `'${worktree.replaceAll("'", `'\\''`)}'`
  return `cd ${folder} && ${resumeCommand.replace(SESSION_VARIABLE, () => sessionId)}`
}
