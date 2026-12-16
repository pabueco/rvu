import { plural } from '../domain/words'
import { wordsState, type DocumentComment } from './comments'
import { byOpened, type DocumentEntry } from './documents'

// `comments` are always the document's own.

/** How many open comments had their words changed or deleted, for the user to look at and resolve. */
export function commentsToCheck(document: DocumentEntry, comments: DocumentComment[]): number {
  const { seenText } = document
  if (seenText === null) return 0

  const open = comments.filter(comment => comment.status.kind !== 'resolved')
  return open.filter(comment => wordsState(seenText, comment) !== 'same').length
}

/** Whether the agent has answered a round and the user hasn't dealt with it yet. */
export function isYourTurn(document: DocumentEntry, comments: DocumentComment[]): boolean {
  if (!document.lastRound) return false
  return document.unread || commentsToCheck(document, comments) > 0
}

/** One line on where the comments stand, for the list. */
export function documentStatus(document: DocumentEntry, comments: DocumentComment[]): string {
  const { lastRound, unread } = document
  const toCheck = commentsToCheck(document, comments)
  const unsent = comments.filter(comment => comment.status.kind === 'unsent').length

  if (toCheck > 0) {
    const check = `${plural(toCheck, 'comment')} to check`
    return lastRound ? `Round ${lastRound.round} · ${check}` : check
  }
  if (unsent > 0) return `${unsent} unsent`
  if (!lastRound) return 'No comments'
  return unread ? `Changed since round ${lastRound.round}` : `Round ${lastRound.round} sent`
}

/** The list's two groups, each newest first. `heldId` stays in Changed though it's read now. */
export function documentGroups(
  documents: DocumentEntry[],
  commentsOf: (documentId: string) => DocumentComment[],
  heldId: string | null,
): { changed: DocumentEntry[]; others: DocumentEntry[] } {
  const isChanged = (document: DocumentEntry) => document.id === heldId || isYourTurn(document, commentsOf(document.id))
  const sorted = byOpened(documents)

  return { changed: sorted.filter(isChanged), others: sorted.filter(document => !isChanged(document)) }
}
