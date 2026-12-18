import { GitHubAdapter } from '@adapters/github/adapter'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { Viewer } from '@core/domain/types'
import { SyncEngine } from '@core/sync/engine'
import { HostError } from '@core/sync/interfaces'
import { errorText } from '~/lib/errorText'
import { tauriDb, tauriTransport } from '~/platform/tauri'
import { CLOSED_RETENTION_MS } from '~/lib/time'
import { loadPreferences, overviewRepoPreference } from './preferences/settings'
import {
  goBack,
  goForward,
  openFromOutside,
  openInPrView,
  openPr,
  openStack,
  openThread,
  restoreLastView,
  select,
  stepToThread,
} from './workspace/navigation'
import { loadRepoLabels } from './workspace/labels'
import { addRepo, removeRepo, resolveRepo, setCheckout, setProviderMode, suggestRepos } from './workspace/repos'
import { runReadyCallbacks, setServices } from './workspace/services'
import {
  arrivedAt,
  documentComments,
  documentRounds,
  documents,
  failure,
  local,
  mentionables,
  onboarding,
  openedAt,
  phase,
  prLoad,
  prTab,
  rateBudgets,
  refreshingPr,
  reloading,
  repoLabels,
  repos,
  savedStackNames,
  seenHeads,
  selectedThreadKey,
  selection,
  snapshots,
  stackTab,
  subjectVisit,
  syncStates,
  viewer,
} from './workspace/state'
import {
  authFailed,
  loadPrs,
  onFocusChange,
  recordProgress,
  refreshCurrentPr,
  refreshIfStale,
  reload,
  syncRepo,
} from './workspace/sync'
import {
  clearOverride,
  linkReply,
  loadMentionables,
  markDone,
  markRead,
  markUnread,
  renderPreview,
  resolveThreads,
  setResolved,
  uploadAttachment,
} from './workspace/threadActions'
import { publish } from './workspace/unconfirmed'
import {
  currentGroups,
  currentLinkComments,
  currentPr,
  currentPrLinks,
  pageTab,
  showPageTab,
  currentProgress,
  currentRoleCounts,
  currentSnapshot,
  currentStack,
  currentSubject,
  currentThreadTree,
  filterableFolder,
  findThread,
  folderCounts,
  hostNameOf,
  inboxThreads,
  linkRuleReach,
  loadingRepos,
  mainThread,
  overviewItems,
  overviewRepo,
  ownsCurrentPr,
  ownsSubject,
  pageThreads,
  policy,
  prHeaderOf,
  providerModeOf,
  providerOf,
  roleOf,
  selectedStack,
  selectedThread,
  sidebar,
  stackOf,
  subjectThreads,
  threads,
  threadsOfPr,
  threadUrlFor,
  titleParser,
  waitingThreads,
  yourMoves,
} from './workspace/views'

const VIEWER_SETTING = 'viewer'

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

/** What the workspace can't open without. */
async function load() {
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
    onProgress: recordProgress,
  })
  setServices({ host, store, engine })

  local.value = await store.loadLocalState()
  seenHeads.value = await store.loadSeenHeads()
  await loadPreferences()

  await store.pruneClosed(new Date(Date.now() - CLOSED_RETENTION_MS).toISOString())
  publish(await engine.load())
  repos.value = await store.listRepos()
  await loadDocuments(store)
  await restoreLastView()
}

/**
 * All at once: setting the documents starts reading their files, and a new text taken without the comments would
 * leave them behind.
 */
async function loadDocuments(store: SqliteStore) {
  const entries = await store.listDocuments()
  const comments = await store.listDocumentComments()
  const rounds = await store.listLastDocumentRounds()

  documentComments.value = comments
  documentRounds.value = rounds
  documents.value = entries
}

/**
 * Opens the workspace, then starts the other features. Only failing to open can be tried
 * again. A feature that fails to start leaves the rest running, and its error is returned.
 */
async function start(): Promise<unknown[]> {
  if (started) return []
  started = true
  phase.value = 'loading'
  try {
    await load()
  } catch (e) {
    started = false
    failure.value = errorText(e)
    phase.value = e instanceof HostError && e.kind === 'auth' ? 'auth_failed' : 'failed'
    return []
  }
  // Set before the shell shows, so it never flashes up empty behind the setup.
  onboarding.value = repos.value.length === 0
  phase.value = 'ready'

  window.addEventListener('focus', () => onFocusChange(true))
  window.addEventListener('blur', () => onFocusChange(false))
  const failures = await runReadyCallbacks()
  for (const repo of repos.value) void syncRepo(repo)
  return failures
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
    stackTab,
    pageTab,
    showPageTab,
    currentPr,
    currentSnapshot,
    ownsCurrentPr,
    currentProgress,
    currentSubject,
    subjectThreads,
    ownsSubject,
    sidebar,
    overviewItems,
    currentStack,
    selectedStack,
    loadPrs,
    threads,
    threadsOfPr,
    pageThreads,
    currentGroups,
    currentThreadTree,
    stackOf,
    overviewRepo,
    setOverviewRepo: overviewRepoPreference.set,
    filterableFolder,
    currentRoleCounts,
    roleOf,
    folderCounts,
    inboxThreads,
    waitingThreads,
    yourMoves,
    loadingRepos,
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
    start,
    reload,
    reloading,
    refreshCurrentPr,
    refreshingPr,
    addRepo,
    resolveRepo,
    suggestRepos,
    syncRepo,
    removeRepo,
    select,
    openThread,
    openPr,
    openStack,
    stepToThread,
    goBack,
    goForward,
    openInPrView,
    findThread,
    mainThread,
    openedAt,
    seenHeads,
    arrivedAt,
    subjectVisit,
    markRead,
    markUnread,
    openFromOutside,
    mentionables,
    loadMentionables,
    repoLabels,
    loadRepoLabels,
    renderPreview,
    uploadAttachment,
    linkReply,
    setResolved,
    resolveThreads,
    markDone,
    clearOverride,
  }
}
