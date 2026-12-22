import {
  byOpened,
  cleanTypedPath,
  isMarkdownPath,
  shortPath,
  withOpened,
  type DocumentEntry,
  type Opening,
} from '@core/documents/documents'
import { documentGroups, isYourTurn } from '@core/documents/yourTurn'
import { dirOf, nameOf } from '@core/views/fileTree'
import { renderDocument } from '~/lib/documentMarkdown'
import { errorText } from '~/lib/errorText'
import { isStrayDrop } from '~/lib/strayDrops'
import { nowIso } from '~/lib/time'
import {
  chooseDocument,
  deleteAllCommentImages,
  DOCUMENT_NOT_FOUND,
  documentRead,
  documentsOpenDropped,
  documentsTakeOpened,
  homeFolder,
  onDocumentsOpened,
} from '~/platform/tauri'
import { useAttempt } from './useAttempt'
import { useCommentWriting } from './useCommentWriting'
import { useEditor } from './useEditor'
import { useWindowFocus } from './useWindowFocus'
import { takeRevision } from './workspace/documentRevisions'
import { select, stepToDocument } from './workspace/navigation'
import { services, whenReady } from './workspace/services'
import { documentComments, documentRounds, documents, selection } from './workspace/state'

/** Which documents the list shows: the ones added to it, or every one opened. */
export type DocumentsView = 'added' | 'history'

export type DocumentContent =
  { state: 'loading' } | { state: 'ready'; text: string; modifiedMs: number } | { state: 'error'; message: string }

type Attempt = ReturnType<typeof useAttempt>

const openFailed = (message: string) => `Couldn’t open the document: ${message}`
const revisionFailed = (message: string) => `Couldn’t save the document’s new text: ${message}`
const removeFailed = (message: string) => `Couldn’t remove the document: ${message}`
const addFailed = (message: string) => `Couldn’t add the document: ${message}`

/**
 * How often the document on screen is read again. A file left alone this long is settled: an agent writes one in
 * several goes, and comments carried to a half-written text would lose their words.
 */
const CHECK_EVERY_MS = 2000

/** The document picked beside the list. Not saved: after a restart the folder shows the newest. */
const pickedId = shallowRef<string | null>(null)
/** What each document read as when it was last shown, by id. */
const contents = shallowRef<Record<string, DocumentContent>>({})
/** The documents whose file was still being written when it was last read. */
const unsettledIds = new Set<string>()
/** The document that was the user's turn when they got to it. It keeps its place in the list until another is shown. */
const heldId = shallowRef<string | null>(null)
/** Null until known. */
const home = shallowRef<string | null>(null)
/** Whether the contents show beside the list. Not saved, but kept from one document to the next. */
const contentsOpen = ref(false)
/** Whether the text shows what changed since the last round. Not saved, but kept from one document to the next. */
const changesShown = ref(true)
/** Not saved: the list opens on Added. */
const view = ref<DocumentsView>('added')

/** All of a document's comments, also the resolved ones. */
export const commentsOn = (id: string) => documentComments.value.filter(comment => comment.documentId === id)

const addedDocuments = computed(() => documents.value.filter(doc => doc.added))
const groups = computed(() => documentGroups(addedDocuments.value, commentsOn, heldId.value))
/** The rows of the view on screen, which stepping and the keys move through too. */
const listed = computed(() =>
  view.value === 'added' ? [...groups.value.changed, ...groups.value.others] : byOpened(documents.value),
)
const yourTurnCount = computed(() => addedDocuments.value.filter(doc => isYourTurn(doc, commentsOn(doc.id))).length)

/**
 * The last opened of the view without one picked, not the list's first, which a change in the background can move.
 * A picked one shows even when it isn't in the view, as a link followed beside the list opens a temporary one.
 */
const openDocumentId = computed(() => {
  const picked = documents.value.some(doc => doc.id === pickedId.value) ? pickedId.value : null
  return picked ?? byOpened(listed.value)[0]?.id ?? null
})

const shownDocumentId = computed(() => {
  const current = selection.value
  if (current.kind === 'document') return current.id
  if (current.kind === 'folder' && current.id === 'documents') return openDocumentId.value
  return null
})

/** The last one sent to an agent, with the text as it was then. */
const lastRoundOf = (id: string) => documentRounds.value.find(round => round.documentId === id) ?? null

const contentOf = (id: string): DocumentContent => contents.value[id] ?? { state: 'loading' }

const shortPathOf = (path: string) => (home.value ? shortPath(path, home.value) : path)

