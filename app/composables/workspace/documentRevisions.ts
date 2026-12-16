import { sameWords } from '@core/documents/changes'
import { carriedComment, revisionOf } from '@core/documents/comments'
import { useCommentWriting } from '../useCommentWriting'
import { services } from './services'
import { documentComments, documents } from './state'

/**
 * A document's text as its file now has it: moves its comments and the one being written along, all in one go, and
 * then saves. `looking`: the user has it on screen.
 */
export async function takeRevision(id: string, read: { text: string; title: string }, looking: boolean) {
  const entry = documents.value.find(doc => doc.id === id)
  if (!entry) return

  const { text, title } = read
  const { seenText, lastRound } = entry
  const revision = seenText !== null && seenText !== text ? revisionOf(seenText, text) : null
  // Lines wrapped elsewhere are no news: the reader would have nothing to show for them.
  const isNews = revision !== null && lastRound !== null && !sameWords(revision.before, text)

  const revised = {
    ...entry,
    title,
    seenText: seenText === null ? null : text,
    unread: isNews ? !looking : entry.unread,
  }
  const comments = revision
    ? documentComments.value.map(comment => (comment.documentId === id ? carriedComment(comment, revision) : comment))
    : documentComments.value

  documents.value = documents.value.map(doc => (doc.id === id ? revised : doc))
  documentComments.value = comments
  useCommentWriting().carryDraft(id, text)

  if (!revision && entry.title === title) return
  await services().store.saveDocumentRevision(
    revised,
    comments.filter(comment => comment.documentId === id),
  )
}
