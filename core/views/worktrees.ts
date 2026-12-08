import { outcomeUnknown } from '../domain/prStatus'
import { keysByRepo, type PullRequest } from '../domain/types'
import { prOf, type LocalWorktree } from '../domain/worktrees'

export type WorktreeGroupId = 'in_use' | 'free'

export const WORKTREE_GROUP_LABELS: Record<WorktreeGroupId, string> = {
  in_use: 'In use',
  free: 'Free to reuse',
}

export interface WorktreeRow {
  key: string
  worktree: LocalWorktree
  /** The PR checked out there, or null when its branch has none. */
  pr: PullRequest | null
  /** The app has the PR, so PR view can show it. A PR only looked up opens on the host. */
  cached: boolean
}

export interface WorktreeGroup {
  id: WorktreeGroupId
  rows: WorktreeRow[]
}

const inRepo = (prs: PullRequest[], worktree: LocalWorktree) => prs.filter(pr => pr.repo === worktree.repo)

/** As a time, since git writes each commit's date in its committer's time zone. Without a commit, the earliest. */
const commitTime = (worktree: LocalWorktree) => (worktree.lastCommitAt ? Date.parse(worktree.lastCommitAt) : 0)

/**
 * Nothing in the worktree would be lost by checking out something else: its PR is
 * done, nothing is uncommitted, and nothing was committed since the PR closed. Older
 * commits went into it, or were replaced by what went in, as after a rebase. The
 * repo's own checkout is never offered, nor is a detached one, which has no PR's
 * branch to go back to.
 */
export function isFree({ worktree, pr }: Pick<WorktreeRow, 'worktree' | 'pr'>): boolean {
  if (worktree.isMain || worktree.branch === null || worktree.changes !== 0) return false
  if (pr?.status !== 'closed') return false
  // Until its close time is read, a PR goes by its last change, which is no earlier.
  const closedAt = Date.parse(pr.closedAt ?? pr.updatedAt)
  return worktree.head === pr.headOid || commitTime(worktree) <= closedAt
}

/** The repo's own checkout first, then the most recently committed to. */
const byPlace = (a: WorktreeRow, b: WorktreeRow) =>
  Number(b.worktree.isMain) - Number(a.worktree.isMain) || commitTime(b.worktree) - commitTime(a.worktree)

/**
 * Every worktree with the PR checked out in it, grouped by whether it's free to reuse.
 * `cached` are the PRs the app has; `lookedUp` ones the host found for branches it
 * didn't. Empty groups are left out.
 */
export function worktreeGroups(
  worktrees: LocalWorktree[],
  cached: PullRequest[],
  lookedUp: PullRequest[],
): WorktreeGroup[] {
  const rows = worktrees
    .map((worktree): WorktreeRow => {
      const own = prOf(worktree, inRepo(cached, worktree))
      const pr = own ?? prOf(worktree, inRepo(lookedUp, worktree))
      return { key: worktree.path, worktree, pr, cached: own !== null }
    })
    .sort(byPlace)
  const groups: WorktreeGroup[] = [
    { id: 'in_use', rows: rows.filter(row => !isFree(row)) },
    { id: 'free', rows: rows.filter(isFree) },
  ]
  return groups.filter(group => group.rows.length)
}

/**
 * Cached PRs that closed without saying when, or whether they were merged, as sync only
 * notices that one closed. Each is read again once, so `isAsked` leaves out those that were.
 */
export function prsToRecheck(
  rows: Pick<WorktreeRow, 'pr' | 'cached'>[],
  isAsked: (prKey: string) => boolean,
): Map<string, string[]> {
  const stale = rows.flatMap(({ pr, cached }) => (pr && cached && outcomeUnknown(pr) && !isAsked(pr.key) ? [pr] : []))
  return keysByRepo(stale)
}

/**
 * Branches whose PR the app doesn't have, to ask the host about. The repo's own
 * checkout is left out, as its branch is usually the base every PR goes into.
 */
export function branchesToLookUp(worktrees: LocalWorktree[], cached: PullRequest[]): string[] {
  return worktrees
    .filter(worktree => !worktree.isMain && worktree.branch !== null && !prOf(worktree, inRepo(cached, worktree)))
    .map(worktree => worktree.branch!)
}
