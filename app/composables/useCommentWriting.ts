import type { CommentPlace } from '@core/documents/comments'

/** The comment being written on a document, which is saved once it's added. */
export interface CommentDraft {
  documentId: string
  places: readonly CommentPlace[]
  body: string
}

/** One per document, by its id. */
const drafts = shallowRef<Record<string, CommentDraft>>({})
/** The text of the comments being edited, by comment. */
const edits = shallowRef<Record<string, string>>({})

const draftOf = (documentId: string): CommentDraft | null => drafts.value[documentId] ?? null

/** Whether the new comment has text, which only adding or discarding it takes away. */
const isWriting = (documentId: string) => Boolean(draftOf(documentId)?.body.trim())

/** Starts a comment on these words, unless one with text is still there. */
function startDraft(documentId: string, place: CommentPlace) {
  if (isWriting(documentId)) return
  drafts.value = { ...drafts.value, [documentId]: { documentId, places: [place], body: '' } }
}

function updateDraft(documentId: string, body: string) {
  const draft = draftOf(documentId)
  if (draft) drafts.value = { ...drafts.value, [documentId]: { ...draft, body } }
}

function dropDraft(documentId: string) {
  const { [documentId]: _draft, ...otherDrafts } = drafts.value
  drafts.value = otherDrafts
}

const editOf = (commentId: string): string | null => edits.value[commentId] ?? null

function updateEdit(commentId: string, body: string) {
  edits.value = { ...edits.value, [commentId]: body }
}

function dropEdit(commentId: string) {
  const { [commentId]: _edit, ...otherEdits } = edits.value
  edits.value = otherEdits
}

/** For stories, which each start with nothing being written. */
export function resetCommentWriting() {
  drafts.value = {}
  edits.value = {}
}

/** The text typed into comments on documents and not saved yet. Kept out of the cards, as those come and go. */
export function useCommentWriting() {
  return { draftOf, isWriting, startDraft, updateDraft, dropDraft, editOf, updateEdit, dropEdit }
}
