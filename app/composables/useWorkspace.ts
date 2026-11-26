import { GitHubAdapter } from '@adapters/github/adapter'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { AttachmentFile } from '@core/compose/attachments'
import type { MentionableUser } from '@core/compose/editing'
import { overrideTime } from '@core/compose/reply'
import type { ProviderMode } from '@core/domain/prLinks'
import { latestActivityAt, MARKED_UNREAD, messageToOpenAt, type ThreadView } from '@core/domain/threadView'
import type { Viewer } from '@core/domain/types'
import { SyncEngine } from '@core/sync/engine'
import { HostError } from '@core/sync/interfaces'
import { isFolderId } from '@core/views/folders'
import { type History, move, startHistory, visit } from '@core/views/history'
import { defaultThreadForPr } from '@core/views/navigation'
import { matchesRole } from '@core/views/roleFilter'
import { errorText } from '~/errorText'
import { tauriDb, tauriTransport } from '~/platform/tauri'
import { CLOSED_RETENTION_MS, nowIso } from '~/time'
import { checkoutsPreference, loadPreferences, providerModesPreference, usePreferences } from './usePreferences'
import { runReadyCallbacks, services, setServices } from './workspace/services'
import {
  failure,
  isPage,
  local,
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
  authFailed,
  forgetClosedGroups,
  loadPr,
  loadPrs,
  onFocusChange,
  publish,
  refreshCurrentPr,
  refreshIfStale,
  refreshLocalBranches,
  reload,
  stateOf,
  stopSyncing,
  syncRepo,
} from './workspace/sync'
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

const { checkouts, folderFilters, setFolderFilter } = usePreferences()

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

let started = false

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
  stopSyncing(repo)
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
