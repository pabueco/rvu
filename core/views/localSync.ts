import type { CommitCounts, SyncStatus } from '../domain/prFiles'
import { plural } from '../domain/words'

/** How the local branch stands against the remote, in words that fit anyone's PR, not only the user's own. */
export function syncLead(status: SyncStatus): string {
  switch (status.kind) {
    case 'in_sync':
      return 'Local is on the remote commit'
    case 'ahead':
      return `Local is ${plural(status.commits, 'commit')} ahead of remote`
    case 'behind':
      return `Local is ${plural(status.commits, 'commit')} behind remote`
    case 'diverged':
      return 'Local and remote have diverged'
    case 'unknown':
      return 'Local isn’t on the remote commit'
  }
}

/** Whether the PR's files on the local branch match the remote's, which can take a load to tell. */
export type ContentCheck = { kind: 'checking' } | { kind: 'same' } | { kind: 'differs'; files: number }

function contentNote(content: ContentCheck): string {
  switch (content.kind) {
    case 'checking':
      return 'checking files…'
    case 'same':
      return 'same changes'
    case 'differs':
      return `${plural(content.files, 'file')} differ${content.files === 1 ? 's' : ''}`
  }
}

/**
 * How local stands against remote in one line: by commits, then by changes when those
 * are known. Diverged commits with the same changes are a restack, not new work.
 */
export function syncSummary(status: SyncStatus, content: ContentCheck | null): string {
  const lead = syncLead(status)
  return status.kind === 'in_sync' || !content ? lead : `${lead} · ${contentNote(content)}`
}

/** Commits only one side has, as `↑1 ↓2`, or null when they're the same or can't be counted. */
export function commitsMark(counts: CommitCounts | null, sync: SyncStatus | null): string | null {
  if (!counts || sync?.kind === 'in_sync') return null
  return (
    [counts.ahead ? `↑${counts.ahead}` : '', counts.behind ? `↓${counts.behind}` : ''].filter(Boolean).join(' ') || null
  )
}

/** What isn't committed in a worktree, or nothing when `git` couldn't say. */
export function changesNote(changes: number | null): string | null {
  if (changes === null) return null
  return changes ? `${plural(changes, 'change')} not committed` : 'No uncommitted changes'
}
