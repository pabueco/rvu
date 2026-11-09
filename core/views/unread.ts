import { isUnread, type ActionRun } from '../actions/run'
import type { FolderId } from './folders'

/** Where an unread dot shows outside the lists themselves. */
export interface UnreadMarks {
  folders: ReadonlySet<FolderId>
  /**
   * PRs with an unread run, for their sidebar rows. Unread threads don't count: rows
   * already show what needs the viewer, and other PRs' threads would only be noise.
   */
  prs: ReadonlySet<string>
}

/** Waiting and Drafts get no dot: nothing in them is news. */
export function unreadMarks(inbox: readonly { unread: boolean }[], runs: readonly ActionRun[]): UnreadMarks {
  const folders = new Set<FolderId>()
  if (inbox.some(thread => thread.unread)) folders.add('inbox')
  const prs = new Set(runs.filter(isUnread).map(run => run.prKey))
  if (prs.size) folders.add('actions')
  return { folders, prs }
}
