import { isUnread, type ActionRun } from '../actions/run'
import { isReviewUnread, type Review } from '../agents/review'
import type { FolderId } from './folders'

/** Where an unread dot shows outside the lists themselves. */
export interface UnreadMarks {
  folders: ReadonlySet<FolderId>
  /**
   * PRs with an unread run or review, for their sidebar rows. Unread threads don't count: rows
   * already show what needs the viewer, and other PRs' threads would only be noise.
   */
  prs: ReadonlySet<string>
}

/** Waiting and Drafts get no dot: nothing in them is news. */
export function unreadMarks(
  inbox: readonly { unread: boolean }[],
  runs: readonly ActionRun[],
  reviews: readonly Review[],
): UnreadMarks {
  const folders = new Set<FolderId>()
  if (inbox.some(thread => thread.unread)) folders.add('inbox')

  const unread = [...runs.filter(isUnread), ...reviews.filter(isReviewUnread)]
  const prs = new Set(unread.map(({ prKey }) => prKey))
  if (prs.size) folders.add('actions')
  return { folders, prs }
}
