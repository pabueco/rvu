import { parseGitDiff, parseLocalPr, type RawLocalPr } from '@adapters/git/localPr'
import { pushedSeenMarks, type SeenContext, type ViewedState } from '@core/domain/fileSeen'
import {
  differingPaths,
  pathsOf,
  shownSource,
  syncStatus,
  type CommitCounts,
  type FileChange,
  type FileSource,
  type SyncStatus,
} from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import { contentFor, type ContentCheck } from '@core/views/localSync'
import { errorText } from '~/lib/errorText'
import { gitDiff, gitLocalPr } from '~/platform/tauri'
import { filesSourcePreference } from '../preferences/settings'
import { usePreferences } from '../usePreferences'
import { useWorkspace } from '../useWorkspace'
import { historyOf } from '../workspace/history'
import { services } from '../workspace/services'

/** How many PRs looked at last are kept, to show again at once while they reload. */
const RECENT_SIZE = 20

export type Loaded<T> = { status: 'loading' } | { status: 'ready'; value: T } | { status: 'failed'; error: string }

export type LocalUnavailable = 'no_checkout' | 'no_branch' | 'no_base'

interface LocalVersion {
  tip: string
  /** What the local branch is compared with. */
  mergeBase: string
  files: FileChange[]
  sync: SyncStatus
  /** Commits only one side has, when git could count them. */
  counts: CommitCounts | null
  /** How the local branch differs from the host's head, which may first take a fetch. */
  difference: Loaded<FileChange[]>
}

type LocalFiles = Loaded<LocalVersion> | { status: 'unavailable'; reason: LocalUnavailable }

/** Everything about the files of the PR on screen. Another PR starts over. */
export interface PrFiles {
  prKey: string
  headOid: string
  remote: Loaded<FileChange[]>
  local: LocalFiles
  viewed: Record<string, ViewedState>
  localMarks: Record<string, string>
}

export const state = shallowRef<PrFiles | null>(null)
const preferredSource = filesSourcePreference.ref
/** The state of PRs left behind, by PR key and head. */
const recent = new Map<string, PrFiles>()
/** Only the newest load may write, so a slow one for a PR left behind can't. */
let loadCount = 0
/** The PR and head the newest load is for, while it runs. */
const loadingKey = shallowRef<string | null>(null)