/** Any document, in the view or not. */
export const findDocument = (id: string | null) => documents.value.find(doc => doc.id === id)

/** Beside the list, or in full view when one is already there, where it isn't a step to go back through. */
function show(id: string) {
  if (selection.value.kind === 'document') stepToDocument(id)
  else pickedId.value = id
}

function step(direction: 1 | -1) {
  const list = listed.value
  const index = list.findIndex(doc => doc.id === shownDocumentId.value)
  const next = list[index + direction]
  if (next) show(next.id)
}

/** A temporary opening keeps a document that was added in the list. */
async function openDocument(path: string, how: 'beside' | 'full', opening: Opening) {
  const { documents: next, id } = withOpened(documents.value, path, nowIso(), () => crypto.randomUUID(), opening)
  // Before saving, as a revision taken meanwhile would otherwise be undone.
  documents.value = next
  await services().store.saveDocument(next.find(doc => doc.id === id)!)

  if (how === 'full') {
    select({ kind: 'document', id })
    return
  }
  select({ kind: 'folder', id: 'documents' })
  pickedId.value = id
}

async function removeDocument(id: string) {
  await services().store.deleteDocument(id)
  documents.value = documents.value.filter(doc => doc.id !== id)
  documentComments.value = documentComments.value.filter(comment => comment.documentId !== id)
  documentRounds.value = documentRounds.value.filter(round => round.documentId !== id)

  const current = selection.value
  if (current.kind === 'document' && current.id === id) select({ kind: 'folder', id: 'documents' })

  await deleteAllCommentImages(id)
}

async function readContent(path: string): Promise<DocumentContent> {
  try {
    const { text, modifiedMs } = await documentRead(path)
    return { state: 'ready', text, modifiedMs }
  } catch (e) {
    const message = errorText(e)
    return { state: 'error', message: message === DOCUMENT_NOT_FOUND ? 'Can’t find this file.' : message }
  }
}

/** Why a typed path can't open, or null when it can. Read first, so a typo never lands in the list. */
async function typedPathProblem(path: string): Promise<string | null> {
  if (!isMarkdownPath(path)) return 'Only markdown files open here, ending in .md or .markdown.'

  const content = await readContent(path)
  return content.state === 'error' ? content.message : null
}

const isSettled = (modifiedMs: number) => Math.abs(Date.now() - modifiedMs) >= CHECK_EVERY_MS

function isUnchanged(before: DocumentContent | undefined, now: DocumentContent): boolean {
  if (before?.state === 'ready' && now.state === 'ready') {
    return before.text === now.text && before.modifiedMs === now.modifiedMs
  }
  return before?.state === 'error' && now.state === 'error' && before.message === now.message
}

function setContent(id: string, content: DocumentContent) {
  contents.value = { ...contents.value, [id]: content }
}

/** Reads a document's file and takes what's new in it. */
async function read(id: string) {
  const path = findDocument(id)?.path
  if (path === undefined) return

  const content = await readContent(path)
  const entry = findDocument(id)
  if (!entry) return

  if (content.state !== 'ready') {
    unsettledIds.delete(id)
    const isShown = id === shownDocumentId.value
    if (isShown && !isUnchanged(contents.value[id], content)) setContent(id, content)
    return
  }

  // Without comments there's nothing to carry wrongly, so it shows as it's written.
  const carriedText = entry.seenText ?? useCommentWriting().draftOf(id)?.text ?? null
  if (carriedText !== null && !isSettled(content.modifiedMs)) {
    unsettledIds.add(id)
    if (contents.value[id]?.state !== 'ready') setContent(id, { ...content, text: carriedText })
    return
  }

  unsettledIds.delete(id)
  if (isUnchanged(contents.value[id], content)) return

  // In one go with the comments, so the new text never shows with their old places.
  setContent(id, content)
  const { title } = renderDocument(content.text, path)
  const looking = id === shownDocumentId.value && useWindowFocus().value
  await takeRevision(id, { text: content.text, title }, looking)
}

/** Saves a change to a document. One that was removed in the meantime stays removed. */
export async function changeDocument(id: string, change: Partial<Omit<DocumentEntry, 'id' | 'path'>>) {
  const entry = findDocument(id)
  if (!entry) return

  const changed = { ...entry, ...change }
  documents.value = documents.value.map(doc => (doc.id === id ? changed : doc))
  await services().store.saveDocument(changed)
}

