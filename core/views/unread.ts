import type { ActionRun } from '../actions/run'
import { hasNews } from '../actions/runState'
import type { FolderId } from './folders'

/** Where an unread dot shows outside the lists themselves. */
export interface UnreadMarks {
  folders: ReadonlySet<FolderId>
  /**
   * PRs with a run that's news, wherever a row shows one. Unread threads don't count: rows
   * already show what needs the viewer, and other PRs' threads would only be noise.
   */
  prs: ReadonlySet<string>
}

/** `news` has the runs with news besides their end. Waiting and Drafts get no dot: nothing in them is news. */
export function unreadMarks(
  inbox: readonly { unread: boolean }[],
  runs: readonly ActionRun[],
  news: ReadonlySet<string>,
): UnreadMarks {
  const folders = new Set<FolderId>()
  if (inbox.some(thread => thread.unread)) folders.add('inbox')

  const prs = new Set(runs.filter(run => hasNews(run, news)).map(({ prKey }) => prKey))
  if (prs.size) folders.add('actions')
  return { folders, prs }
}
