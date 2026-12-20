/** A set of shell commands the user wrote, which rvu runs to talk to an AI agent. */
export interface Agent {
  id: string
  name: string
  /** Background: the prompt comes on stdin. */
  startCommand: string
  /** Background: sends the next message. Without it, each message starts a new session. */
  continueCommand: string | null
  /** Background: asks in a copy of a session, which itself goes on untouched. Without it, rvu starts a new session. */
  forkCommand: string | null
  /** Terminal: the prompt comes as $RVU_PROMPT. */
  terminalStartCommand: string | null
  /** Terminal: continues the conversation. */
  terminalContinueCommand: string | null
}

/** The name to show for an agent that responded: the one it has in Settings now, else the one it was stored with. */
export const shownName = (agent: { id: string | null; name: string }, agents: readonly Agent[]): string =>
  agents.find(({ id }) => id === agent.id)?.name ?? agent.name

/** The agent a run talks to. */
export interface RunAgent {
  id: string
  name: string
  /** Null until rvu knows it. */
  sessionId: string | null
}

/** An agent's session, and the folder it can go on in. */
export interface AgentSession {
  agentId: string
  sessionId: string
  folder: string
}

/** The session of a run or a report, if rvu knows it. */
export const agentSessionOf = ({
  agent,
  folder,
}: {
  agent: RunAgent | null
  folder: string | null
}): AgentSession | null =>
  agent?.sessionId && folder ? { agentId: agent.id, sessionId: agent.sessionId, folder } : null

type LaterCommand = 'forkCommand' | 'terminalStartCommand' | 'terminalContinueCommand'

/** An agent saved before it could start in a terminal had one command, which only continued. */
type StoredAgent = Omit<Agent, LaterCommand> & Partial<Pick<Agent, LaterCommand>> & { terminalCommand?: string | null }

/** Agents as saved by any version. One from before it could fork a session or start in a terminal can't. */
export function storedAgents(stored: unknown): Agent[] {
  if (!Array.isArray(stored)) return []

  return (stored as StoredAgent[]).map(
    ({ terminalCommand, forkCommand, terminalStartCommand, terminalContinueCommand, ...agent }) => ({
      ...agent,
      forkCommand: forkCommand ?? null,
      terminalStartCommand: terminalStartCommand ?? null,
      terminalContinueCommand: terminalContinueCommand ?? terminalCommand ?? null,
    }),
  )
}

/** What's wrong with an agent, or null when it can be saved. The commands are run as written, so nothing else is checked. */
export function validateAgent(agent: Agent): string | null {
  if (!agent.name.trim()) return 'Give the agent a name.'
  if (!agent.startCommand.trim()) return 'Give the agent a start command.'
  return null
}

/** The chosen agent, or the first one when the choice is unset or gone. */
export function defaultAgent(agents: readonly Agent[], chosenId: string | null): Agent | null {
  return agents.find(agent => agent.id === chosenId) ?? agents[0] ?? null
}
