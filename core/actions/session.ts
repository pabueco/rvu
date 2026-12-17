import type { Agent, AgentSession } from '../agents/agent'
import { agentEnv, type AgentRunValues } from '../agents/variables'
import { shellQuote } from '../domain/prLinks'
import { fillVariables } from './env'
import type { ActionRun } from './run'

/** A session that can go on in a terminal. */
export interface TerminalSession {
  session: AgentSession
  agentName: string
  /** The agent's command to continue it. */
  command: string
  prKey: string
  /** Its run's name: the action's, or "Question · retry.ts:42". */
  name: string
  /** The action's run it continues, whose note and items it keeps. */
  run: ActionRun | null
}

/** The session as its agent continues it, or null when the agent is gone or has no command for that. */
export function continuedBy(
  agents: readonly Agent[],
  session: AgentSession,
  about: Pick<TerminalSession, 'prKey' | 'name' | 'run'>,
): TerminalSession | null {
  const agent = agents.find(({ id }) => id === session.agentId)
  if (!agent?.terminalContinueCommand) return null

  return { ...about, session, agentName: agent.name, command: agent.terminalContinueCommand }
}

/** `cd <folder> && <command>`, with all of its variables filled in, for a terminal outside rvu. */
export function sessionCommand(
  { session, command }: Pick<TerminalSession, 'session' | 'command'>,
  values: AgentRunValues,
): string {
  return `cd ${shellQuote(session.folder)} && ${fillVariables(command, agentEnv(values))}`
}
