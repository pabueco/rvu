import { commentImageNames } from '@core/compose/attachments'
import {
  inDocumentOrder,
  NEW_COMMENT_ID,
  newComment,
  placeIn,
  removeWarning,
  resolved,
  sentInRound,
  withBody,
  withPlace,
  type DocumentComment,
  type DocumentRound,
} from '@core/documents/comments'
import { agentFeedback } from '@core/documents/feedback'
import type { SourceRange } from '@core/documents/sourceText'
import { commentsToCheck, documentStatus } from '@core/documents/yourTurn'
import { plural } from '@core/domain/words'
import { nowIso } from '~/lib/time'
import { deleteCommentImages } from '~/platform/tauri'
import { useAttempt } from './useAttempt'
import { useCommentWriting } from './useCommentWriting'
import { useCopy } from './useCopy'
import { changeDocument, commentsOn, useDocuments } from './useDocuments'
import { usePreferences } from './usePreferences'
import { services } from './workspace/services'
import { documentComments, documentRounds, documents } from './workspace/state'

/** The comment whose words and card stand out, or `NEW_COMMENT_ID` for the one being written. */
const selectedId = ref<string | null>(null)
/** The cards folded or unfolded by hand, by comment. */
const folds = ref<Record<string, boolean>>({})

const saveFailed = (message: string) => `Couldn’t save the comment: ${message}`
const deleteFailed = (message: string) => `Couldn’t delete the comment: ${message}`
const sendFailed = (message: string) => `Copied the comments, but couldn’t save the round: ${message}`
const settingFailed = (message: string) => `Couldn’t save the document: ${message}`

const unsentOf = (documentId: string) => commentsOn(documentId).filter(comment => comment.status.kind === 'unsent')
const resolvedOf = (documentId: string) => commentsOn(documentId).filter(comment => comment.status.kind === 'resolved')

const entryOf = (documentId: string) => documents.value.find(doc => doc.id === documentId)
const commentOf = (id: string) => documentComments.value.find(comment => comment.id === id)

/** The text a document's comments point into, which is the one on screen while it can be read. */
const commentedTextOf = (documentId: string): string => entryOf(documentId)?.seenText ?? ''

/** The ones with a card: open, and resolved when the document shows them. */
function commentsOf(documentId: string): DocumentComment[] {
  const showResolved = entryOf(documentId)?.showResolved ?? false
  return inDocumentOrder(commentsOn(documentId).filter(comment => showResolved || comment.status.kind !== 'resolved'))
}

/** One line on where a document's comments stand. */
function statusOf(documentId: string): string {
  const entry = entryOf(documentId)
  return entry ? documentStatus(entry, commentsOn(documentId)) : ''
}

/** How many of a document's comments had their words changed, for the user to look at. */
function toCheckCount(documentId: string): number {
  const entry = entryOf(documentId)
  return entry ? commentsToCheck(entry, commentsOn(documentId)) : 0
}

const isFolded = (comment: DocumentComment) => folds.value[comment.id] ?? comment.status.kind === 'resolved'

function toggleFold(id: string) {
  const comment = commentOf(id)
  if (comment) folds.value = { ...folds.value, [id]: !isFolded(comment) }
}

/** Puts changed or new comments in place of what was there. */
function publish(changed: DocumentComment[]) {
  const ids = new Set(changed.map(comment => comment.id))
  documentComments.value = [...documentComments.value.filter(comment => !ids.has(comment.id)), ...changed]
}

async function save(comment: DocumentComment) {
  await services().store.saveDocumentComments([comment])
  publish([comment])
}

/**
 * Sends the comments copied, as they are now, as the file may have been revised during the copy. Shown before it's
 * saved, so a revision that lands meanwhile builds on it.
 */
