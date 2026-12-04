import type { FileChange, FileSource } from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import { filesOf, fileTree, treeRows } from '@core/views/fileTree'
import { nextMatching, stepItem } from '@core/views/navigation'
import { gitShowFile } from '~/platform/tauri'
import { filesSourcePreference } from './preferences/settings'
import {
  canComment,
  canCommentOn,
  commentFilter,
  commentFilterMisses,
  commentMenu,
  commentPaths,
  diffThreads,
  dropStaleFoldChoices,
  foldChoices,
  hiddenThreadCount,
  hideResolved,
  revealRequest,
  setFold,
  showsPlace,
  threadCounts,
  threadsShownFor,
} from './prFiles/comments'
import {
  checkContent,
  content,
  contentAt,
  differing,
  ensureRemoteLoaded,
  files,
  localDiffers,
  localVersion,
  recentKey,
  reload,
  setSource,
  shown,
  source,
  sourceFiles,
  state,
} from './prFiles/load'
import { progress, seenOf, setSeen } from './prFiles/seen'
import { useCollapsed } from './useCollapsed'
import { usePreferences } from './usePreferences'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

const filter = ref('')
const hideSeen = ref(false)
/** Files shown in full rather than as hunks, for as long as the app runs. */
const wholeFiles = ref(new Set<string>())

/** A new set each time, so whatever reads it updates. */
function toggleWhole(path: string) {
  const next = new Set(wholeFiles.value)
  if (!next.delete(path)) next.add(path)
  wholeFiles.value = next
}
/** The file picked on each PR, by PR key. */
const pickedPaths = shallowRef<Record<string, string>>({})
let lastIndex = 0

function folderKey(path: string) {
  return collapseKeys.fileFolder(state.value?.prKey ?? '', path)
}

const pickedPath = computed(() => (state.value && pickedPaths.value[state.value.prKey]) ?? null)

const tree = computed(() =>
  fileTree(files.value, {
    filter: filter.value,
    hideSeen: hideSeen.value && source.value !== 'difference',
    seenOf: file => seenOf(file) ?? 'unseen',
    keepPath: pickedPath.value,
    onlyPaths: commentPaths.value,
  }),
)

const rows = computed(() => {
  const { isCollapsed } = useCollapsed()
  return treeRows(tree.value, path => isCollapsed(folderKey(path), false))
})

const listedFiles = computed(() => filesOf(rows.value))

/** The one picked, or else the first one left to see. */
const selectedFile = computed<FileChange | null>(() => {
  const listed = listedFiles.value
  return (
    listed.find(file => file.path === pickedPath.value) ??
    listed.find(file => seenOf(file) !== 'seen') ??
    listed[0] ??
    null
  )
})

function select(path: string) {
  const prKey = state.value?.prKey
  if (!prKey) return
  lastIndex = Math.max(
    0,
    listedFiles.value.findIndex(file => file.path === path),
  )
  pickedPaths.value = { ...pickedPaths.value, [prKey]: path }
}

const keyOf = (file: FileChange) => file.path

function step(direction: 1 | -1) {
  const next = stepItem(
    { items: listedFiles.value, keyOf, currentKey: selectedFile.value?.path ?? null, lastIndex },
    direction,
  )
  if (next) select(next.path)
}

function selectNextUnseen() {
  const next = nextMatching(listedFiles.value, keyOf, selectedFile.value?.path ?? null, file => seenOf(file) !== 'seen')
  if (next) select(next.path)
}

/** Marking the open file goes on to the next one left to see, as reading through does. */
async function toggleSeen(file: FileChange, { advance }: { advance: boolean }) {
  const seen = seenOf(file) === 'seen'
  if (!seen && advance && file.path === selectedFile.value?.path) selectNextUnseen()
  await setSeen(file, !seen)
}

/** Where both versions of a file come from: a commit to read each at, and how to read one. */
interface Versions {
  read: (commit: string, path: string) => Promise<string | null>
  from: string
  to: string
}

/** The merge bases GitHub's patches compare with. A PR's head fixes its merge base, so they're kept by both. */
const remoteBases = new Map<string, Promise<string>>()

