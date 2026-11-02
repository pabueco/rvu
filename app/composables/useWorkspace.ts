import { GitHubAdapter } from '@adapters/github/adapter'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { PullSnapshot, Viewer } from '@core/domain/types'
import { SyncEngine } from '@core/sync/engine'
import { HostError } from '@core/sync/interfaces'
import { nextDelayMs } from '@core/sync/schedule'
import { buildSidebarRepo, type SidebarRepo } from '@core/views/sidebar'
import { tauriDb, tauriTransport } from '~/platform/tauri'

const VIEWER_SETTING = 'viewer'
const REFOCUS_SYNC_AFTER_MS = 10_000

export interface RepoSyncState {
  syncing: boolean
  pending: number
  lastSyncedAt: number | null
  error: string | null
  offline: boolean
}

const idleState = (): RepoSyncState => ({ syncing: false, pending: 0, lastSyncedAt: null, error: null, offline: false })

// A desktop app has one workspace, so a single shared instance is the simple choice.
const phase = ref<'loading' | 'ready' | 'auth_failed' | 'failed'>('loading')
const failure = ref<string | null>(null)
const viewer = shallowRef<Viewer | null>(null)
const repos = ref<string[]>([])
const snapshots = shallowRef(new Map<string, PullSnapshot>())
const syncStates = ref<Record<string, RepoSyncState>>({})
const selectedPrKey = ref<string | null>(null)

let host: GitHubAdapter
let store: SqliteStore
let engine: SyncEngine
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
  clearTimeout(timers.get(repo))
  const delay = nextDelayMs({
    focused,
    consecutiveFailures: failures.get(repo) ?? 0,
    lastError: error,
    budget: host.budget(),
    now: Date.now(),
  })
  timers.set(repo, setTimeout(() => void syncRepo(repo), delay))
}

async function syncRepo(repo: string) {
  if (!repos.value.includes(repo)) return
  const state = stateOf(repo)
  state.syncing = true
  let error: unknown = null
  try {
    await engine.sync(repo)
    failures.delete(repo)
    state.lastSyncedAt = Date.now()
    state.error = null
    state.offline = false
  }
  catch (e) {
    error = e
    failures.set(repo, (failures.get(repo) ?? 0) + 1)
    state.offline = e instanceof HostError && e.kind === 'network'
    state.error = e instanceof Error ? e.message : String(e)
    if (e instanceof HostError && e.kind === 'auth') {
      phase.value = 'auth_failed'
      failure.value = e.message
    }
  }
  finally {
    state.syncing = false
  }
  schedule(repo, error)
}

function onFocusChange(isFocused: boolean) {
  focused = isFocused
  if (!isFocused) return
  for (const repo of repos.value) {
    const last = stateOf(repo).lastSyncedAt ?? 0
    if (Date.now() - last > REFOCUS_SYNC_AFTER_MS) void syncRepo(repo)
  }
}

async function loadViewer(): Promise<Viewer> {
  const cached = await store.getSetting<Viewer>(VIEWER_SETTING)
  try {
    const fresh = await host.viewer()
    await store.setSetting(VIEWER_SETTING, fresh)
    return fresh
  }
  catch (e) {
    if (e instanceof HostError && e.kind === 'auth') throw e
    // Offline is fine as long as we've been online once.
    if (cached) return cached
    throw e
  }
}

async function start() {
  if (started) return
  started = true
  phase.value = 'loading'
  try {
    await migrate(tauriDb)
    store = new SqliteStore(tauriDb)
    host = new GitHubAdapter(tauriTransport)
    const me = await loadViewer()
    viewer.value = me

    engine = new SyncEngine({
      host,
      store,
      viewer: me,
      onChange: publish,
      onProgress: ({ repo, pending }) => { stateOf(repo).pending = pending },
    })

    publish(await engine.load())
    repos.value = await store.listRepos()
    phase.value = 'ready'

    window.addEventListener('focus', () => onFocusChange(true))
    window.addEventListener('blur', () => onFocusChange(false))
    for (const repo of repos.value) void syncRepo(repo)
  }
  catch (e) {
    started = false
    failure.value = e instanceof Error ? e.message : String(e)
    phase.value = e instanceof HostError && e.kind === 'auth' ? 'auth_failed' : 'failed'
  }
}

/** Accepts "owner/name" or a github.com URL. */
export function parseRepoInput(input: string): string | null {
  const match = input.trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//, '')
    .replace(/\.git$/, '')
    .replace(/\/$/, '')
    .match(/^([\w.-]+)\/([\w.-]+)$/)
  return match ? `${match[1]}/${match[2]}` : null
}

async function addRepo(input: string): Promise<string | null> {
  const parsed = parseRepoInput(input)
  if (!parsed) return 'Enter a repo as owner/name.'
  try {
    const info = await host.repoInfo(parsed)
    if (!repos.value.includes(info.key)) {
      await store.addRepo(info.key)
      repos.value = [...repos.value, info.key]
      void syncRepo(info.key)
    }
    return null
  }
  catch (e) {
    if (e instanceof HostError && e.kind === 'not_found') {
      return `${parsed} wasn't found, or your gh account can't see it.`
    }
    return e instanceof Error ? e.message : String(e)
  }
}

async function removeRepo(repo: string) {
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
  if (selectedPrKey.value && !next.has(selectedPrKey.value)) selectedPrKey.value = null
  delete syncStates.value[repo]
}

const sidebar = computed<SidebarRepo[]>(() => {
  const me = viewer.value
  if (!me) return []
  const byRepo = new Map<string, PullSnapshot[]>()
  for (const s of snapshots.value.values()) {
    const list = byRepo.get(s.pr.repo)
    if (list) list.push(s)
    else byRepo.set(s.pr.repo, [s])
  }
  return repos.value.map(repo => buildSidebarRepo({ repo, snapshots: byRepo.get(repo) ?? [], viewer: me }))
})

export function useWorkspace() {
  return {
    phase,
    failure,
    viewer,
    repos,
    snapshots,
    syncStates,
    selectedPrKey,
    sidebar,
    start,
    addRepo,
    removeRepo,
    syncNow: syncRepo,
  }
}
