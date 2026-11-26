import { parseGitDiff, parseLocalPr, remoteFor, type RawLocalPr } from '@adapters/git/localPr'
import {
  onHost,
  pushedSeenMarks,
  seenState,
  type SeenContext,
  type SeenState,
  type ViewedState,
} from '@core/domain/fileSeen'
import {
  contentKey,
  differingPaths,
  syncStatus,
  type FileChange,
  type FileSource,
  type SyncStatus,
} from '@core/domain/prFiles'
import { contentFor, type ContentCheck } from '@core/views/localSync'
import type { CommentPlace, PullRequest } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import { settledOf, withoutStaleChoices, type FoldChoice } from '@core/views/commentCollapse'
import {
  commentMenu as commentMenuOf,
  diffThreadsOf,
  shownThreads,
  threadCountsByPath,
  type CommentFilter,
  type CommentItem,
  type DiffThread,
} from '@core/views/diffComments'
import { filesOf, fileTree, seenProgress, treeRows } from '@core/views/fileTree'
import { nextMatching, stepItem } from '@core/views/navigation'
import { errorText } from '~/errorText'
import { gitDiff, gitFetchCommit, gitLocalPr, gitShowFile } from '~/platform/tauri'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

const SOURCE_SETTING = 'filesSource'
/** How many PRs looked at last are kept, to show again at once while they reload. */
const RECENT_SIZE = 20

export type Loaded<T> = { status: 'loading' } | { status: 'ready'; value: T } | { status: 'failed'; error: string }

export type LocalUnavailable = 'no_checkout' | 'no_branch' | 'no_base'

export interface LocalVersion {
  tip: string
  /** What the local branch is compared with. */
  mergeBase: string
  files: FileChange[]
  sync: SyncStatus
  /** How the local branch differs from the host's head, which may first take a fetch. */
  difference: Loaded<FileChange[]>
}

export type LocalFiles = Loaded<LocalVersion> | { status: 'unavailable'; reason: LocalUnavailable }

/** Everything about the files of the PR on screen. Another PR starts over. */
interface PrFiles {
  prKey: string
  headOid: string
  remote: Loaded<FileChange[]>
  local: LocalFiles
  viewed: Record<string, ViewedState>
  localMarks: Record<string, string>
}

const state = shallowRef<PrFiles | null>(null)
const preferredSource = shallowRef<FileSource>('remote')
const filter = ref('')
const hideSeen = ref(false)
const commentFilter = shallowRef<CommentFilter | null>(null)
/** What the viewer opened or closed by hand in the diff, by card key, for as long as the app runs. */
const foldChoices = shallowRef(new Map<string, FoldChoice>())
/** A new comment to bring into view and focus, once its file's diff shows it. */
const revealRequest = shallowRef<{ key: string } | null>(null)
const hideResolved = ref(false)
/** The file picked on each PR, by PR key. */
const pickedPaths = shallowRef<Record<string, string>>({})
/** The state of PRs left behind, by PR key and head. */
const recent = new Map<string, PrFiles>()
/** Only the newest load may write, so a slow one for a PR left behind can't. */
let loadCount = 0
/** The PR and head the newest load is for, while it runs. */
const loadingKey = shallowRef<string | null>(null)
let lastIndex = 0

const without = (record: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))

function update(load: number, changes: Partial<PrFiles>) {
  if (load === loadCount && state.value) state.value = { ...state.value, ...changes }
}

const recentKey = (prKey: string, headOid: string) => `${prKey}@${headOid}`

/** Remote files never change for a head, so ones already loaded for it are kept. */
async function remoteFiles(pr: PullRequest): Promise<FileChange[]> {
  const current = state.value
  if (current?.prKey === pr.key && current.headOid === pr.headOid && current.remote.status === 'ready')
    return current.remote.value
  return services().host.fetchPrFiles(pr.repo, pr.number)
}

