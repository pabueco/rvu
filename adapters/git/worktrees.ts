import type { CommitCounts } from '../../core/domain/prFiles'
import type { Worktree } from '../../core/domain/worktrees'
import { parseCounts } from './localPr'

/**
 * Reads `git worktree list --porcelain -z`: fields end in NUL, and an empty field
 * ends a worktree. The repo's own folder comes first. A bare repo or a worktree whose
 * folder is gone is left out, as there's nothing there to open or run in. So are rvu's
 * own worktrees, under `ownRoot`, which belong to its agents.
 */
export function parseWorktrees(output: string, ownRoot: string | null): Worktree[] {
  const worktrees: Worktree[] = []
  let fields: string[] = []
  let first = true
  for (const field of output.split('\0')) {
    if (field) {
      fields.push(field)
      continue
    }
    if (!fields.length) continue
    const worktree = toWorktree(fields, first)
    if (worktree && !isUnder(worktree.path, ownRoot)) worktrees.push(worktree)
    fields = []
    first = false
  }
  return worktrees
}

export const isUnder = (path: string, root: string | null) => root !== null && path.startsWith(`${root}/`)

function toWorktree(fields: string[], isMain: boolean): Worktree | null {
  // A flag such as `prunable` may come with a reason after it.
  const has = (flag: string) => fields.some(f => f === flag || f.startsWith(`${flag} `))
  const value = (key: string) => fields.find(f => f.startsWith(`${key} `))?.slice(key.length + 1)
  const path = value('worktree')
  if (!path || has('bare') || has('prunable')) return null
  return {
    path,
    branch: value('branch')?.replace(/^refs\/heads\//, '') ?? null,
    head: value('HEAD') ?? null,
    isMain,
  }
}

/** What `git` says about a worktree, for the TypeScript side to interpret. */
export interface RawWorktreeStatus {
  /** `git status --porcelain=v2 -z`. */
  status: string
  /** When its newest commit was made, or empty without one. */
  lastCommit: string
  /** As in `RawLocalPr`. */
  counts: string | null
}

export interface WorktreeStatus {
  changes: number | null
  counts: CommitCounts | null
  lastCommitAt: string | null
}

/** Changed, renamed, unmerged and untracked entries. Ignored files aren't listed without asking. */
const CHANGE_ENTRY = /^[12u?] /

/** Without a status, as when `git` failed, nothing is known about the worktree. */
export function parseWorktreeStatus(raw: RawWorktreeStatus | null): WorktreeStatus {
  if (!raw) return { changes: null, counts: null, lastCommitAt: null }
  let changes = 0
  const entries = raw.status.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    if (!CHANGE_ENTRY.test(entry)) continue
    changes++
    // A rename or copy is followed by its original path, which isn't an entry of its own.
    if (entry.startsWith('2 ')) i++
  }
  return { changes, counts: parseCounts(raw.counts), lastCommitAt: raw.lastCommit || null }
}
