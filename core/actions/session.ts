import type { Agent } from '../agents/agent'
import { agentEnv, type AgentRunValues } from '../agents/variables'
import { shellQuote } from '../domain/prLinks'
import { fillVariables } from './env'
import { isRunning, type ActionRun, type RunAgent } from './run'

/** A session that can go on in a terminal. */
export interface TerminalSession {
  agent: RunAgent & { sessionId: string }
  /** The agent's command to continue it. */
  command: string
  folder: string
  prKey: string
  /** Its run's name: the action's, or "Question · retry.ts:42". */
  name: string
  /** The action's run it continues, whose note and items it keeps. */
  run: ActionRun | null
}

/** The session as its agent continues it, or null when the agent is gone or has no command for that. */
export function continuedBy(
  agents: readonly Agent[],
  agentId: string,
  sessionId: string,
  session: Omit<TerminalSession, 'agent' | 'command'>,
): TerminalSession | null {
  const agent = agents.find(({ id }) => id === agentId)
  if (!agent?.terminalContinueCommand) return null

  return {
    ...session,
    agent: { id: agent.id, name: agent.name, sessionId },
    command: agent.terminalContinueCommand,
  }
}

/** An ended run's session, or null when its agent can't continue it or rvu doesn't know it. */
export function sessionOf(run: ActionRun, agents: readonly Agent[]): TerminalSession | null {
  const { agent, folder, prKey, actionName } = run
  if (isRunning(run) || !agent?.sessionId || !folder) return null

  return continuedBy(agents, agent.id, agent.sessionId, { folder, prKey, name: actionName, run })
}

/** `cd <folder> && <command>`, with all of its variables filled in, for a terminal outside rvu. */
export function sessionCommand(
  { folder, command }: Pick<TerminalSession, 'folder' | 'command'>,
  values: AgentRunValues,
): string {
  return `cd ${shellQuote(folder)} && ${fillVariables(command, agentEnv(values))}`
}
