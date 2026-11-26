import { GitHubAdapter } from '@adapters/github/adapter'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { ProviderMode } from '@core/domain/prLinks'
import type { Viewer } from '@core/domain/types'
import { SyncEngine } from '@core/sync/engine'
import { HostError } from '@core/sync/interfaces'
import { errorText } from '~/errorText'
import { tauriDb, tauriTransport } from '~/platform/tauri'
import { CLOSED_RETENTION_MS } from '~/time'
import { checkoutsPreference, loadPreferences, providerModesPreference, usePreferences } from './usePreferences'
import {
  goBack,
  goForward,
  isAvailable,
  openFromOutside,
  openInPrView,
  openPr,
  openThread,
  restoreLastView,
  select,
  stepToThread,
} from './workspace/navigation'
import { runReadyCallbacks, services, setServices } from './workspace/services'
import {
  failure,
  local,
  mentionables,
  openedAt,
  phase,
  prLoad,
  prTab,
  rateBudgets,
  refreshingPr,
  reloading,
  repos,
  savedStackNames,
  selectedThreadKey,
  selection,
  snapshots,
  stackNamesEnabled,
  syncStates,
  viewer,
} from './workspace/state'
import {
  authFailed,
  forgetClosedGroups,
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

const { checkouts } = usePreferences()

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