export const without = (record: Record<string, string>, key: string) =>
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
  try {
    const unserved = await historyOf(pr.repo).ensure([pr.headOid])
    if (unserved.size) return { raw, fetchError: 'Couldn’t fetch GitHub’s latest commit: GitHub doesn’t serve it.' }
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
  const checkout = usePreferences().checkouts.value[pr.repo]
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
          counts: local.counts,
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

/** Adds the difference to the local version once both versions' files are in. */
async function loadDifference(pr: PullRequest, load: number, local: LocalResult, remote: FileChange[] | null) {
  const result = await difference(pr, local, remote).catch((e: unknown): Loaded<FileChange[]> => ({
    status: 'failed',
    error: errorText(e),
  }))
  const now = state.value?.local
  if (now?.status === 'ready') update(load, { local: { status: 'ready', value: { ...now.value, difference: result } } })
}

export const seenContext = computed<SeenContext>(() => {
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
  // Once another load has begun, the marks on screen may be another PR's.
  if (load !== loadCount) return

  const { host, store } = services()
  for (const { path, viewedOnHost } of pushedSeenMarks(seenContext.value)) {
    if (load !== loadCount) return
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
  if (local) await loadDifference(pr, current, local, remote)
  if (remote) await handOverPushedMarks(pr, current)
}

/** A PR's Files tab, or a stack page's. */
export const shown = computed(() => tabOnScreen('files'))

/** Whether the files are needed on screen: on the Files tab, and on the Search tab, which searches them. */
export const needed = computed(() => shown.value || tabOnScreen('search'))

function tabOnScreen(tab: 'files' | 'search'): boolean {
  const { selection, prTab, stackTab } = useWorkspace()
  if (selection.value.kind === 'stack') return stackTab.value === tab
  return selection.value.kind === 'pr' && prTab.value === tab
}

export const localVersion = computed(() => (state.value?.local.status === 'ready' ? state.value.local.value : null))

/** Paths whose local content differs from the host's, which needs no fetch: blob ids say it. */
export const differing = computed(() => {
  // A stack's files are read from the checkout alone, and the loader's state may hold another PR.
  if (useWorkspace().currentSubject.value?.kind === 'stack') return new Set<string>()

  const remote = state.value?.remote
  const local = localVersion.value
  return remote?.status === 'ready' && local ? differingPaths(remote.value, local.files) : new Set<string>()
})

/** Local and the difference only show something Remote doesn't when a file differs. */
export const localDiffers = computed(() => differing.value.size > 0)

/** Whether the PR or stack on screen changes the same files the same way locally as on remote, once both are in. */
export const content = computed<ContentCheck | null>(() => {
  const { currentPr } = useWorkspace()
  const current = state.value
  const pr = currentPr.value
  if (!current || !pr || current.prKey !== pr.key || current.headOid !== pr.headOid) return null
  if (current.remote.status !== 'ready' || current.local.status !== 'ready') return null
  const files = differing.value.size
  return files ? { kind: 'differs', files } : { kind: 'same' }
})

/** The content check for the local tip `head` of the PR on screen, as its worktree has it. */
export function contentAt(head: string): ContentCheck | null {
  const pr = useWorkspace().currentPr.value
  if (!pr) return null
  const tip = localVersion.value?.tip
  const known = tip && content.value ? { tip, content: content.value } : null
  return contentFor(head, known, loadingKey.value, recentKey(pr.key, pr.headOid))
}

/** Checks the content for `head`, also while the Files tab is closed, unless it's known. */
export function checkContent(head: string) {
  const pr = useWorkspace().currentPr.value
  if (pr && !contentAt(head)) void load(pr)
}

/** The PR and head a remote-only load is running for. */
let remoteLoadingKey: string | null = null

/**
 * Loads only GitHub's files and Viewed marks, and the local seen marks, for the PR on screen,
 * unless they're in or on their way. No git work and no writes: the Files tab's own load does those.
 */
export function ensureRemoteLoaded() {
  const pr = useWorkspace().currentPr.value
  if (!pr) return

  const key = recentKey(pr.key, pr.headOid)
  const current = state.value
  const loaded = current?.prKey === pr.key && current.headOid === pr.headOid && current.remote.status === 'ready'
  if (loaded || loadingKey.value === key || remoteLoadingKey === key) return

  const load = ++loadCount
  // A full load this one replaces can't write any more, so it's no longer on its way.
  loadingKey.value = null
  remoteLoadingKey = key
  if (current?.prKey !== pr.key || current.headOid !== pr.headOid) switchTo(pr)

  void loadRemote(pr, load).finally(() => {
    if (remoteLoadingKey === key) remoteLoadingKey = null
  })
}

/** A PR page's files. A stack page reads its combined diff from the checkout, whatever thread is open on it. */
export function reload() {
  const { selection, currentPr } = useWorkspace()
  const pr = currentPr.value
  if (needed.value && pr && selection.value.kind === 'pr') void load(pr)
}

/** A stack's combined diff is only ever GitHub's heads, read from the checkout. */
export const source = computed<FileSource>(() => {
  if (useWorkspace().currentSubject.value?.kind === 'stack') return 'remote'

  const current = state.value
  return shownSource(
    preferredSource.value,
    current && { local: current.local.status, localSync: localVersion.value?.sync.kind ?? null },
  )
})

export const setSource = filesSourcePreference.set

export const sourceFiles = computed<Loaded<FileChange[]>>(() => {
  const current = state.value
  if (!current) return { status: 'loading' }
  if (source.value === 'remote') return current.remote
  if (current.local.status !== 'ready') return current.local.status === 'failed' ? current.local : { status: 'loading' }
  return source.value === 'local'
    ? { status: 'ready', value: current.local.value.files }
    : current.local.value.difference
})

export const files = computed(() => (sourceFiles.value.status === 'ready' ? sourceFiles.value.value : []))
