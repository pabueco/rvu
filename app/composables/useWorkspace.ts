import { parseBranchSummary } from '@adapters/git/branchSummary'
import { GitHubAdapter } from '@adapters/github/adapter'
import { localBranchesFromGtState } from '@adapters/graphite/state'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { AttachmentFile } from '@core/compose/attachments'
import type { MentionableUser } from '@core/compose/editing'
import { overrideTime } from '@core/compose/reply'
import type { ProviderMode } from '@core/domain/prLinks'
import { latestActivityAt, MARKED_UNREAD, messageToOpenAt, type ThreadView } from '@core/domain/threadView'
import type { LocalBranch, PullSnapshot, Viewer } from '@core/domain/types'
import { SyncEngine } from '@core/sync/engine'
import { HostError } from '@core/sync/interfaces'
import { nextDelayMs } from '@core/sync/schedule'
import { isFolderId } from '@core/views/folders'
import { type History, move, startHistory, visit } from '@core/views/history'
import { defaultThreadForPr } from '@core/views/navigation'
import { matchesRole } from '@core/views/roleFilter'
import { openHeadRefs } from '@core/views/sidebar'
import { errorText } from '~/errorText'
import { gitBranchSummary, gtState, tauriDb, tauriTransport } from '~/platform/tauri'
import { CLOSED_RETENTION_MS, nowIso, REFOCUS_AFTER_MS } from '~/time'
import { pruneCollapsedGroups } from './useCollapsed'
import { checkoutsPreference, loadPreferences, providerModesPreference, usePreferences } from './usePreferences'
import { runReadyCallbacks, services, setServices } from './workspace/services'
import {
  failure,
  graphiteCheckouts,
  isPage,
  local,
  localBranches,
  mentionables,
  openedAt,
  phase,
  prLoad,
  type PrTab,
  prTab,
  rateBudgets,
  refreshingPr,
  reloading,
  repos,
  type RepoSyncState,
  savedStackNames,
  selectedThreadKey,
  type Selection,
  selection,
  snapshots,
  stackNamesEnabled,
  syncStates,
  viewer,
} from './workspace/state'
import {
  currentGroups,
  currentLinkComments,
  currentPr,
  currentPrLinks,
  currentRoleCounts,
  currentStack,
  currentThreadTree,
  filterableFolder,
  findThread,
  folderCounts,
  hostNameOf,
  inboxThreads,
  linkRuleReach,
  mainThread,
  overviewItems,
  overviewRepo,
  policy,
  prHeaderOf,
  providerModeOf,
  providerOf,
  roleOf,
  selectedThread,
  sidebar,
  stackOf,
  threads,
  threadUrlFor,
  titleParser,
  waitingThreads,
} from './workspace/views'

const VIEWER_SETTING = 'viewer'

const idleState = (): RepoSyncState => ({
  syncing: false,
  pending: 0,
  lastSyncedAt: null,
  error: null,
  offline: false,
  nextSyncAt: null,
})

const { checkouts, folderFilters, setFolderFilter } = usePreferences()

const branchesCheckedAt = new Map<string, number>()
const BRANCHES_INTERVAL_MS = 5 * 60_000

/** Where the viewer is, for going back there, and for a restart to open there again. */
interface Place {
  selection: Selection
  threadKey: string | null
  /** Missing from places saved before there were tabs. */
  prTab?: PrTab
}
const LAST_VIEW_SETTING = 'lastView'

function sameSelection(a: Selection, b: Selection): boolean {
  switch (a.kind) {
    case 'folder':
      return b.kind === 'folder' && a.id === b.id
    case 'pr':
      return b.kind === 'pr' && a.prKey === b.prKey
    case 'overview':
      return b.kind === 'overview'
    case 'worktrees':
      return b.kind === 'worktrees'
  }
}

/** Whether a place can still be shown: its PR or repo is still there. */
function isAvailable(place: Selection): boolean {
  switch (place.kind) {
    case 'folder':
      return isFolderId(place.id)
    case 'pr':
      return snapshots.value.has(place.prKey)
    case 'overview':
      return true
    case 'worktrees':
      return true
  }
}

/** Starts once the last view is back, so restoring it isn't a step to go back through. */
let history: History<Place> | null = null

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const failures = new Map<string, number>()
let focused = true
let started = false

