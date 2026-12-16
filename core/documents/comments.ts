import type { ChangeSet } from '@codemirror/state'
import { carryRange, sameWords, textChanges } from './changes'
import { blockAround, type SourceRange } from './sourceText'

/** Words a comment is on, as offsets into the document's markdown source. */
export interface CommentPlace extends SourceRange {
  /** The source between the offsets. */
  quote: string
  /** The paragraph the words are in. */
  context: string
}

export type CommentStatus = { kind: 'unsent' } | { kind: 'sent'; round: number } | { kind: 'resolved'; round: number }

export interface DocumentComment {
  id: string
  documentId: string
  body: string
  /** Never empty, by `start`. */
  places: CommentPlace[]
  status: CommentStatus
  createdAt: string
  updatedAt: string
}

/** The comments copied for an agent in one go, with the document's text as it was then. */
export interface DocumentRound {
  documentId: string
  round: number
  text: string
  copiedAt: string
}

/** Stands for the comment being written, which has no id yet. */
export const NEW_COMMENT_ID = 'new'

const byStart = (a: SourceRange, b: SourceRange) => a.start - b.start || a.end - b.end

/** The words in a range without the whitespace around them, or null when nothing is left. */
export function placeIn(text: string, range: SourceRange): CommentPlace | null {
  const picked = text.slice(range.start, range.end)
  const quote = picked.trim()
  if (!quote) return null

  const start = range.start + picked.indexOf(quote)
  return { start, end: start + quote.length, quote, context: blockAround(text, start) }
}

export function newComment(input: {
  id: string
  documentId: string
  place: CommentPlace
  body: string
  now: string
}): DocumentComment {
  return {
    id: input.id,
    documentId: input.documentId,
    body: input.body,
    places: [input.place],
    status: { kind: 'unsent' },
    createdAt: input.now,
    updatedAt: input.now,
  }
}

/** Its words were deleted. It stays where they were. */
export const isGone = (place: SourceRange): boolean => place.start === place.end

/** With the words as they are now, which the agent gets next. A place that's gone keeps the ones it had. */
const placeNow = (text: string, place: CommentPlace): CommentPlace => placeIn(text, place) ?? place

/** Unsent again, so the new body goes out in the next round. `text` is the document's. */
export const withBody = (comment: DocumentComment, text: string, body: string, now: string): DocumentComment => ({
  ...comment,
  body,
  places: comment.places.map(place => placeNow(text, place)),
  status: { kind: 'unsent' },
  updatedAt: now,
})

/** Unsent again, as what the comment is about changed. `text` is the document's. */
export const withPlace = (
  comment: DocumentComment,
  text: string,
  place: CommentPlace,
  now: string,
): DocumentComment => ({
  ...comment,
  places: [...comment.places.map(old => placeNow(text, old)), place].sort(byStart),
  status: { kind: 'unsent' },
  updatedAt: now,
})

/** Only a comment the agent has had can be resolved. */
export function resolved(comment: DocumentComment, now: string): DocumentComment {
  if (comment.status.kind !== 'sent') return comment
  return { ...comment, status: { kind: 'resolved', round: comment.status.round }, updatedAt: now }
}

/** The unsent ones, now sent. */
export function sentInRound(comments: DocumentComment[], round: number, now: string): DocumentComment[] {
  return comments
    .filter(comment => comment.status.kind === 'unsent')
    .map(comment => ({ ...comment, status: { kind: 'sent', round }, updatedAt: now }))
}

/** A document's new text, and how it came from the one before. */
export interface Revision {
  text: string
  before: string
  changes: ChangeSet
}

export const revisionOf = (before: string, text: string): Revision => ({
  text,
  before,
  changes: textChanges(before, text),
})

/**
 * A place in the document's new text. `follows`: the quote is what the words are now, as the agent hasn't had them
 * yet. Otherwise it stays what the agent was told.
 */
export function carriedPlace(place: CommentPlace, revision: Revision, follows: boolean): CommentPlace {
  const { text, before, changes } = revision
  const isThere = !follows || before.slice(place.start, place.end) === place.quote
  const range = carryRange(place, changes)
  const carried = isThere ? placeIn(text, range) : null

  if (!carried) return { ...place, start: range.start, end: range.start }
  return follows ? carried : { ...place, start: carried.start, end: carried.end }
}

export const carriedComment = (comment: DocumentComment, revision: Revision): DocumentComment => ({
  ...comment,
  places: comment.places.map(place => carriedPlace(place, revision, comment.status.kind === 'unsent')),
})

/** What happened to the words a comment is on. */
export type WordsState = 'same' | 'changed' | 'gone'

export function placeState(text: string, place: CommentPlace): WordsState {
  if (isGone(place)) return 'gone'
  return sameWords(text.slice(place.start, place.end), place.quote) ? 'same' : 'changed'
}

/** Since the agent was told, so an unsent comment's words are the same until all of them are gone. */
export function wordsState(text: string, comment: DocumentComment): WordsState {
  const states = comment.places.map(place => placeState(text, place))

  if (states.every(state => state === 'gone')) return 'gone'
  if (comment.status.kind === 'unsent') return 'same'
  return states.every(state => state === 'same') ? 'same' : 'changed'
}

/** Whether the words are still where they were picked, as the file may have been revised since. */
export const isInPlace = (text: string, place: CommentPlace) => text.slice(place.start, place.end) === place.quote

/** By their first place. */
export const inDocumentOrder = (comments: DocumentComment[]): DocumentComment[] =>
  [...comments].sort((a, b) => byStart(a.places[0]!, b.places[0]!))

/** What's lost when the document is removed, as a sentence, or null for nothing: the agent has the sent ones. */
export function removeWarning(unsent: number, writing: boolean): string | null {
  const comments = unsent === 1 ? 'unsent comment' : `${unsent} unsent comments`

  if (unsent > 0 && writing) return `Its ${comments} and the one you’re writing are deleted with it.`
  if (unsent > 0) return `Its ${comments} ${unsent === 1 ? 'is' : 'are'} deleted with it.`
  return writing ? 'The comment you’re writing is deleted with it.' : null
}

/** One line on where the comments stand, for the list. */
export function documentStatus(lastRound: { round: number } | null, comments: DocumentComment[]): string {
  const unsent = comments.filter(comment => comment.status.kind === 'unsent').length

  if (unsent > 0) return `${unsent} unsent`
  return lastRound ? `Round ${lastRound.round} sent` : 'No comments'
}
