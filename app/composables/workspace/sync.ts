import { parseBranchSummary } from '@adapters/git/branchSummary'
import { localBranchesFromGtState } from '@adapters/graphite/state'
import type { LocalBranch, PullSnapshot } from '@core/domain/types'
import type { SyncProgress } from '@core/sync/engine'
import { HostError } from '@core/sync/interfaces'
import { nextDelayMs } from '@core/sync/schedule'
import { openHeadRefs } from '@core/views/sidebar'
import { errorText } from '~/lib/errorText'
import { gitBranchSummary, gtState } from '~/platform/tauri'
import { REFOCUS_AFTER_MS } from '~/lib/time'
import { pruneCollapsedGroups } from '../collapsed/overrides'
import { usePreferences } from '../usePreferences'
import { services } from './services'
import {
  failure,
  graphiteCheckouts,
  localBranches,
  phase,
  prLoad,
  rateBudgets,
  refreshingPr,
  reloading,
  repos,
  type RepoSyncState,
  snapshots,
  syncStates,
} from './state'
import { currentPr } from './views'

const { checkouts } = usePreferences()

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const failures = new Map<string, number>()
let focused = true
const branchesCheckedAt = new Map<string, number>()
const BRANCHES_INTERVAL_MS = 5 * 60_000

const idleState = (): RepoSyncState => ({
  syncing: false,
  pending: 0,
  lastSyncedAt: null,
  error: null,
  offline: false,
  nextSyncAt: null,
  progress: null,
})

export function publish(changed: PullSnapshot[]) {
  const next = new Map(snapshots.value)
  for (const s of changed) next.set(s.pr.key, s)
  snapshots.value = next
}

function stateOf(repo: string): RepoSyncState {
  // Read it back after assigning: `??=` evaluates to the raw object, and changes
  // to that wouldn't reach the UI. Only the read goes through the reactive proxy.
  syncStates.value[repo] ??= idleState()
  return syncStates.value[repo]
}

/** For the engine's reports. Only an initial sync's progress is kept, and only until it's done. */
export function recordProgress(progress: SyncProgress) {
  const { repo, stage, done, total } = progress
  const state = stateOf(repo)
  state.pending = stage === 'threads' && total !== null ? total - done : 0
  // The polls after an initial sync report too, and mustn't move a finished bar back.
  if (state.progress && state.progress.stage !== 'done') state.progress = progress
}

function schedule(repo: string, error: unknown = null) {
  const { host } = services()
  clearTimeout(timers.get(repo))
  const delay = nextDelayMs({
    focused,
    consecutiveFailures: failures.get(repo) ?? 0,
    lastError: error,
    budget: host.budget(),
    now: Date.now(),
  })
  timers.set(
    repo,
    setTimeout(() => void syncRepo(repo), delay),
  )
  stateOf(repo).nextSyncAt = Date.now() + delay
}

/** Optional, and only for a repo with a checkout set up for Graphite. */
export async function refreshLocalBranches(repo: string, force = false) {
  // `gt` is a whole process, and local branches don't change that often.
  const last = branchesCheckedAt.get(repo) ?? 0
  if (!force && Date.now() - last < BRANCHES_INTERVAL_MS) return
  branchesCheckedAt.set(repo, Date.now())

  const checkout = checkouts.value[repo]
  const raw = checkout ? await gtState(checkout).catch(() => null) : null
  if (Boolean(raw) !== Boolean(graphiteCheckouts.value[repo])) {
    graphiteCheckouts.value = { ...graphiteCheckouts.value, [repo]: Boolean(raw) }
  }
  const openHeads = openHeadRefs([...snapshots.value.values()].filter(s => s.pr.repo === repo))
  const branches: LocalBranch[] = []
  // One at a time, because each is two `git` processes and most repos have few of these.
  for (const { name, base } of localBranchesFromGtState(raw)) {
    const summary =
      checkout && base && !openHeads.has(name) ? await gitBranchSummary(checkout, name, base).catch(() => null) : null
    branches.push({ name, ...parseBranchSummary(summary) })
  }
  if (JSON.stringify(branches) !== JSON.stringify(localBranches.value[repo] ?? [])) {
    localBranches.value = { ...localBranches.value, [repo]: branches }
  }
}

/** Only after a sync worked, so a failed load can't make every PR look closed. */
export function forgetClosedGroups(syncedRepo?: string) {
  const openPrKeys = new Map<string, Set<string>>()
  if (syncedRepo) {
    const open = [...snapshots.value.values()].filter(s => s.pr.repo === syncedRepo && s.pr.status === 'open')
    openPrKeys.set(syncedRepo, new Set(open.map(s => s.pr.key)))
  }
  pruneCollapsedGroups({ repos: repos.value, openPrKeys })
}

/**
 * With `initial`, the sync shows its progress and reads checks before it ends. A repo whose
 * initial sync hasn't reached `done` keeps syncing that way, whoever starts the next one,
 * so a scheduled retry after a failure still finishes the bar.
 */
