import type { FileChange, FileSource } from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import { changedFiles, filesOf, seenProgress, sinceTree, treeRows, type FileTreeNode } from '@core/views/fileTree'
import { changedSince } from '@core/views/filesSince'
import { nextMatching, stepItem } from '@core/views/navigation'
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
  itemCounts,
  itemPaths,
  itemsShownFor,
  revealRequest,
  setFold,
  showsPlace,
  threadCounts,
  threadsShownFor,
} from './files/comments'
import { followItemsOnScreen } from './files/items'
import {
  checkContent,
  content,
  contentAt,
  differing,
  ensureRemoteLoaded,
  localDiffers,
  localVersion,
  needed,
  reload,
  setSource,
  shown,
  source,
  sourceFiles,
  state,
  type Loaded,
} from './files/load'
import { progress, seenOf, setSeen } from './files/seen'
import {
  loadStackFilesOnScreen,
  needsCheckout,
  placesOf,
  stackDiff,
  stackFileList,
  stackStats,
  stackSubject,
} from './files/stack'
import { summaryChanges } from './usePrSummary'
import { useCollapsed } from './useCollapsed'
import { usePreferences } from './usePreferences'
import { commitsOf, historyOf } from './workspace/history'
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
interface FilePick {
  path: string
  /** Opened from a draft, picked before the list split, or kept through a push: the unchanged files open for it. */
  opensGroup: boolean
}

/**
 * The file picked on each PR's head. A new push starts over, as the files it changed come first, unless a file is on
 * screen when it comes in.
 */
const picks = shallowRef<Record<string, FilePick>>({})
/**
 * The PR heads whose unchanged files were opened for a pick. Only for this session, as the
 * group starts folded on the next re-review (spec §6), and only the user's own toggle is kept.
 */
const openedForPick = shallowRef(new Set<string>())
let lastIndex = 0

interface ShownFiles {
  key: string
  head: string
  files: Loaded<FileChange[]>
}

/**
 * What the Files tab lists: a key to keep picks and folds by, the head, and the files. On a stack page,
 * its combined diff, as the PR loader's state may still hold the PR the page was opened from.
 */
const shownFiles = computed<ShownFiles | null>(() => {
  const stack = stackSubject.value
  // The comparison snapshot's head is the top PR's.
  if (stack) return { key: stack.key, head: stack.snapshot.pr.headOid, files: stackFileList.value }

  const current = state.value
  return current && { key: current.prKey, head: current.headOid, files: sourceFiles.value }
})

const shownList = computed(() => {
  const loaded = shownFiles.value?.files
  return loaded?.status === 'ready' ? loaded.value : []
})

/** Whether the shown files are still on their way. */
const filesLoading = computed(() => {
  const loaded = shownFiles.value?.files
  return !loaded || loaded.status === 'loading'
})

function folderKey(path: string) {
  return collapseKeys.fileFolder(shownFiles.value?.key ?? '', path)
}

const unchangedKey = () => collapseKeys.unchangedFiles(shownFiles.value?.key ?? '')

const headKey = (prKey: string, headOid: string) => `${prKey}@${headOid}`

/** The head on screen, which picks are kept by. */
const shownHead = computed(() => shownFiles.value && headKey(shownFiles.value.key, shownFiles.value.head))

const pick = computed<FilePick | null>(() => {
  const head = shownHead.value
  return head ? (picks.value[head] ?? null) : null
})
const pickedPath = computed(() => pick.value?.path ?? null)

/** The files changed since the starting point, on Remote once the comparison is in. */
const changed = computed(() => (source.value === 'remote' ? changedSince(summaryChanges.value) : null))

/** Seen of the files changed since the starting point, on Remote once compared. Null otherwise. */
const changedProgress = computed(() => {
  const paths = changed.value
  // `progress` is null while the files kept are another PR's.
  if (!paths || !progress.value) return null

  return seenProgress(changedFiles(shownList.value, paths), file => seenOf(file) ?? 'unseen')
})