async function startRound(started: DocumentRound, copied: DocumentComment[]) {
  const { documentId, round, copiedAt } = started
  const entry = entryOf(documentId)
  if (!entry) return

  const copiedIds = new Set(copied.map(comment => comment.id))
  const stillUnsent = unsentOf(documentId).filter(comment => copiedIds.has(comment.id))
  const sent = sentInRound(stillUnsent, round, copiedAt)
  const sentEntry = { ...entry, lastRound: { round, copiedAt }, unread: false }

  documents.value = documents.value.map(doc => (doc.id === documentId ? sentEntry : doc))
  documentRounds.value = [...documentRounds.value.filter(other => other.documentId !== documentId), started]
  publish(sent)
  await services().store.saveDocumentRound(started, sentEntry, sent)
}

/** For stories, which each start with nothing selected or folded. */
export function resetDocumentComments() {
  selectedId.value = null
  folds.value = {}
}

/** The comments on documents: saving and changing them, and handing them to an agent in rounds. */
export function useDocumentComments() {
  const { contentOf, shortPathOf } = useDocuments()
  const { setDocumentMarksHidden } = usePreferences()
  const { draftOf, isWriting, startDraft, dropDraft, dropEdit } = useCommentWriting()
  const attempt = useAttempt()
  const copy = useCopy()

  /** The text on screen, which the places picked in it point into. */
  function textOf(documentId: string): string | null {
    const content = contentOf(documentId)
    return content.state === 'ready' ? content.text : null
  }

  /** Saves a comment with words just picked, and the text they're in. */
  async function savePicked(comment: DocumentComment, text: string) {
    // A document being commented on is one being worked on, so a temporary one joins the list.
    const entry = entryOf(comment.documentId)
    if (entry && (entry.seenText !== text || !entry.added)) {
      await changeDocument(comment.documentId, { seenText: text, added: true })
    }
    await save(comment)
  }

  /** Starts a comment on the words picked, or goes to the one being written. Hidden comments show again for it. */
  function start(documentId: string, range: SourceRange) {
    const text = textOf(documentId)
    const place = text === null ? null : placeIn(text, range)
    if (text === null || !place) return

    startDraft(documentId, place, text)
    selectedId.value = NEW_COMMENT_ID
    void setDocumentMarksHidden(false)
  }

  async function addDraft(documentId: string) {
    const draft = draftOf(documentId)
    const place = draft?.places[0]
    if (!place || !draft.body.trim()) return

    const { body, text } = draft
    const comment = newComment({ id: crypto.randomUUID(), documentId, place, body: body.trim(), now: nowIso() })
    const saved = await attempt(() => savePicked(comment, text), saveFailed)
    if (!saved) return

    dropDraft(documentId)
    selectedId.value = comment.id
  }

  async function addPlace(commentId: string, range: SourceRange) {
    const comment = commentOf(commentId)
    const text = comment ? textOf(comment.documentId) : null
    if (!comment || text === null) return

    const place = placeIn(text, range)
    if (!place) return

    await attempt(() => savePicked(withPlace(comment, text, place, nowIso()), text), saveFailed)
    selectedId.value = commentId
    void setDocumentMarksHidden(false)
  }

  async function edit(id: string, body: string) {
    const comment = commentOf(id)
    if (!comment) return

    const changed = withBody(comment, commentedTextOf(comment.documentId), body.trim(), nowIso())
    const saved = await attempt(() => save(changed), saveFailed)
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

    await attempt(() => startRound({ documentId, round, text, copiedAt: nowIso() }, comments), sendFailed)
  }

  async function setShowResolved(documentId: string, shown: boolean) {
    await attempt(() => changeDocument(documentId, { showResolved: shown }), settingFailed)
  }

  return {
    commentsOf,
    commentedTextOf,
    statusOf,
    toCheckCount,
    unsentCount: (documentId: string) => unsentOf(documentId).length,
    /** What removing the document would lose, or null for nothing. */
    removeWarningFor: (documentId: string) => removeWarning(unsentOf(documentId).length, isWriting(documentId)),
    resolvedCount: (documentId: string) => resolvedOf(documentId).length,
    selectedId,
    isFolded,
    toggleFold,
    start,
    addDraft,
    addPlace,
    edit,
    resolve,
    remove,
    copyForAgent,
    setShowResolved,
  }
}
