/** A set of shell commands the viewer wrote, which rvu runs to talk to an AI agent. */
export interface Agent {
  id: string
  name: string
  /** Starts a conversation, with the prompt on stdin. */
  startCommand: string
  /** Sends the next message. Without it, each message starts a new session. */
  continueCommand: string | null
  /** Opens the conversation in a terminal. */
  terminalCommand: string | null
}

/** What's wrong with an agent, or null when it can be saved. The commands are run as written, so nothing else is checked. */
export function validateAgent(agent: Agent): string | null {
  if (!agent.name.trim()) return 'Give the agent a name.'
  if (!agent.startCommand.trim()) return 'Give the agent a start command.'
  return null
}

/** The chosen agent, or the first one when the choice is unset or gone. */
export function questionAgent(agents: readonly Agent[], chosenId: string | null): Agent | null {
  return agents.find(agent => agent.id === chosenId) ?? agents[0] ?? null
}