/** Puts the PR on screen aside and brings back what was last known of this one, so it doesn't flash empty while it reloads. */
function switchTo(pr: PullRequest) {
  const leaving = state.value
  if (leaving) {
    recent.set(recentKey(leaving.prKey, leaving.headOid), leaving)
    if (recent.size > RECENT_SIZE) recent.delete(recent.keys().next().value!)
  }
  const key = recentKey(pr.key, pr.headOid)
  state.value = recent.get(key) ?? {
    prKey: pr.key,
    headOid: pr.headOid,
    remote: { status: 'loading' },
    local: { status: 'loading' },
    viewed: {},
    localMarks: {},
  }
  recent.delete(key)
}

async function loadRemote(pr: PullRequest, load: number): Promise<FileChange[] | null> {
  const { host, store } = services()
  try {
    const [files, viewed, localMarks] = await Promise.all([
      remoteFiles(pr),
      host.fetchViewedFiles(pr.nodeId),
      store.listFileSeen(pr.key),
    ])
    update(load, { remote: { status: 'ready', value: files }, viewed, localMarks })
    return files
  } catch (e) {
    update(load, { remote: { status: 'failed', error: errorText(e) } })
    return null
  }
}

/**
 * Brings the host's head commit into the checkout when it isn't there, which counting
 * commits and showing the difference need. It only adds objects, so it needs no asking.
 */
async function withRemoteHead(
  checkout: string,
  pr: PullRequest,
  raw: RawLocalPr,
): Promise<{ raw: RawLocalPr; fetchError: string | null }> {
  if (raw.counts !== null || raw.tip.trim() === pr.headOid) return { raw, fetchError: null }
  const remote = remoteFor(raw.remotes, pr.repo)
  if (!remote) return { raw, fetchError: `No remote in this checkout points at ${pr.repo}.` }
  try {
    await gitFetchCommit(checkout, remote, pr.headOid)
  } catch (e) {
    return { raw, fetchError: `Couldn’t fetch GitHub’s latest commit: ${errorText(e)}` }
  }
  return { raw: (await gitLocalPr(checkout, pr.headRef, pr.baseRef, pr.headOid)) ?? raw, fetchError: null }
}

interface LocalResult {
  checkout: string
  tip: string
  files: FileChange[]
  sync: SyncStatus
  fetchError: string | null
}

async function loadLocal(pr: PullRequest, load: number): Promise<LocalResult | null> {
  const checkout = useWorkspace().checkouts.value[pr.repo]
  const unavailable = (reason: LocalUnavailable) => {
    update(load, { local: { status: 'unavailable', reason } })
    return null
  }
  if (!checkout) return unavailable('no_checkout')

  try {
    const found = await gitLocalPr(checkout, pr.headRef, pr.baseRef, pr.headOid)
    if (!found) return unavailable('no_branch')
    const { raw, fetchError } = await withRemoteHead(checkout, pr, found)
    const local = parseLocalPr(raw)
    if (!local.mergeBase) return unavailable('no_base')

    const diff = await gitDiff(checkout, local.mergeBase, local.tip)
    if (diff === null) throw new Error('git couldn’t compare the branch with its base.')
    const files = parseGitDiff(diff)
    const sync = syncStatus(local.tip, pr.headOid, local.counts)

    // Loading again keeps what's on screen until the new difference is there.
    const previous = state.value?.local.status === 'ready' ? state.value.local.value.difference : null
    update(load, {
      local: {
        status: 'ready',
        value: {
          tip: local.tip,
          mergeBase: local.mergeBase,
          files,
          sync,
          difference: previous ?? { status: 'loading' },
        },
      },
    })
    return { checkout, tip: local.tip, files, sync, fetchError }
  } catch (e) {
    update(load, { local: { status: 'failed', error: errorText(e) } })
    return null
  }
}

const pathsOf = (files: FileChange[]) => files.flatMap(f => (f.previousPath ? [f.path, f.previousPath] : [f.path]))

