import {
  byOpened,
  cleanTypedPath,
  isMarkdownPath,
  shortPath,
  withOpened,
  type DocumentEntry,
} from '@core/documents/documents'
import { dirOf, nameOf } from '@core/views/fileTree'
import { renderDocument } from '~/lib/documentMarkdown'
import { errorText } from '~/lib/errorText'
import { nowIso } from '~/lib/time'
import {
  chooseDocument,
  deleteAllCommentImages,
  DOCUMENT_NOT_FOUND,
  documentRead,
  documentsTakeOpened,
  homeFolder,
  onDocumentsOpened,
} from '~/platform/tauri'
import { useAttempt } from './useAttempt'
import { useEditor } from './useEditor'
import { useWindowFocus } from './useWindowFocus'
import { select, stepToDocument } from './workspace/navigation'
import { services, whenReady } from './workspace/services'
import { documentComments, documentRounds, documents, selection } from './workspace/state'

export type DocumentContent =
  { state: 'loading' } | { state: 'ready'; text: string; modifiedMs: number } | { state: 'error'; message: string }

type Attempt = ReturnType<typeof useAttempt>

const openFailed = (message: string) => `Couldn’t open the document: ${message}`
const titleFailed = (message: string) => `Couldn’t save the document’s title: ${message}`
const removeFailed = (message: string) => `Couldn’t remove the document: ${message}`

/** The document picked beside the list. Not saved: after a restart the folder shows the newest. */
const pickedId = shallowRef<string | null>(null)
/** What each document read as when it was last shown, by id. */
const contents = shallowRef<Record<string, DocumentContent>>({})
/** Null until known. */
const home = shallowRef<string | null>(null)
/** Whether the contents show beside the list. Not saved, but kept from one document to the next. */
const contentsOpen = ref(false)

const sorted = computed(() => byOpened(documents.value))

const openDocumentId = computed(() => {
  const picked = documents.value.some(doc => doc.id === pickedId.value) ? pickedId.value : null
  return picked ?? sorted.value[0]?.id ?? null
})

const shownDocumentId = computed(() => {
  const current = selection.value
  if (current.kind === 'document') return current.id
  if (current.kind === 'folder' && current.id === 'documents') return openDocumentId.value
  return null
})

const contentOf = (id: string): DocumentContent => contents.value[id] ?? { state: 'loading' }

const shortPathOf = (path: string) => (home.value ? shortPath(path, home.value) : path)

const findDocument = (id: string | null) => documents.value.find(doc => doc.id === id)

/** Beside the list, or in full view when one is already there, where it isn't a step to go back through. */
function show(id: string) {
  if (selection.value.kind === 'document') stepToDocument(id)
  else pickedId.value = id
}

function step(direction: 1 | -1) {
  const list = sorted.value
  const index = list.findIndex(doc => doc.id === shownDocumentId.value)
  const next = list[index + direction]
  if (next) show(next.id)
}

async function openDocument(path: string, how: 'beside' | 'full') {
  const { documents: next, id } = withOpened(documents.value, path, nowIso(), () => crypto.randomUUID())
  await services().store.saveDocument(next.find(doc => doc.id === id)!)
  documents.value = next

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

/** Keeps what's on screen while the file is unchanged, and the title in step with its text. */
async function read(id: string) {
  const entry = findDocument(id)
  if (!entry) return

  const content = await readContent(entry.path)
  const before = contents.value[id]
  const unchanged = content.state === 'ready' && before?.state === 'ready' && before.modifiedMs === content.modifiedMs
  if (unchanged) return
  contents.value = { ...contents.value, [id]: content }

  if (content.state === 'ready') await saveTitle(id, renderDocument(content.text, entry.path).title)
}

async function saveTitle(id: string, title: string) {
  if (findDocument(id)?.title !== title) await changeDocument(id, { title })
}

/** Saves a change to a document. One that was removed in the meantime stays removed. */
export async function changeDocument(id: string, change: Partial<Omit<DocumentEntry, 'id' | 'path'>>) {
  const entry = findDocument(id)
  if (!entry) return

  const changed = { ...entry, ...change }
  documents.value = documents.value.map(doc => (doc.id === id ? changed : doc))
  await services().store.saveDocument(changed)
}

/** Files opened with rvu from Finder, or dropped on its Dock icon, open in full view. */
async function openTaken() {
  for (const path of await documentsTakeOpened()) await openDocument(path, 'full')
}

let initialized = false

function init(attempt: Attempt) {
  if (initialized) return
  initialized = true

  const readShown = () => {
    const id = shownDocumentId.value
    if (id) void attempt(() => read(id), titleFailed)
  }
  // For the app's life, not the first caller's. Not on `whenReady`, which stories never reach, so they read too.
  effectScope(true).run(() => {
    watch(shownDocumentId, readShown, { immediate: true })
    // The file may have been edited while the viewer was away.
    watch(useWindowFocus(), focused => {
      if (focused) readShown()
    })
  })

  // Not on `whenReady` either, so stories shorten paths too. Without it paths show in full, so a failure is only logged.
  homeFolder()
    .then(folder => (home.value = folder))
    .catch((e: unknown) => console.error('Couldn’t find the home folder', e))

  whenReady(async () => {
    // Listening before taking, so a file opened in between isn't left waiting.
    await onDocumentsOpened(() => void attempt(openTaken, openFailed))
    await openTaken()
  })
}

/** For stories, which each start with nothing picked or read, and the contents closed. */
export function resetDocuments() {
  pickedId.value = null
  contents.value = {}
  contentsOpen.value = false
}

/** The markdown files in the Documents folder: opening, showing and removing them. */
export function useDocuments() {
  const attempt = useAttempt()
  init(attempt)
  const editor = useEditor()

  async function open(path: string, how: 'beside' | 'full') {
    await attempt(() => openDocument(path, how), openFailed)
  }

  async function chooseAndOpen() {
    await attempt(async () => {
      const path = await chooseDocument()
      if (path) await openDocument(path, 'beside')
    }, openFailed)
  }

  /** Opens a typed or pasted path beside the list. Resolves to why it can't, for the dialog to say. */
  async function openTypedPath(typed: string): Promise<string | null> {
    const path = cleanTypedPath(typed, home.value)
    const problem = await typedPathProblem(path)
    if (problem) return problem

    await open(path, 'beside')
    return null
  }

  async function remove(id: string) {
    await attempt(() => removeDocument(id), removeFailed)
  }

  async function openInEditor() {
    const shown = findDocument(shownDocumentId.value)
    if (shown) await editor.open({ folder: dirOf(shown.path), file: nameOf(shown.path) })
  }

  return {
    documents: sorted,
    openDocumentId,
    shownDocumentId,
    contentsOpen,
    contentOf,
    shortPathOf,
    open,
    chooseAndOpen,
    openTypedPath,
    show,
    step,
    remove,
    openInEditor,
  }
}
