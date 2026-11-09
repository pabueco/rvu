export type ActionMode = 'background' | 'interactive'

/** A command the viewer defined once, to run on any PR of the repos it's for. */
export interface Action {
  id: string
  name: string
  command: string
  mode: ActionMode
  /** Null means every repo. */
  repos: string[] | null
}

/** What's wrong with an action, or null when it can be saved. The command is run as written, so nothing else is checked. */
export function validateAction(action: Pick<Action, 'name' | 'command'>): string | null {
  if (!action.name.trim()) return 'Give the action a name.'
  if (!action.command.trim()) return 'Give the action a command.'
  return null
}

/** The actions that apply to a PR in this repo, by name. */
export function actionsForRepo(actions: readonly Action[], repo: string): Action[] {
  return actions
    .filter(action => action.repos === null || action.repos.includes(repo))
    .sort((a, b) => a.name.localeCompare(b.name))
}
