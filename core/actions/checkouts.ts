import { checkoutCommand, type Provider } from '../domain/prLinks'
import type { PullRequest } from '../domain/types'
import { trimEndSlash } from '../domain/worktrees'
import type { Action, CommandAction } from './action'

/** A way to check the PR out. */
export interface Checkout {
  action: Action
  /** Where it ends up. Null for the viewer's own actions, as rvu can't know. */
  folder: string | null
}

/** The ones every repo has, both run in its checkout. In a terminal, as `gt get` and hooks can ask questions. */
export function builtInCheckouts(
  pr: PullRequest,
  checkout: string,
  provider: Provider,
): { main: Checkout; worktree: Checkout } {
  const action = (id: string, name: string, command: string): CommandAction => ({
    id,
    name,
    does: 'command',
    command,
    mode: 'terminal',
    checksOutPr: true,
    repos: null,
  })
  const newFolder = `${trimEndSlash(checkout)}-${pr.number}`

  return {
    main: { action: action('main-checkout', 'Main checkout', checkoutCommand(pr, provider)), folder: checkout },
    worktree: {
      action: action('new-worktree', 'New worktree', checkoutCommand(pr, provider, newFolder)),
      folder: newFolder,
    },
  }
}