const hasMarkdown = (data: DataTransfer | null) => [...(data?.files ?? [])].some(file => isMarkdownPath(file.name))

/** Files opened with rvu from Finder, or dropped on its window or Dock icon, open in full view. */
async function openTaken() {
  for (const path of await documentsTakeOpened()) await openDocument(path, 'full', 'add')
}

/** The user has the document on screen, in a window with the focus. */
async function look(id: string) {
  const entry = findDocument(id)
  if (!entry) return

  if (isYourTurn(entry, commentsOn(id))) heldId.value = id
  if (entry.unread) await changeDocument(id, { unread: false })
}

let initialized = false

function init(attempt: Attempt) {
  if (initialized) return
  initialized = true

  const readAll = (ids: Iterable<string>) => {
    for (const id of ids) void attempt(() => read(id), revisionFailed)
  }
  const readShown = () => readAll(shownDocumentId.value ? [shownDocumentId.value] : [])
  /** So the count is right when the user comes back from the agent's terminal. */
  const readAllSent = () => readAll(documents.value.filter(doc => doc.lastRound).map(doc => doc.id))

  const windowFocused = useWindowFocus()
  // For the app's life, not the first caller's. Not on `whenReady`, which stories never reach, so they read too.
  effectScope(true).run(() => {
    watch(
      [shownDocumentId, windowFocused],
      ([id, focused]) => {
        if (id && id !== heldId.value) heldId.value = null
        if (id && focused) void attempt(() => look(id), revisionFailed)
        readShown()
      },
      { immediate: true },
    )
    watch(windowFocused, focused => {
      if (focused) readAllSent()
    })
  })
  setInterval(() => {
    readShown()
    readAll(unsettledIds)
  }, CHECK_EVERY_MS)

  // Not on `whenReady` either, so stories shorten paths too. Without it paths show in full, so a failure is only logged.
  homeFolder()
    .then(folder => (home.value = folder))
    .catch((e: unknown) => console.error('Couldn’t find the home folder', e))

  whenReady(async () => {
    // Listening before taking, so a file opened in between isn't left waiting.
    await onDocumentsOpened(() => void attempt(openTaken, openFailed))
    await openTaken()
    // The page only learns a dropped file's name, so the native side finds and opens it.
    document.addEventListener('drop', event => {
      if (isStrayDrop(event) && hasMarkdown(event.dataTransfer)) void attempt(documentsOpenDropped, openFailed)
    })
    readAllSent()
  })
}

/** For stories, which each start with nothing picked or read, and the contents closed. */
export function resetDocuments() {
  pickedId.value = null
  contents.value = {}
  unsettledIds.clear()
  heldId.value = null
  contentsOpen.value = false
  changesShown.value = true
  view.value = 'added'
}

/** The markdown files in the Documents folder: opening, showing and removing them. */
export function useDocuments() {
  const attempt = useAttempt()
  init(attempt)
  const editor = useEditor()

  /** Opens it temporarily: only History lists it, unless it was added already. */
  async function open(path: string, how: 'beside' | 'full') {
    await attempt(() => openDocument(path, how, 'temporary'), openFailed)
  }

  async function chooseAndOpen() {
    await attempt(async () => {
      const path = await chooseDocument()
      if (path) await openDocument(path, 'beside', 'add')
    }, openFailed)
  }

  /** Opens a typed or pasted path beside the list. Resolves to why it can't, for the dialog to say. */
  async function openTypedPath(typed: string): Promise<string | null> {
    const path = cleanTypedPath(typed, home.value)
    const problem = await typedPathProblem(path)
    if (problem) return problem

    await attempt(() => openDocument(path, 'beside', 'add'), openFailed)
    return null
  }

  async function add(id: string) {
    await attempt(() => changeDocument(id, { added: true }), addFailed)
  }

  async function remove(id: string) {
    await attempt(() => removeDocument(id), removeFailed)
  }

  async function openInEditor() {
    const shown = findDocument(shownDocumentId.value)
    if (shown) await editor.open({ folder: dirOf(shown.path), file: nameOf(shown.path) })
  }

  return {
    view,
    /** The added ones' groups. */
    groups,
    yourTurnCount,
    /** The rows of the view on screen. */
    documents: listed,
    findDocument,
    openDocumentId,
    shownDocumentId,
    contentsOpen,
    changesShown,
    contentOf,
    lastRoundOf,
    shortPathOf,
    open,
    add,
    chooseAndOpen,
    openTypedPath,
    show,
    step,
    remove,
    openInEditor,
  }
}
