import type { FileChange, FileSource } from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import { filesOf, sinceTree, treeRows, type FileTreeNode } from '@core/views/fileTree'
import { changedSince } from '@core/views/filesSince'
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
  reload,
  setSource,
  shown,
  source,
  sourceFiles,
  state,
} from './prFiles/load'
import { progress, seenOf, setSeen } from './prFiles/seen'
import { summaryChanges } from './usePrSummary'
import { useCollapsed } from './useCollapsed'
import { usePreferences } from './usePreferences'
import { historyOf } from './workspace/history'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { whenReady } from './workspace/services'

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

const unchangedKey = () => collapseKeys.unchangedFiles(state.value?.prKey ?? '')

const pickedPath = computed(() => (state.value && pickedPaths.value[state.value.prKey]) ?? null)

/** The files changed since the starting point, on Remote once the comparison is in. */
const changed = computed(() => (source.value === 'remote' ? changedSince(summaryChanges.value) : null))

const tree = computed(() =>
  sinceTree(
    files.value,
    {
      filter: filter.value,
      hideSeen: hideSeen.value && source.value !== 'difference',
      seenOf: file => seenOf(file) ?? 'unseen',
      keepPath: pickedPath.value,
      onlyPaths: commentPaths.value,
    },
    changed.value,
  ),
)

/** The files unchanged since the starting point start folded, and every folder open. */
function isFolded(node: Exclude<FileTreeNode, { kind: 'file' }>) {
  const { isCollapsed } = useCollapsed()
  if (node.kind === 'unchanged') return isCollapsed(unchangedKey(), true)
  return isCollapsed(folderKey(node.path), false)
}

const rows = computed(() => treeRows(tree.value, isFolded))

/** Whether the picked file is among those unchanged since the starting point, which start folded. */
const pickedIsUnchanged = computed(() => {
  const group = tree.value.find(node => node.kind === 'unchanged')
  if (!group) return false

  return filesOf(treeRows([group], () => false)).some(file => file.path === pickedPath.value)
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

async function versionsOf(pr: PullRequest, from: FileSource): Promise<Versions> {
  if (from === 'remote') {
    const history = historyOf(pr.repo)
    await history.ensure([pr.baseOid, pr.headOid])
    // GitHub's patches compare the head with where it parts from the base.
    return {
      read: (commit, path) => history.fileText(commit, path),
      from: await history.mergeBase(pr.baseOid, pr.headOid),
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
  // A file picked before the comparison came in, or one opened from a draft, mustn't be folded out of the list.
  watch(pickedIsUnchanged, unchanged => {
    if (unchanged) useCollapsed().expand(unchangedKey())
  })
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
    unchangedKey,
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
