import { defaultAgent, type Agent } from '../agents/agent'
import { usesVariable } from './env'

export type ActionMode = 'terminal' | 'background'

interface ActionBase {
  id: string
  name: string
  mode: ActionMode
  /** It checks the PR out itself, so it can start before the PR is checked out. */
  checksOutPr: boolean
  /** Null means every repo. */
  repos: string[] | null
}

/** A shell command the viewer wrote, to run on any PR of the repos it's for. */
export interface CommandAction extends ActionBase {
  does: 'command'
  command: string
}

/** A prompt for an AI agent, to run on any PR of the repos it's for. */
export interface PromptAction extends ActionBase {
  does: 'prompt'
  prompt: string
  takesItems: boolean
  /** Null for the default agent. */
  agentId: string | null
}

export type Action = CommandAction | PromptAction

/** A plain shell in the PR's checkout, for a quick one-off command. Built in, so it needs no setting up. */
export const TERMINAL_ACTION: CommandAction = {
  id: 'terminal',
  name: 'Terminal',
  does: 'command',
  command: 'exec "$SHELL" -l',
  mode: 'terminal',
  checksOutPr: false,
  repos: null,
}

/** An action saved before prompts: always a command, and a terminal was called `interactive`. */
interface LegacyAction {
  id: string
  name: string
  command: string
  mode: 'background' | 'interactive'
  repos: string[] | null
}

/** Actions as saved by any version: those from before prompts are commands, and `interactive` is a terminal. */
export function storedActions(stored: unknown): Action[] {
  if (!Array.isArray(stored)) return []

  return (stored as Array<Action | LegacyAction>).map(action => {
    if ('does' in action) return action

    return {
      ...action,
      does: 'command',
      mode: action.mode === 'interactive' ? 'terminal' : 'background',
      checksOutPr: false,
    }
  })
}

/** What's wrong with an action, or null when it can be saved. Its text is run as written, so nothing else is checked. */
export function validateAction(action: Action): string | null {
  if (!action.name.trim()) return 'Give the action a name.'
  if (action.does === 'command' && !action.command.trim()) return 'Give the action a command.'
  if (action.does === 'prompt' && !action.prompt.trim()) return 'Give the action a prompt.'
  return null
}

/** Whether the action is given the comments or items the viewer ticked. */
export const takesItems = (action: Action): boolean =>
  action.does === 'prompt' ? action.takesItems : usesVariable(action.command, 'RVU_ITEMS')

/** Whether the action is given the viewer's note. */
export const takesNote = (action: Action): boolean =>
  action.does === 'prompt' || usesVariable(action.command, 'RVU_NOTE')

/** The agent a prompt goes to: the one it picks, while there is one, or else the default. */
export function agentFor(action: PromptAction, agents: readonly Agent[], defaultId: string | null): Agent | null {
  return agents.find(agent => agent.id === action.agentId) ?? defaultAgent(agents, defaultId)
}

/** It reads the PR in a folder that's prepared for it, so it needs no checkout, and all it says is what it reports. */
export const isBackgroundPrompt = (action: Action): action is PromptAction =>
  action.does === 'prompt' && action.mode === 'background'

export type Program = { ok: true; command: string; agent: Agent | null } | { ok: false; problem: string }

/** What starts the action, or why nothing can. In the background that's the agent's `startCommand`. */
export function programOf(action: Action, agents: readonly Agent[], defaultId: string | null): Program {
  if (action.does === 'command') return { ok: true, command: action.command, agent: null }

  const agent = agentFor(action, agents, defaultId)
  if (!agent) return { ok: false, problem: 'Add an agent in Settings first' }
  if (action.mode === 'background') return { ok: true, command: agent.startCommand, agent }
  if (!agent.terminalStartCommand) return { ok: false, problem: `${agent.name} has no terminal command` }

  return { ok: true, command: agent.terminalStartCommand, agent }
}

/** The actions that apply to a PR in this repo, by name. */
export function actionsForRepo(actions: readonly Action[], repo: string): Action[] {
  return actions
    .filter(action => action.repos === null || action.repos.includes(repo))
    .sort((a, b) => a.name.localeCompare(b.name))
}