/** From the host's head to the local tip, over the PR's own files, so a rebase doesn't bring in the base's changes. */
async function difference(
  pr: PullRequest,
  local: LocalResult,
  remote: FileChange[] | null,
): Promise<Loaded<FileChange[]>> {
  if (local.sync.kind === 'in_sync') return { status: 'ready', value: [] }
  if (local.sync.kind === 'unknown') {
    return { status: 'failed', error: local.fetchError ?? 'GitHub’s latest commit isn’t in this checkout.' }
  }
  const paths = [...new Set([...pathsOf(local.files), ...pathsOf(remote ?? [])])]
  if (!paths.length) return { status: 'ready', value: [] }
  const diff = await gitDiff(local.checkout, pr.headOid, local.tip, paths)
  return diff === null
    ? { status: 'failed', error: 'git couldn’t compare the branch with GitHub’s.' }
    : { status: 'ready', value: parseGitDiff(diff) }
}

const seenContext = computed<SeenContext>(() => {
  const current = state.value
  const remote = current?.remote.status === 'ready' ? current.remote.value : []
  return {
    remote: new Map(remote.map(file => [file.path, file])),
    viewed: current?.viewed ?? {},
    localMarks: current?.localMarks ?? {},
  }
})

/** Local marks on content a push has since put on the host go there, as the host keeps those. */
async function handOverPushedMarks(pr: PullRequest, load: number) {
  const { host, store } = services()
  for (const { path, viewedOnHost } of pushedSeenMarks(seenContext.value)) {
    try {
      if (!viewedOnHost) await host.setFileViewed(pr.nodeId, path, true)
      await store.setFileSeen(pr.key, path, null)
    } catch {
      // The mark stays here, where it still counts as seen, and goes on the next load.
      continue
    }
    const current = state.value
    if (!current) return
    update(load, { viewed: { ...current.viewed, [path]: 'viewed' }, localMarks: without(current.localMarks, path) })
  }
}

async function load(pr: PullRequest) {
  const current = ++loadCount
  loadingKey.value = recentKey(pr.key, pr.headOid)
  try {
    await loadAll(pr, current)
  } finally {
    // A load another one replaced leaves the key to that one.
    if (current === loadCount) loadingKey.value = null
  }
}

async function loadAll(pr: PullRequest, current: number) {
  if (state.value?.prKey !== pr.key || state.value.headOid !== pr.headOid) switchTo(pr)
  const [remote, local] = await Promise.all([loadRemote(pr, current), loadLocal(pr, current)])
  if (local) {
    const result = await difference(pr, local, remote).catch((e: unknown): Loaded<FileChange[]> => ({
      status: 'failed',
      error: errorText(e),
    }))
    const now = state.value?.local
    if (now?.status === 'ready')
      update(current, { local: { status: 'ready', value: { ...now.value, difference: result } } })
  }
  if (remote) await handOverPushedMarks(pr, current)
}

const shown = computed(() => {
  const { selection, prTab } = useWorkspace()
  return selection.value.kind === 'pr' && prTab.value === 'files'
})

const localVersion = computed(() => (state.value?.local.status === 'ready' ? state.value.local.value : null))

/** Paths whose local content differs from the host's, which needs no fetch: blob ids say it. */
const differing = computed(() => {
  const remote = state.value?.remote
  const local = localVersion.value
  return remote?.status === 'ready' && local ? differingPaths(remote.value, local.files) : new Set<string>()
})

/** Local and the difference only show something Remote doesn't when a file differs. */
const localDiffers = computed(() => differing.value.size > 0)

/** Whether the PR on screen changes the same files the same way locally as on remote, once both are in. */
const content = computed<ContentCheck | null>(() => {
  const { currentPr } = useWorkspace()
  const current = state.value
  const pr = currentPr.value
  if (!current || !pr || current.prKey !== pr.key || current.headOid !== pr.headOid) return null
  if (current.remote.status !== 'ready' || current.local.status !== 'ready') return null
  const files = differing.value.size
  return files ? { kind: 'differs', files } : { kind: 'same' }
})

