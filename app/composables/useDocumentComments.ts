import { commentImageNames } from '@core/compose/attachments'
import {
  documentStatus,
  inDocumentOrder,
  NEW_COMMENT_ID,
  newComment,
  placeIn,
  resolved,
  sentInRound,
  withBody,
  withPlace,
  type CommentPlace,
  type DocumentComment,
} from '@core/documents/comments'
import { agentFeedback } from '@core/documents/feedback'
import type { SourceRange } from '@core/documents/sourceText'
import { plural } from '@core/domain/words'
import { nowIso } from '~/lib/time'
import { deleteCommentImages } from '~/platform/tauri'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { changeDocument, useDocuments } from './useDocuments'
import { usePreferences } from './usePreferences'
import { services } from './workspace/services'
import { documentComments, documents } from './workspace/state'

/** The comment being written, which is saved once it's added. */
export interface CommentDraft {
  documentId: string
  places: readonly CommentPlace[]
  body: string
}

/** One per document, by its id. */
const drafts = shallowRef<Record<string, CommentDraft>>({})
/** The comment whose words and card stand out, or `NEW_COMMENT_ID` for the one being written. */
const selectedId = ref<string | null>(null)
/** The cards folded or unfolded by hand, by comment. */
const folds = ref<Record<string, boolean>>({})
/** The text of the comments being edited, by comment. Kept here, as their cards come and go. */
const edits = ref<Record<string, string>>({})

const saveFailed = (message: string) => `Couldn’t save the comment: ${message}`
const deleteFailed = (message: string) => `Couldn’t delete the comment: ${message}`
const sendFailed = (message: string) => `Copied the comments, but couldn’t save the round: ${message}`
const settingFailed = (message: string) => `Couldn’t save the document: ${message}`

const allOf = (documentId: string) => documentComments.value.filter(comment => comment.documentId === documentId)
const unsentOf = (documentId: string) => allOf(documentId).filter(comment => comment.status.kind === 'unsent')
const resolvedOf = (documentId: string) => allOf(documentId).filter(comment => comment.status.kind === 'resolved')

const entryOf = (documentId: string) => documents.value.find(doc => doc.id === documentId)
const commentOf = (id: string) => documentComments.value.find(comment => comment.id === id)

/** The ones with a card: open, and resolved when the document shows them. */
function commentsOf(documentId: string): DocumentComment[] {
  const showResolved = entryOf(documentId)?.showResolved ?? false
  return inDocumentOrder(allOf(documentId).filter(comment => showResolved || comment.status.kind !== 'resolved'))
}

/** One line on where a document's comments stand. */
const statusOf = (documentId: string) => documentStatus(entryOf(documentId)?.lastRound ?? null, allOf(documentId))

const isFolded = (comment: DocumentComment) => folds.value[comment.id] ?? comment.status.kind === 'resolved'

function toggleFold(id: string) {
  const comment = commentOf(id)
  if (comment) folds.value = { ...folds.value, [id]: !isFolded(comment) }
}

const editOf = (id: string): string | null => edits.value[id] ?? null

function updateEdit(id: string, body: string) {
  edits.value = { ...edits.value, [id]: body }
}

function dropEdit(id: string) {
  const { [id]: _edit, ...otherEdits } = edits.value
  edits.value = otherEdits
}

/** Puts changed or new comments in place of what was there, once they're saved. */
function publish(changed: DocumentComment[]) {
  const ids = new Set(changed.map(comment => comment.id))
  documentComments.value = [...documentComments.value.filter(comment => !ids.has(comment.id)), ...changed]
}

async function save(comment: DocumentComment) {
  await services().store.saveDocumentComments([comment])
  publish([comment])
}

const draftOf = (documentId: string): CommentDraft | null => drafts.value[documentId] ?? null

/** Whether something's been written, which only adding or discarding it takes away. */
const isWriting = (documentId: string) => Boolean(draftOf(documentId)?.body.trim())

function updateDraft(documentId: string, body: string) {
  const draft = draftOf(documentId)
  if (draft) drafts.value = { ...drafts.value, [documentId]: { ...draft, body } }
}

function dropDraft(documentId: string) {
  const { [documentId]: _draft, ...otherDrafts } = drafts.value
  drafts.value = otherDrafts
  if (selectedId.value === NEW_COMMENT_ID) selectedId.value = null
}

/** For stories, which each start with nothing being written, edited, selected or folded. */
export function resetDocumentComments() {
  drafts.value = {}
  selectedId.value = null
  folds.value = {}
  edits.value = {}
}

