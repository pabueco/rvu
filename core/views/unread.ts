import type { FolderId } from './folders'

/** Where an unread dot shows outside the lists themselves. */
export interface UnreadMarks {
  folders: ReadonlySet<FolderId>
}

/** Waiting and Drafts get no dot: nothing in them is news. */
export function unreadMarks(inbox: readonly { unread: boolean }[]): UnreadMarks {
  const folders = new Set<FolderId>()
  if (inbox.some(thread => thread.unread)) folders.add('inbox')
  return { folders }
}