/** The content check for the local tip `head` of the PR on screen, as its worktree has it. */
function contentAt(head: string): ContentCheck | null {
  const pr = useWorkspace().currentPr.value
  if (!pr) return null
  const tip = localVersion.value?.tip
  const known = tip && content.value ? { tip, content: content.value } : null
  return contentFor(head, known, loadingKey.value, recentKey(pr.key, pr.headOid))
}

/** Checks the content for `head`, also while the Files tab is closed, unless it's known. */
function checkContent(head: string) {
  const pr = useWorkspace().currentPr.value
  if (pr && !contentAt(head)) void load(pr)
}

/** What the viewer picked, unless the local branch has nothing else to show. */
const source = computed<FileSource>(() => {
  const preferred = preferredSource.value
  const current = state.value
  if (current?.local.status === 'unavailable' || current?.local.status === 'failed') return 'remote'
  // Until both are in, it isn't known yet, and the pick stays rather than jumping once it is.
  if (!current || current.remote.status === 'loading' || current.local.status === 'loading') return preferred
  if (!localDiffers.value) return 'remote'
  if (preferred === 'difference' && localVersion.value?.sync.kind === 'in_sync') return 'local'
  return preferred
})

const sourceFiles = computed<Loaded<FileChange[]>>(() => {
  const current = state.value
  if (!current) return { status: 'loading' }
  if (source.value === 'remote') return current.remote
  if (current.local.status !== 'ready') return current.local.status === 'failed' ? current.local : { status: 'loading' }
  return source.value === 'local'
    ? { status: 'ready', value: current.local.value.files }
    : current.local.value.difference
})

const files = computed(() => (sourceFiles.value.status === 'ready' ? sourceFiles.value.value : []))

/** The difference describes a change, not a version, so nothing in it is seen or not. */
function seenOf(file: FileChange): SeenState | null {
  return source.value === 'difference' ? null : seenState(file, seenContext.value)
}

/** Of the version being reviewed: GitHub's, or the local one, which the difference is about too. */
const progress = computed(() => {
  const reviewed = source.value === 'remote' ? files.value : (localVersion.value?.files ?? [])
  return seenProgress(reviewed, file => seenState(file, seenContext.value))
})

function folderKey(path: string) {
  return collapseKeys.fileFolder(state.value?.prKey ?? '', path)
}

const pickedPath = computed(() => (state.value && pickedPaths.value[state.value.prKey]) ?? null)

/** Every code thread of the PR on screen, before the Comments filter. */
const allDiffThreads = computed<DiffThread[]>(() => {
  const { snapshots, threads, viewer, policy } = useWorkspace()
  const snapshot = state.value && snapshots.value.get(state.value.prKey)
  return snapshot && viewer.value
    ? diffThreadsOf(snapshot, threads.value, viewer.value, policy.value.ignoredLogins)
    : []
})

const commentOptions = computed(() => {
  const { policy, viewer } = useWorkspace()
  return {
    filter: commentFilter.value,
    hideResolved: hideResolved.value,
    countedBots: policy.value.countedBots,
    viewerLogin: viewer.value?.login ?? '',
  }
})

const diffThreads = computed(() => shownThreads(allDiffThreads.value, commentOptions.value))
const commentMenu = computed(() => commentMenuOf(allDiffThreads.value, commentOptions.value))
const threadCounts = computed(() => threadCountsByPath(diffThreads.value))

/** Comments are about GitHub's version, so the difference shows none. */
const canComment = computed(() => source.value !== 'difference')

/** The comment filter only applies where comments show. */
const commentPaths = computed(() =>
  commentFilter.value && canComment.value ? new Set(diffThreads.value.map(t => t.path)) : null,
)

/** A person picked in the Comments menu took no part on this PR. */
const commentFilterMisses = computed(() => commentFilter.value?.kind === 'person' && !diffThreads.value.length)

/**
 * Locally, a file's new side has GitHub's line numbers only while its content is the same.
 * Its old side is the local merge base, which can differ from GitHub's.
 */
