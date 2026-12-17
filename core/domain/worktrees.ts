import { syncStatus, type CommitCounts, type SyncStatus } from './prFiles'
import type { PullRequest } from './types'

/** A folder the repo is checked out in, as `git worktree list` has it. */
export interface Worktree {
  path: string
  /** The branch checked out, or null when HEAD is detached. */
  branch: string | null
  head: string | null
  /** The repo's own folder, which the other worktrees were added to. */
  isMain: boolean
}

/** A worktree and what's going on in it. */
export interface LocalWorktree extends Worktree {
  repo: string
  /** Changed files that aren't committed, with an untracked folder counting once. Null when `git` couldn't say. */
  changes: number | null
  /** How HEAD stands against the head of its PR on the host, when that commit is here. */
  counts: CommitCounts | null
  lastCommitAt: string | null
}

type PrPlace = Pick<PullRequest, 'headRef' | 'headOid' | 'isCrossRepository'>

/** A checkout's path is typed in Settings, so it may end in a slash that `git` doesn't print. */
export const trimEndSlash = (path: string) => path.replace(/\/+$/, '')

export const folderName = (path: string) => trimEndSlash(path).split('/').pop() ?? path

/**
 * A fork's branch name says nothing about this repo's branches, so its PR is found by
 * commit, on whichever branch `gh pr checkout` made for it.
 */
const holds = (worktree: Worktree, pr: PrPlace) =>
  worktree.branch === null || pr.isCrossRepository ? worktree.head === pr.headOid : worktree.branch === pr.headRef

/** Everywhere the PR is checked out: on its branch, then detached at its head, as `gh pr checkout --detach` leaves it. */
export function worktreesOf<T extends Worktree>(worktrees: T[], pr: PrPlace): T[] {
  const held = worktrees.filter(worktree => holds(worktree, pr))
  return [...held.filter(({ branch }) => branch !== null), ...held.filter(({ branch }) => branch === null)]
}

/** Where the PR is checked out, for what needs one folder. */
export const worktreeOf = <T extends Worktree>(worktrees: T[], pr: PrPlace): T | null =>
  worktreesOf(worktrees, pr)[0] ?? null

/** The PR checked out in the worktree: an open one first, then the newest. */
export function prOf<T extends PrPlace & Pick<PullRequest, 'status' | 'updatedAt'>>(
  worktree: Worktree,
  prs: T[],
): T | null {
  const held = prs.filter(pr => holds(worktree, pr))
  const rank = (pr: T) => (pr.status === 'open' ? 1 : 0)
  return held.sort((a, b) => rank(b) - rank(a) || b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
}

/** How the worktree stands against the PR on the host, counted as the Files tab counts. */
export function worktreeSync(worktree: LocalWorktree, pr: Pick<PullRequest, 'headOid'>): SyncStatus {
  return worktree.head ? syncStatus(worktree.head, pr.headOid, worktree.counts) : { kind: 'unknown' }
}

/** Whether the worktree has every commit of the PR on the host. False when that can't be told. */
export function hasAllPushed(worktree: LocalWorktree, pr: Pick<PullRequest, 'headOid'>): boolean {
  const { kind } = worktreeSync(worktree, pr)
  return kind === 'in_sync' || kind === 'ahead'
}
