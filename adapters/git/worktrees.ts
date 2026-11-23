export interface Worktree {
  path: string
  /** The branch checked out, or null when HEAD is detached. */
  branch: string | null
  head: string | null
}

/**
 * Reads `git worktree list --porcelain -z`: fields end in NUL, and an empty field
 * ends a worktree. A bare repo or a worktree whose folder is gone is left out, as
 * there's nothing there to open or run in.
 */
export function parseWorktrees(output: string): Worktree[] {
  const worktrees: Worktree[] = []
  let fields: string[] = []
  for (const field of output.split('\0')) {
    if (field) {
      fields.push(field)
      continue
    }
    const worktree = toWorktree(fields)
    if (worktree) worktrees.push(worktree)
    fields = []
  }
  return worktrees
}

function toWorktree(fields: string[]): Worktree | null {
  // A flag such as `prunable` may come with a reason after it.
  const has = (flag: string) => fields.some(f => f === flag || f.startsWith(`${flag} `))
  const value = (key: string) => fields.find(f => f.startsWith(`${key} `))?.slice(key.length + 1)
  const path = value('worktree')
  if (!path || has('bare') || has('prunable')) return null
  return {
    path,
    branch: value('branch')?.replace(/^refs\/heads\//, '') ?? null,
    head: value('HEAD') ?? null,
  }
}

/** Where `branch` is checked out, or else a detached worktree at `head`. */
export function worktreeFor(worktrees: Worktree[], branch: string, head: string): string | null {
  const found = worktrees.find(w => w.branch === branch) ?? worktrees.find(w => w.branch === null && w.head === head)
  return found?.path ?? null
}