const showsInLocal = (place: CommentPlace | null) =>
  place !== null && (place.subject === 'file' || place.side === 'new')

/** Whether the version on screen can show a comment at this place of the file. */
function showsPlace(path: string, place: CommentPlace | null): boolean {
  if (source.value === 'remote') return true
  if (source.value === 'difference' || differing.value.has(path)) return false
  return showsInLocal(place)
}

function setFold(item: CommentItem, collapsed: boolean) {
  foldChoices.value = new Map(foldChoices.value).set(item.key, { collapsed, settled: settledOf(item) })
}

/** Comments can be written where they can show: in Local, only on files whose content is GitHub's. */
const canCommentOn = (path: string) => showsPlace(path, { subject: 'file' })

/** The file's threads the version on screen can place. */
function threadsShownFor(path: string): DiffThread[] {
  return diffThreads.value.filter(t => t.path === path && showsPlace(path, t.place))
}

/** The file's threads Local can't place, for pointing to Remote. */
function hiddenThreadCount(path: string): number {
  if (source.value !== 'local') return 0
  return diffThreads.value.filter(t => t.path === path).length - threadsShownFor(path).length
}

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

/**
 * Marks the host's version on the host, as its Viewed checkbox, and other content here.
 * The host's answer is waited for in the background, and a failure puts it back.
 */
async function setSeen(file: FileChange, seen: boolean) {
  const current = state.value
  const pr = useWorkspace().currentPr.value
  if (!current || !pr || pr.key !== current.prKey) return
  const { host, store } = services()

  if (!onHost(file, seenContext.value.remote)) {
    state.value = {
      ...current,
      localMarks: seen
        ? { ...current.localMarks, [file.path]: contentKey(file) }
        : without(current.localMarks, file.path),
    }
    await store.setFileSeen(pr.key, file.path, seen ? contentKey(file) : null)
    return
  }

  // A local mark on this same content, not handed over yet, would still say seen.
  const pendingMark = !seen && current.localMarks[file.path] === contentKey(file)
  const before = current.viewed[file.path] ?? 'unviewed'
  state.value = {
    ...current,
    viewed: { ...current.viewed, [file.path]: seen ? 'viewed' : 'unviewed' },
    localMarks: pendingMark ? without(current.localMarks, file.path) : current.localMarks,
  }

  try {
    if (pendingMark) await store.setFileSeen(pr.key, file.path, null)
    await host.setFileViewed(pr.nodeId, file.path, seen)
  } catch (e) {
    // The PR can have closed while this was waiting, which narrowing from before the await can't know.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (state.value?.prKey === pr.key)
      state.value = { ...state.value, viewed: { ...state.value.viewed, [file.path]: before } }
    throw e
  }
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

async function versionsOf(pr: PullRequest, from: FileSource): Promise<Versions> {
  if (from === 'remote') {
    const { host } = services()
    return {
      read: (commit, path) => host.fetchFileText(pr.repo, commit, path),
      from: await remoteBase(pr),
      to: pr.headOid,
    }
  }
  const local = localVersion.value
  const checkout = useWorkspace().checkouts.value[pr.repo]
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

async function setSource(next: FileSource) {
  preferredSource.value = next
  await services().store.setSetting(SOURCE_SETTING, next)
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

function reload() {
  const pr = useWorkspace().currentPr.value
  if (shown.value && pr) void load(pr)
}

let initialized = false

function init() {
  initialized = true
  whenReady(async () => {
    preferredSource.value = (await services().store.getSetting<FileSource>(SOURCE_SETTING)) ?? 'remote'
    const { currentPr, checkouts } = useWorkspace()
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
    // A state change clears what was chosen before it, or going back would bring the old choice back.
    watch(allDiffThreads, threads => {
      foldChoices.value = withoutStaleChoices(foldChoices.value, threads)
    })
  })
}

/** A PR's changed files in the Files tab: remote, local and how they differ, and which were seen. */
export function usePrFiles() {
  if (!initialized) init()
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
  }
}