export async function syncRepo(repo: string, options: { force?: boolean; initial?: boolean } = {}) {
  const { force = false } = options
  const { host, engine } = services()
  if (!repos.value.includes(repo)) return
  void refreshLocalBranches(repo, force)
  const state = stateOf(repo)
  const unfinished = state.progress !== null && state.progress.stage !== 'done'
  const initial = Boolean(options.initial) || unfinished
  state.syncing = true
  // Only a fresh start resets the bar. Carrying on, as a focus refresh joining a running
  // initial sync does, would move it backwards.
  if (options.initial) state.progress = { repo, stage: 'listing', done: 0, total: null }
  let error: unknown = null
  try {
    await engine.sync(repo, { initial })
    forgetClosedGroups(repo)
    // Nothing is wrong with the sync if this fails, and the next poll tries again.
    if (currentPr.value?.repo === repo) await engine.refreshSignals(currentPr.value.key).catch(() => {})
    // An initial sync has read the checks already.
    if (!initial) void engine.sweepSignals(repo).catch(() => {})
    failures.delete(repo)
    state.lastSyncedAt = Date.now()
    state.error = null
    state.offline = false
  } catch (e) {
    error = e
    failures.set(repo, (failures.get(repo) ?? 0) + 1)
    state.offline = e instanceof HostError && e.kind === 'network'
    state.error = errorText(e)
    if (e instanceof HostError && e.kind === 'auth') authFailed(e.message)
  } finally {
    state.syncing = false
    rateBudgets.value = host.allBudgets()
  }
  schedule(repo, error)
}

/**
 * Everything now, rather than when its interval comes up. Fetches data and leaves the
 * page alone, so an open editor keeps its state. The open PR is read outright, since
 * reactions and edits move nothing a poll would notice.
 */
export async function reload() {
  const { engine } = services()
  if (reloading.value) return
  reloading.value = true
  const open = currentPr.value?.key
  try {
    await Promise.all([
      open ? engine.refresh(open).catch(() => {}) : null,
      ...repos.value.map(async repo => {
        engine.expireSweeps(repo)
        await syncRepo(repo, { force: true })
        await engine.sweepSignals(repo).catch(() => {})
      }),
    ])
  } finally {
    reloading.value = false
  }
}

/** What's on screen, now: the open PR's threads, checks and review state. Everything without one. */
export async function refreshCurrentPr() {
  const { engine } = services()
  const pr = currentPr.value
  if (!pr) return reload()
  if (refreshingPr.value !== null) return
  refreshingPr.value = pr.number
  try {
    await engine.refresh(pr.key)
    // After the refresh, so the snapshot it writes can't overwrite fresher signals.
    await engine.refreshSignals(pr.key)
  } finally {
    refreshingPr.value = null
  }
}

export function stopSyncing(repo: string) {
  clearTimeout(timers.get(repo))
  timers.delete(repo)
  failures.delete(repo)
}

/** For when someone has just looked, and old data would be misleading. */
export function refreshIfStale() {
  for (const repo of repos.value) {
    const last = stateOf(repo).lastSyncedAt ?? 0
    if (Date.now() - last > REFOCUS_AFTER_MS) void syncRepo(repo)
  }
}

export function onFocusChange(isFocused: boolean) {
  focused = isFocused
  if (isFocused) refreshIfStale()
}

export function authFailed(message: string) {
  phase.value = 'auth_failed'
  failure.value = message
}

watch(
  () => currentPr.value?.key,
  key => {
    if (!key) return
    const { engine } = services()
    void engine.refreshSignals(key).catch(() => {})
  },
)

// The list only has open PRs, so a PR leaving it just looks closed. It could as well
// be merged, and the PR's own details are what can tell.
watch(
  () => {
    const pr = currentPr.value
    return pr?.status === 'closed' && !pr.merged ? pr.key : null
  },
  key => {
    if (!key) return
    const { engine } = services()
    void engine.refresh(key).catch(() => {})
  },
)

/** Most PRs only get their threads once they're opened. */
export async function loadPr(prKey: string) {
  const { engine } = services()
  prLoad.value = { ...prLoad.value, [prKey]: 'loading' }
  try {
    await engine.open(prKey)
    prLoad.value = { ...prLoad.value, [prKey]: 'done' }
  } catch {
    prLoad.value = { ...prLoad.value, [prKey]: 'failed' }
  }
}

/** Loads a repo's PRs together, as a stack shows them. */
export async function loadPrs(repo: string, prKeys: string[]) {
  const { engine } = services()
  const mark = (state: 'loading' | 'done' | 'failed') => {
    prLoad.value = { ...prLoad.value, ...Object.fromEntries(prKeys.map(key => [key, state])) }
  }
  mark('loading')
  try {
    await engine.openMany(repo, prKeys)
    mark('done')
  } catch {
    mark('failed')
  }
}
