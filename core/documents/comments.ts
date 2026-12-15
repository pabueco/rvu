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

/** Unsent again, so the new text goes out in the next round. */
export const withBody = (comment: DocumentComment, body: string, now: string): DocumentComment => ({
  ...comment,
  body,
  status: { kind: 'unsent' },
  updatedAt: now,
})

/** Unsent again, as what the comment is about changed. */
export const withPlace = (comment: DocumentComment, place: CommentPlace, now: string): DocumentComment => ({
  ...comment,
  places: [...comment.places, place].sort(byStart),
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
