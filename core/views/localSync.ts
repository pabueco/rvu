import type { CommitCounts, SyncStatus } from '../domain/prFiles'

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** How the local branch stands against the remote, in words that fit anyone's PR, not only the user's own. */
export function syncLead(status: SyncStatus): string {
  switch (status.kind) {
    case 'in_sync': return 'Local is on the remote commit'
    case 'ahead': return `Local is ${plural(status.commits, 'commit')} ahead of remote`
    case 'behind': return `Local is ${plural(status.commits, 'commit')} behind remote`
    case 'diverged': return 'Local and remote have diverged'
    case 'unknown': return 'Local differs from remote'
  }
}

/** Commits only one side has, as `↑1 ↓2`, or null when they're the same or can't be counted. */
export function commitsMark(counts: CommitCounts | null, sync: SyncStatus | null): string | null {
  if (!counts || sync?.kind === 'in_sync') return null
  return [counts.ahead ? `↑${counts.ahead}` : '', counts.behind ? `↓${counts.behind}` : ''].filter(Boolean).join(' ') || null
}

/** What isn't committed in a worktree, or nothing when `git` couldn't say. */
export function changesNote(changes: number | null): string | null {
  if (changes === null) return null
  return changes ? `${plural(changes, 'change')} not committed` : 'No uncommitted changes'
}