/** The files of the PR on screen from GitHub, whichever version the tab shows, or of the stack on screen combined, once they're in. */
const remoteFiles = computed(() => {
  if (stackSubject.value) return stackDiff.value?.files ?? null

  const remote = state.value?.remote
  // `progress` is null while the files kept are another PR's.
  return progress.value && remote?.status === 'ready' ? remote.value : null
})

const tree = computed(() =>
  sinceTree(
    shownList.value,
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

const unchangedFolded = computed(() => {
  if (shownHead.value && openedForPick.value.has(shownHead.value)) return false
  return useCollapsed().isCollapsed(unchangedKey(), true)
})

/** Closing the group opened for a pick only undoes that, unless the user had opened it too. */
function toggleUnchanged() {
  const { isCollapsed, toggle } = useCollapsed()
  const head = shownHead.value

  if (head && openedForPick.value.has(head)) {
    const opened = new Set(openedForPick.value)
    opened.delete(head)
    openedForPick.value = opened
    if (isCollapsed(unchangedKey(), true)) return
  }

  toggle(unchangedKey(), true)
}

/** The files unchanged since the starting point start folded, and every folder open. */
function isFolded(node: Exclude<FileTreeNode, { kind: 'file' }>) {
  if (node.kind === 'unchanged') return unchangedFolded.value
  return useCollapsed().isCollapsed(folderKey(node.path), false)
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

/** The file on screen, and the head it's read at. Null while the Files tab isn't. */
const openFile = computed(() => {
  const subject = useWorkspace().currentSubject.value
  if (!shown.value || !subject) return null

  return { key: subject.key, head: subject.snapshot.pr.headOid, path: selectedFile.value?.path ?? null }
})

/** A push that comes in while a file is on screen leaves it there, as the viewer may be reading or writing in it. */
function keepOpenFileThroughPushes() {
  watch(openFile, (now, before) => {
    const isPush = now && before && now.key === before.key && now.head !== before.head
    if (!isPush || !before.path) return

    picks.value = { ...picks.value, [headKey(now.key, now.head)]: { path: before.path, opensGroup: true } }
  })
}

function select(path: string) {
  const head = shownHead.value
  if (!head) return
  lastIndex = Math.max(
    0,
    listedFiles.value.findIndex(file => file.path === path),
  )
  picks.value = { ...picks.value, [head]: { path, opensGroup: changed.value === null } }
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
  // Seen doesn't apply to the difference or a stack's diff, so there's nothing to mark or move on from.
  if (seenOf(file) === null) return

  const seen = seenOf(file) === 'seen'
  if (!seen && advance && file.path === selectedFile.value?.path) selectNextUnseen()
  await setSeen(file, !seen)
}

/** Where both versions of a file come from: the repo whose checkout reads them, and a commit for each. */
interface Versions {
  repo: string
  from: string
  to: string
}

async function versionsOf(pr: PullRequest, from: FileSource): Promise<Versions> {
  if (from === 'remote') {
    const { base, head } = await commitsOf(pr)
    return { repo: pr.repo, from: base, to: head }
  }
  const local = localVersion.value
  if (!local) throw new Error('The local branch isn’t loaded.')
  return { repo: pr.repo, from: from === 'local' ? local.mergeBase : pr.headOid, to: local.tip }
}

/** A stack's combined diff reads both versions in the checkout it was diffed in. */
function stackVersions(): Versions {
  const subject = stackSubject.value
  const diff = stackDiff.value
  if (!subject || !diff) throw new Error('This stack’s files are no longer open.')

  return { repo: subject.stack.repo, from: diff.base, to: diff.head }
}

/** The repo and the two commits the shown files are compared at. */
async function versionsOnScreen(): Promise<Versions> {
  if (stackSubject.value) return stackVersions()

  const pr = useWorkspace().currentPr.value
  if (!pr || pr.key !== state.value?.prKey) throw new Error('This PR is no longer open.')
  return versionsOf(pr, source.value)
}

/** Both versions of a changed file in full, for the version on screen, so its diff can show the lines around the changes. */
async function loadContents(file: FileChange): Promise<{ old: string; new: string }> {
  const { repo, from, to } = await versionsOnScreen()
  const history = historyOf(repo)
  const oldPath = file.previousPath ?? file.path
  const [old, next] = await Promise.all([history.fileText(from, oldPath), history.fileText(to, file.path)])
  if (old === null) throw new Error(`${oldPath} isn’t at ${from.slice(0, 7)}.`)
  if (next === null) throw new Error(`${file.path} isn’t at ${to.slice(0, 7)}.`)
  return { old, new: next }
}

/** Opens the PR's Files tab at `path`, with the files unchanged since the starting point opened if it's among them. */
function openFileIn(prKey: string, path: string) {
  const { select: selectPlace, prTab, currentPr } = useWorkspace()
  selectPlace({ kind: 'pr', prKey })
  prTab.value = 'files'
  const head = headKey(prKey, currentPr.value?.headOid ?? '')
  picks.value = { ...picks.value, [head]: { path, opensGroup: true } }
}

/** Opens a new comment's file on Remote, where it was written, and asks its diff to show it. */
async function reveal(prKey: string, path: string, key: string) {
  openFileIn(prKey, path)
  revealRequest.value = { key }
  await setSource('remote')
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  // For the app's life, not the first caller's.
  effectScope(true).run(() => {
    // A file opened from a draft, or picked before the comparison came in, mustn't be folded out of the list.
    // On each pick too, as another PR's, or the same file opened again, can be unchanged as well.
    watch([pickedIsUnchanged, pick], ([unchanged, picked]) => {
      const head = shownHead.value
      if (unchanged && head && picked?.opensGroup) openedForPick.value = new Set(openedForPick.value).add(head)
    })
    keepOpenFileThroughPushes()
    // Git alone reads a stack's files and follows items' lines, so neither has to wait for the services.
    loadStackFilesOnScreen()
    followItemsOnScreen()
  })
  whenReady(async () => {
    await filesSourcePreference.load()
    const { currentPr } = useWorkspace()
    const { checkouts } = usePreferences()
    watch(
      [
        needed,
        () => currentPr.value?.key,
        () => currentPr.value?.headOid,
        () => checkouts.value[currentPr.value?.repo ?? ''],
      ],
      ([isNeeded]) => {
        if (isNeeded) reload()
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

/** The Files tab's changed files: a PR's remote, local and how they differ, and which were seen, or a stack's combined diff. */
export function useFiles() {
  init()
  return {
    shown,
    state,
    source,
    setSource,
    sourceFiles,
    shownFiles,
    shownList,
    versionsOnScreen,
    filesLoading,
    localVersion,
    differing,
    localDiffers,
    content,
    contentAt,
    checkContent,
    rows,
    selectedFile,
    progress,
    changedProgress,
    remoteFiles,
    filter,
    hideSeen,
    wholeFiles,
    toggleWhole,
    commentFilter,
    hideResolved,
    diffThreads,
    commentMenu,
    threadCounts,
    itemCounts,
    itemPaths,
    revealRequest,
    reveal,
    openFileIn,
    foldChoices,
    setFold,
    showsPlace,
    canCommentOn,
    threadsShownFor,
    itemsShownFor,
    hiddenThreadCount,
    canComment,
    commentFilterMisses,
    folderKey,
    unchangedFolded,
    toggleUnchanged,
    seenOf,
    placesOf,
    stackStats,
    needsCheckout,
    select,
    step,
    selectNextUnseen,
    toggleSeen,
    loadContents,
    reload,
    ensureRemoteLoaded,
  }
}
