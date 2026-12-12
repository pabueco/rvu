import { invoke } from '@tauri-apps/api/core'

/** One of rvu's own worktrees, where agents run: detached, in the app's data folder. */
export interface AgentWorktree {
  path: string
  /** The commit it's at, which is the PR's head only if it was moved there. */
  head: string
}

/**
 * Adds the PR's worktree at `head`, or with `moveToHead` moves the one there to it, discarding
 * changes to tracked files. Hooks don't run for either.
 */
export const agentWorktreePrepare = (
  checkout: string,
  repo: string,
  number: number,
  head: string,
  moveToHead: boolean,
): Promise<AgentWorktree> => invoke('agent_worktree_prepare', { checkout, repo, number, head, moveToHead })

export const agentWorktreeRemove = (checkout: string, repo: string, number: number): Promise<void> =>
  invoke('agent_worktree_remove', { checkout, repo, number })

/** Every PR that has a worktree of rvu's own. */
export const agentWorktreesList = (): Promise<{ repo: string; number: number }[]> => invoke('agent_worktrees_list')

/** The folder rvu's own worktrees are in. */
export const agentWorktreesRoot = (): Promise<string> => invoke('agent_worktrees_root')