/** The comments on documents: writing and changing them, and handing them to an agent in rounds. */
export function useDocumentComments() {
  const { contentOf, shortPathOf } = useDocuments()
  const { setDocumentMarksHidden } = usePreferences()
  const attempt = useAttempt()
  const copy = useCopy()

  /** The text on screen, which the places picked in it point into. */
  function textOf(documentId: string): string | null {
    const content = contentOf(documentId)
    return content.state === 'ready' ? content.text : null
  }

  function placeOn(documentId: string, range: SourceRange): CommentPlace | null {
    const text = textOf(documentId)
    return text === null ? null : placeIn(text, range)
  }

  /** Saves a comment with words just picked, and the text they're in. */
  async function savePicked(comment: DocumentComment) {
    const seenText = textOf(comment.documentId)
    if (entryOf(comment.documentId)?.seenText !== seenText) await changeDocument(comment.documentId, { seenText })
    await save(comment)
  }

  /** Starts a comment on the words picked, unless one's being written. Hidden comments show again for it. */
  function start(documentId: string, range: SourceRange) {
    const place = placeOn(documentId, range)
    if (!place || isWriting(documentId)) return

    drafts.value = { ...drafts.value, [documentId]: { documentId, places: [place], body: '' } }
    selectedId.value = NEW_COMMENT_ID
    void setDocumentMarksHidden(false)
  }

  async function addDraft(documentId: string) {
    const draft = draftOf(documentId)
    const place = draft?.places[0]
    if (!place || !draft.body.trim()) return

    const { body } = draft
    const comment = newComment({ id: crypto.randomUUID(), documentId, place, body: body.trim(), now: nowIso() })
    const saved = await attempt(() => savePicked(comment), saveFailed)
    if (!saved) return

    dropDraft(documentId)
    selectedId.value = comment.id
  }

  async function addPlace(commentId: string, range: SourceRange) {
    const comment = commentOf(commentId)
    const place = comment && placeOn(comment.documentId, range)
    if (!place) return

    await attempt(() => savePicked(withPlace(comment, place, nowIso())), saveFailed)
    selectedId.value = commentId
    void setDocumentMarksHidden(false)
  }

  async function edit(id: string, body: string) {
    const comment = commentOf(id)
    if (!comment) return

    const saved = await attempt(() => save(withBody(comment, body.trim(), nowIso())), saveFailed)
    if (saved) dropEdit(id)
  }

  async function resolve(id: string) {
    const comment = commentOf(id)
    if (!comment) return

    const saved = await attempt(() => save(resolved(comment, nowIso())), saveFailed)
    if (!saved) return

    // Shown again, it starts folded, even one that was unfolded by hand before.
    const { [id]: _fold, ...otherFolds } = folds.value
    folds.value = otherFolds
    if (selectedId.value === id) selectedId.value = null
  }

  async function remove(id: string) {
    const comment = commentOf(id)
    if (!comment) return
    const { documentId, body } = comment

    await attempt(async () => {
      await services().store.deleteDocumentComment(documentId, id)
      documentComments.value = documentComments.value.filter(other => other.id !== id)
      if (selectedId.value === id) selectedId.value = null
      dropEdit(id)

      await deleteCommentImages(documentId, commentImageNames(body, documentId))
    }, deleteFailed)
  }

  /** Copies the unsent comments and starts a round with them. Without the copy there's no round. */
  async function copyForAgent(documentId: string) {
    const entry = entryOf(documentId)
    const text = textOf(documentId)
    const comments = unsentOf(documentId)
    if (!entry || text === null || comments.length === 0) return

    const round = (entry.lastRound?.round ?? 0) + 1
    const feedback = agentFeedback({ path: shortPathOf(entry.path), round, text, comments })
    const copied = await copy(feedback, `${plural(comments.length, 'comment')} for round ${round}`, { showText: false })
    if (!copied) return

    const copiedAt = nowIso()
    const sent = sentInRound(comments, round, copiedAt)
    const sentEntry = { ...entry, lastRound: { round, copiedAt } }
    await attempt(async () => {
      await services().store.saveDocumentRound({ documentId, round, text, copiedAt }, sentEntry, sent)
      documents.value = documents.value.map(doc => (doc.id === documentId ? sentEntry : doc))
      publish(sent)
    }, sendFailed)
  }

  async function setShowResolved(documentId: string, shown: boolean) {
    await attempt(() => changeDocument(documentId, { showResolved: shown }), settingFailed)
  }

  return {
    commentsOf,
    statusOf,
    unsentCount: (documentId: string) => unsentOf(documentId).length,
    resolvedCount: (documentId: string) => resolvedOf(documentId).length,
    draftOf,
    isWriting,
    selectedId,
    isFolded,
    toggleFold,
    start,
    updateDraft,
    dropDraft,
    addDraft,
    addPlace,
    editOf,
    updateEdit,
    dropEdit,
    edit,
    resolve,
    remove,
    copyForAgent,
    setShowResolved,
  }
}