function remoteBase(pr: PullRequest): Promise<string> {
  const key = recentKey(pr.key, pr.headOid)
  const known = remoteBases.get(key)
  if (known) return known
  const base = services().host.fetchMergeBase(pr.repo, pr.baseRef, pr.headOid)
  remoteBases.set(key, base)
  base.catch(() => remoteBases.delete(key))
  return base
}

/** Files read from GitHub. A file at a commit never changes, so they're kept for as long as the app runs. */
const remoteFiles = new Map<string, Promise<string | null>>()

function remoteFile(repo: string, commit: string, path: string): Promise<string | null> {
  const key = `${repo}@${commit}:${path}`
  const known = remoteFiles.get(key)
  if (known) return known
  const text = services().host.fetchFileText(repo, commit, path)
  remoteFiles.set(key, text)
  text.catch(() => remoteFiles.delete(key))
  return text
}

async function versionsOf(pr: PullRequest, from: FileSource): Promise<Versions> {
  if (from === 'remote') {
    return {
      read: (commit, path) => remoteFile(pr.repo, commit, path),
      from: await remoteBase(pr),
      to: pr.headOid,
    }
  }
  const local = localVersion.value
  const checkout = usePreferences().checkouts.value[pr.repo]
  if (!local || !checkout) throw new Error('The local branch isn’t loaded.')
  const read = (commit: string, path: string) => gitShowFile(checkout, commit, path)
  return from === 'local' ? { read, from: local.mergeBase, to: local.tip } : { read, from: pr.headOid, to: local.tip }
}

/** Both versions of a changed file in full, for the version on screen, so its diff can show the lines around the changes. */
async function loadContents(file: FileChange): Promise<{ old: string; new: string }> {
  const pr = useWorkspace().currentPr.value
  if (!pr || pr.key !== state.value?.prKey) throw new Error('This PR is no longer open.')
  const { read, from, to } = await versionsOf(pr, source.value)
  const oldPath = file.previousPath ?? file.path
  const [old, next] = await Promise.all([read(from, oldPath), read(to, file.path)])
  if (old === null) throw new Error(`${oldPath} isn’t at ${from.slice(0, 7)}.`)
  if (next === null) throw new Error(`${file.path} isn’t at ${to.slice(0, 7)}.`)
  return { old, new: next }
}

/** Opens a new comment's file on Remote, where it was written, and asks its diff to show it. */
async function reveal(prKey: string, path: string, key: string) {
  const { select: selectPlace, prTab } = useWorkspace()
  selectPlace({ kind: 'pr', prKey })
  prTab.value = 'files'
  pickedPaths.value = { ...pickedPaths.value, [prKey]: path }
  revealRequest.value = { key }
  await setSource('remote')
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(async () => {
    await filesSourcePreference.load()
    const { currentPr } = useWorkspace()
    const { checkouts } = usePreferences()
    watch(
      [
        shown,
        () => currentPr.value?.key,
        () => currentPr.value?.headOid,
        () => checkouts.value[currentPr.value?.repo ?? ''],
      ],
      ([isShown]) => {
        if (isShown) reload()
      },
      { immediate: true },
    )
    // Commits made in a terminal or an editor show up when the viewer comes back.
    watch(useWindowFocus(), focused => {
      if (focused) reload()
    })
    dropStaleFoldChoices()
  })
}

/** A PR's changed files in the Files tab: remote, local and how they differ, and which were seen. */
export function usePrFiles() {
  init()
  return {
    shown,
    state,
    source,
    setSource,
    sourceFiles,
    localVersion,
    differing,
    localDiffers,
    content,
    contentAt,
    checkContent,
    rows,
    selectedFile,
    progress,
    filter,
    hideSeen,
    wholeFiles,
    toggleWhole,
    commentFilter,
    hideResolved,
    diffThreads,
    commentMenu,
    threadCounts,
    revealRequest,
    reveal,
    foldChoices,
    setFold,
    showsPlace,
    canCommentOn,
    threadsShownFor,
    hiddenThreadCount,
    canComment,
    commentFilterMisses,
    folderKey,
    seenOf,
    select,
    step,
    selectNextUnseen,
    toggleSeen,
    loadContents,
    reload,
    ensureRemoteLoaded,
  }
}