function publish(changed: PullSnapshot[]) {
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
async function refreshLocalBranches(repo: string, force = false) {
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
function forgetClosedGroups(syncedRepo?: string) {
  const openPrKeys = new Map<string, Set<string>>()
  if (syncedRepo) {
    const open = [...snapshots.value.values()].filter(s => s.pr.repo === syncedRepo && s.pr.status === 'open')
    openPrKeys.set(syncedRepo, new Set(open.map(s => s.pr.key)))
  }
  pruneCollapsedGroups({ repos: repos.value, openPrKeys })
}

async function syncRepo(repo: string, force = false) {
  const { host, engine } = services()
  if (!repos.value.includes(repo)) return
  void refreshLocalBranches(repo, force)
  const state = stateOf(repo)
  state.syncing = true
  let error: unknown = null
  try {
    await engine.sync(repo)
    forgetClosedGroups(repo)
    // Nothing is wrong with the sync if this fails, and the next poll tries again.
    if (currentPr.value?.repo === repo) await engine.refreshSignals(currentPr.value.key).catch(() => {})
    void engine.sweepSignals(repo).catch(() => {})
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
async function reload() {
  const { engine } = services()
  if (reloading.value) return
  reloading.value = true
  const open = currentPr.value?.key
  try {
    await Promise.all([
      open ? engine.refresh(open).catch(() => {}) : null,
      ...repos.value.map(async repo => {
        engine.expireSweeps(repo)
        await syncRepo(repo, true)
        await engine.sweepSignals(repo).catch(() => {})
      }),
    ])
  } finally {
    reloading.value = false
  }
}

/** What's on screen, now: the open PR's threads, checks and review state. Everything without one. */
async function refreshCurrentPr() {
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

/** For when someone has just looked, and old data would be misleading. */
function refreshIfStale() {
  for (const repo of repos.value) {
    const last = stateOf(repo).lastSyncedAt ?? 0
    if (Date.now() - last > REFOCUS_AFTER_MS) void syncRepo(repo)
  }
}

function onFocusChange(isFocused: boolean) {
  focused = isFocused
  if (isFocused) refreshIfStale()
}

function authFailed(message: string) {
  phase.value = 'auth_failed'
  failure.value = message
}

/** Who's using the app. A saved answer lets it open at once, even offline. */
async function loadViewer(store: SqliteStore, host: GitHubAdapter): Promise<Viewer> {
  const cached = await store.getSetting<Viewer>(VIEWER_SETTING)
  const refresh = host.viewer().then(async fresh => {
    await store.setSetting(VIEWER_SETTING, fresh)
    return fresh
  })
  if (!cached) return refresh

  refresh.catch((e: unknown) => {
    if (e instanceof HostError && e.kind === 'auth') authFailed(e.message)
  })
  return cached
}

async function start() {
  if (started) return
  started = true
  phase.value = 'loading'
  try {
    await migrate(tauriDb)
    const store = new SqliteStore(tauriDb)
    const host = new GitHubAdapter(tauriTransport)
    const me = await loadViewer(store, host)
    viewer.value = me

    const engine = new SyncEngine({
      host,
      store,
      viewer: me,
      onChange: publish,
      onProgress: ({ repo, pending }) => {
        stateOf(repo).pending = pending
      },
    })
    setServices({ host, store, engine })

    local.value = await store.loadLocalState()
    await loadPreferences()

    await store.pruneClosed(new Date(Date.now() - CLOSED_RETENTION_MS).toISOString())
    publish(await engine.load())
    repos.value = await store.listRepos()
    await restoreLastView()
    phase.value = 'ready'

    window.addEventListener('focus', () => onFocusChange(true))
    window.addEventListener('blur', () => onFocusChange(false))
    await runReadyCallbacks()
    for (const repo of repos.value) void syncRepo(repo)
  } catch (e) {
    started = false
    failure.value = errorText(e)
    phase.value = e instanceof HostError && e.kind === 'auth' ? 'auth_failed' : 'failed'
  }
}

/** Accepts "owner/name" or a github.com URL. */
function parseRepoInput(input: string): string | null {
  const match = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//, '')
    .replace(/\.git$/, '')
    .replace(/\/$/, '')
    .match(/^([\w.-]+)\/([\w.-]+)$/)
  return match ? `${match[1]}/${match[2]}` : null
}

async function addRepo(input: string): Promise<string | null> {
  const { host, store } = services()
  const parsed = parseRepoInput(input)
  if (!parsed) return 'Enter a repo as owner/name.'
  try {
    const info = await host.repoInfo(parsed)
    if (!repos.value.includes(info.key)) {
      await store.addRepo(info.key)
      local.value = await store.loadLocalState()
      repos.value = [...repos.value, info.key]
      void syncRepo(info.key)
    }
    return null
  } catch (e) {
    if (e instanceof HostError && e.kind === 'not_found') {
      return `${parsed} wasn't found, or your gh account can't see it.`
    }
    return errorText(e)
  }
}

async function removeRepo(repo: string) {
  const { store, engine } = services()
  clearTimeout(timers.get(repo))
  timers.delete(repo)
  failures.delete(repo)
  await store.removeRepo(repo)
  engine.forget(repo)

  repos.value = repos.value.filter(r => r !== repo)
  const next = new Map(snapshots.value)
  for (const [key, s] of next) {
    if (s.pr.repo === repo) next.delete(key)
  }
  snapshots.value = next
  if (!isAvailable(selection.value)) {
    selection.value = { kind: 'folder', id: 'inbox' }
  }

  delete syncStates.value[repo]
  savedStackNames.value = Object.fromEntries(Object.entries(savedStackNames.value).filter(([key]) => key !== repo))
  forgetClosedGroups()
  await setProviderMode(repo, 'auto')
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

// Only a PR in a stack has a Stack tab. Synchronous, so history records the PR and
// the tab it lands on as one step.
watch(
  () => prTab.value === 'stack' && selection.value.kind === 'pr' && !currentStack.value,
  lost => {
    if (lost) prTab.value = 'conversation'
  },
  { flush: 'sync' },
)

function select(next: Selection) {
  selection.value = next
  selectedThreadKey.value = null
  autoOpened = null
  if (next.kind === 'pr') void openDefaultThreadOnceLoaded(next.prKey)
}

/** Shows a selection again, with `view` open in it if that thread is still there. */
function showPlace(place: Selection, view: ThreadView | null) {
  if (!view || isPage(place) || (place.kind === 'pr' && view.pr.key !== place.prKey)) {
    select(place)
    return
  }
  if (place.kind === 'pr') {
    void openInPrView(view)
    return
  }
  selection.value = place
  void openThread(view)
}

async function restoreLastView() {
  const { store } = services()
  const last = await store.getSetting<Place>(LAST_VIEW_SETTING)
  const saved = last?.selection
  if (saved && isAvailable(saved)) {
    const view = findThread(last.threadKey)
    // A thread with news since stays unread until the viewer opens it themselves.
    showPlace(saved, view && !view.unread ? view : null)
    prTab.value = last.prTab ?? 'conversation'
  }
  history = startHistory({ selection: selection.value, threadKey: selectedThreadKey.value, prTab: prTab.value })
  watch([selection, selectedThreadKey, prTab], ([next, threadKey, tab]) => {
    const place: Place = { selection: next, threadKey, prTab: tab }
    void store.setSetting(LAST_VIEW_SETTING, place)
    recordVisit(place)
  })
}

/** A new step to go back to, unless the viewer is still where they were. */
function recordVisit(place: Place) {
  if (!history) return
  const current = history.entries[history.index]!
  const samePlaceSelected = sameSelection(current.selection, place.selection)
  const sameTab = (current.prTab ?? 'conversation') === place.prTab
  // Going back or forward lands exactly on the entry it went to.
  if (samePlaceSelected && sameTab && current.threadKey === place.threadKey) return
  // A PR's default thread is part of selecting it, and J/K skim within one place.
  const passing = place.threadKey !== null && (place.threadKey === autoOpened || place.threadKey === steppedTo)
  history = visit(history, place, samePlaceSelected && sameTab && passing ? 'replace' : 'push')
}

function goBy(delta: 1 | -1) {
  if (!history) return
  const target = move(history, delta, ({ selection: place }) => isAvailable(place))
  if (!target) return
  const { selection: place, threadKey, prTab: tab = 'conversation' } = target.entry
  const view = findThread(threadKey)
  // As it will be shown, so a thread that's gone since doesn't make showing it a new step.
  history = visit(target.history, { selection: place, threadKey: view ? threadKey : null, prTab: tab }, 'replace')
  showPlace(place, view)
  prTab.value = tab
}

const goBack = () => goBy(-1)
const goForward = () => goBy(1)

/** The thread J/K/N opened, which doesn't count as a step of its own. */
let steppedTo: string | null = null

function stepToThread(view: ThreadView) {
  void showThread(view)
  steppedTo = view.thread.key
}

/** The thread that selecting a PR opened, until the viewer picks one themselves. */
let autoOpened: string | null = null

function openDefaultThread(prKey: string) {
  const view = defaultThreadForPr(threads.value, prKey)
  if (!view || view.thread.key === selectedThreadKey.value) return
  void showThread(view)
  autoOpened = view.thread.key
}

/** Opens what's known at once, then looks again with the PR's fresh threads. */
async function openDefaultThreadOnceLoaded(prKey: string) {
  openDefaultThread(prKey)
  await loadPr(prKey)
  const current = selection.value
  if (current.kind !== 'pr' || current.prKey !== prKey) return
  if (autoOpened === selectedThreadKey.value) openDefaultThread(prKey)
}

/**
 * Shows a thread among the rest of its PR. Not through `select`, which would open the
 * PR's default thread on the way, and with that mark an unrelated thread read.
 */
async function openInPrView(view: ThreadView) {
  selection.value = { kind: 'pr', prKey: view.pr.key }
  autoOpened = null
  if (selectedThreadKey.value !== view.thread.key) await openThread(view)
  await loadPr(view.pr.key)
}

/** Most PRs only get their threads once they're opened. */
async function loadPr(prKey: string) {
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
async function loadPrs(repo: string, prKeys: string[]) {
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

/** From a notification: the inbox, with that thread open if it still exists. */
async function openFromOutside(threadKey: string | null) {
  select({ kind: 'folder', id: 'inbox' })
  const view = findThread(threadKey)
  if (!view) return
  // It was asked for, so the list shouldn't hide it.
  if (!matchesRole(folderFilters.value.inbox, roleOf.value(view.pr.key))) await setFolderFilter('inbox', 'all')
  await openThread(view)
}

/**
 * Opens where reading picks up, or at `messageId`, such as the comment a link came from.
 * A thread someone asked for is in the conversation, so that's what PR view shows.
 */
function openThread(view: ThreadView, messageId?: string) {
  prTab.value = 'conversation'
  return showThread(view, messageId)
}

/** A PR picked to work on opens on its conversation. */
function openPr(prKey: string) {
  prTab.value = 'conversation'
  select({ kind: 'pr', prKey })
}

/** Opens a thread without leaving the PR's tab, as selecting a PR or J/K does. */
async function showThread(view: ThreadView, messageId?: string) {
  autoOpened = null
  steppedTo = null
  selectedThreadKey.value = view.thread.key
  // Before marking it read, which is what says where reading picks up.
  openedAt.value = { messageId: messageId ?? messageToOpenAt(view) }
  refreshExpiringImages(view)
  if (view.unread) await markRead(view)
}

async function setReadThrough(threadKey: string, readThrough: string) {
  const { store } = services()
  local.value = {
    ...local.value,
    readThrough: { ...local.value.readThrough, [threadKey]: readThrough },
  }
  await store.markRead(threadKey, readThrough)
}

// The host's clock, not ours, so a skewed clock can't hide a new message.
const markRead = (view: ThreadView) => setReadThrough(view.thread.key, latestActivityAt(view) ?? nowIso())

const markUnread = (view: ThreadView) => setReadThrough(view.thread.key, MARKED_UNREAD)

const REFRESH_AFTER_MS = 4 * 60_000
const lastRefreshed = new Map<string, number>()

/**
 * Pasted images on private repos use links that expire after a few minutes, so
 * a thread showing one gets fresh HTML when it's opened.
 */
function refreshExpiringImages(view: ThreadView) {
  const { engine } = services()
  if (!view.messages.some(m => m.bodyHtml?.includes('private-user-images'))) return
  const key = view.pr.key
  if (Date.now() - (lastRefreshed.get(key) ?? 0) < REFRESH_AFTER_MS) return
  lastRefreshed.set(key, Date.now())
  void engine.refresh(key).catch(() => {})
}

async function setResolved(view: ThreadView, resolved: boolean) {
  const { host, engine } = services()
  if (!view.thread.remoteId) throw new Error('This thread can’t be resolved.')
  const isResolved = await host.setThreadResolved(view.thread.remoteId, resolved)
  await engine.applyResolved(view.pr.key, view.thread.key, isResolved)
}

/** One at a time, going on past failures, which it counts with the first error. */
async function resolveThreads(views: ThreadView[]): Promise<{ failed: number; error: string | null }> {
  let failed = 0
  let error: string | null = null
  for (const view of views) {
    try {
      await setResolved(view, true)
    } catch (e) {
      failed++
      error ??= errorText(e)
    }
  }
  return { failed, error }
}

async function markDone(view: ThreadView) {
  const { store } = services()
  // Already settled for everyone, so done would add nothing. A description has no turns.
  if (view.thread.isResolved || view.thread.kind === 'description') return
  const override = {
    state: 'done' as const,
    at: overrideTime(nowIso(), latestActivityAt(view)),
  }
  local.value = { ...local.value, overrides: { ...local.value.overrides, [view.thread.key]: override } }
  await store.setOverride(view.thread.key, override)
}

async function clearOverride(view: ThreadView) {
  const { store } = services()
  const overrides = { ...local.value.overrides }
  delete overrides[view.thread.key]
  local.value = { ...local.value, overrides }
  await store.setOverride(view.thread.key, null)
}

/** Applies a local link for a reply GitHub can't connect to its thread. */
async function linkReply(threadKey: string, at: string) {
  const { store } = services()
  local.value = { ...local.value, sentReplies: { ...local.value.sentReplies, [threadKey]: at } }
  await store.addSentLink(threadKey, at)
}

const MENTIONS_MAX_AGE_MS = 24 * 60 * 60_000
const mentionsInFlight = new Set<string>()

/** Mentionable users per repo: from the cache at once, refreshed daily behind it. */
async function loadMentionables(repo: string) {
  const { host, store } = services()
  if (mentionsInFlight.has(repo)) return
  mentionsInFlight.add(repo)
  try {
    const key = `mentionable:${repo}`
    const cached = await store.getSetting<{ at: number; users: MentionableUser[] }>(key)
    if (cached) mentionables.value = { ...mentionables.value, [repo]: cached.users }
    if (cached && Date.now() - cached.at < MENTIONS_MAX_AGE_MS) return
    const users = await host.mentionableUsers(repo)
    mentionables.value = { ...mentionables.value, [repo]: users }
    await store.setSetting(key, { at: Date.now(), users })
  } catch {
    // Without the list, typing an @login by hand still works.
  } finally {
    mentionsInFlight.delete(repo)
  }
}

const renderPreview = (repo: string, text: string) => services().host.renderMarkdown(repo, text)
const uploadAttachment = (repo: string, file: AttachmentFile) => services().host.uploadAttachment(repo, file)

async function setCheckout(repo: string, path: string | null) {
  const next = { ...checkouts.value }
  if (path) next[repo] = path
  else delete next[repo]
  await checkoutsPreference.set(next)
  void refreshLocalBranches(repo, true)
}

async function setProviderMode(repo: string, mode: ProviderMode) {
  const next = { ...providerModesPreference.value.value }
  if (mode === 'auto') delete next[repo]
  else next[repo] = mode
  await providerModesPreference.set(next)
}

export function useWorkspace() {
  return {
    phase,
    failure,
    viewer,
    repos,
    snapshots,
    syncStates,
    rateBudgets,
    selection,
    selectedThreadKey,
    selectedThread,
    prTab,
    currentPr,
    sidebar,
    overviewItems,
    currentStack,
    loadPrs,
    threads,
    currentGroups,
    currentThreadTree,
    stackOf,
    overviewRepo,
    filterableFolder,
    currentRoleCounts,
    roleOf,
    folderCounts,
    inboxThreads,
    waitingThreads,
    setCheckout,
    providerModeOf,
    providerOf,
    hostNameOf,
    setProviderMode,
    policy,
    linkRuleReach,
    currentPrLinks,
    currentLinkComments,
    titleParser,
    refreshIfStale,
    threadUrlFor,
    prHeaderOf,
    prLoad,
    savedStackNames,
    stackNamesEnabled,
    start,
    reload,
    reloading,
    refreshCurrentPr,
    refreshingPr,
    addRepo,
    removeRepo,
    select,
    openThread,
    openPr,
    stepToThread,
    goBack,
    goForward,
    openInPrView,
    findThread,
    mainThread,
    openedAt,
    markRead,
    markUnread,
    openFromOutside,
    mentionables,
    loadMentionables,
    renderPreview,
    uploadAttachment,
    linkReply,
    setResolved,
    resolveThreads,
    markDone,
    clearOverride,
  }
}
