import type { CommitCounts, SyncStatus } from '../domain/prFiles'
import { plural } from '../domain/words'

/** How the local branch stands against the remote, in words that fit anyone's PR, not only the user's own. */
function syncLead(status: SyncStatus): string {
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

/** Which version of the PR a folder has, next to its name where the viewer picks one. */
export function versionNote(status: SyncStatus): string {
  switch (status.kind) {
    case 'in_sync':
      return 'newest commit'
    case 'ahead':
      return `${plural(status.commits, 'commit')} ahead`
    case 'behind':
      return `${plural(status.commits, 'commit')} behind`
    case 'diverged':
      return 'diverged from what’s pushed'
    case 'unknown':
      return 'not at the newest commit'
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
 * The content check for the local tip `head`. One made at another tip says nothing
 * about this one, as after a commit made since. `running` is the PR a check runs for,
 * which only says `checking` for that PR.
 */
export function contentFor(
  head: string,
  known: { tip: string; content: ContentCheck } | null,
  running: string | null,
  pr: string,
): ContentCheck | null {
  if (known?.tip === head) return known.content
  return running === pr ? { kind: 'checking' } : null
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

/** How Local stands, as the short mark on its option: null when in sync or uncounted. */
export function localMark(status: SyncStatus, counts: CommitCounts | null): string | null {
  return commitsMark(counts, status)
}

/** What isn't committed in a worktree, or nothing when `git` couldn't say. */
export function changesNote(changes: number | null): string | null {
  if (changes === null) return null
  return changes ? `${plural(changes, 'change')} not committed` : 'No uncommitted changes'
}

/**
 * How a worktree stands, one line each: against its PR's remote head, then what isn't
 * committed. Whether the changes differ is left out, as telling takes the Files tab's load.
 */
export function worktreeSyncNote(sync: SyncStatus, changes: number | null): string {
  return [syncSummary(sync, null), changesNote(changes)].filter(Boolean).join('\n')
}
