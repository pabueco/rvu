import { GitHubAdapter } from '@adapters/github/adapter'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { MentionableUser } from '@core/actions/editing'
import { overrideTime, replyTarget } from '@core/actions/reply'
import { deriveThreadViews, emptyLocalState, type LocalState, type ThreadView } from '@core/domain/threadView'
import type { PullSnapshot, Viewer } from '@core/domain/types'
import { SyncEngine } from '@core/sync/engine'
import { HostError } from '@core/sync/interfaces'
import { nextDelayMs } from '@core/sync/schedule'
import { buildSidebarRepo, type SidebarRepo } from '@core/views/sidebar'
import { inboxView, needsYouByPr, prView, runView, waitingView, type ViewDefinition, type ViewGroup } from '@core/views/threadViews'
import { tauriDb, tauriTransport } from '~/platform/tauri'

const VIEWER_SETTING = 'viewer'
const CHECKOUTS_SETTING = 'checkouts'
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
const local = shallowRef<LocalState>(emptyLocalState())
const checkouts = shallowRef<Record<string, string>>({})

export type Selection =
  | { kind: 'folder', id: 'inbox' | 'waiting' | 'drafts' }
  | { kind: 'pr', prKey: string }

const selection = shallowRef<Selection>({ kind: 'folder', id: 'inbox' })
const selectedThreadKey = ref<string | null>(null)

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

    local.value = await store.loadLocalState()
    checkouts.value = await store.getSetting<Record<string, string>>(CHECKOUTS_SETTING) ?? {}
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
      local.value = await store.loadLocalState()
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
  if (selection.value.kind === 'pr' && !next.has(selection.value.prKey)) {
    selection.value = { kind: 'folder', id: 'inbox' }
  }
  delete syncStates.value[repo]
}

/** Every thread with its state. Everything the panes show is a view over this. */
const threads = computed<ThreadView[]>(() => {
  const me = viewer.value
  if (!me) return []
  return deriveThreadViews({ snapshots: snapshots.value.values(), viewer: me, local: local.value })
})

const needsYouCounts = computed(() => needsYouByPr(threads.value))

const sidebar = computed<SidebarRepo[]>(() => {
  const me = viewer.value
  if (!me) return []
  const byRepo = new Map<string, PullSnapshot[]>()
  for (const s of snapshots.value.values()) {
    const list = byRepo.get(s.pr.repo)
    if (list) list.push(s)
    else byRepo.set(s.pr.repo, [s])
  }
  const counts = needsYouCounts.value
  return repos.value.map(repo => buildSidebarRepo({
    repo,
    snapshots: byRepo.get(repo) ?? [],
    viewer: me,
    needsYou: key => counts.get(key) ?? 0,
  }))
})

const currentView = computed<ViewDefinition | null>(() => {
  const current = selection.value
  if (current.kind === 'pr') {
    const pr = snapshots.value.get(current.prKey)?.pr
    return pr ? prView(pr.key, `#${pr.number} ${pr.title}`) : null
  }
  if (current.id === 'inbox') return inboxView
  if (current.id === 'waiting') return waitingView
  return null
})

const currentGroups = computed<ViewGroup[]>(() =>
  currentView.value ? runView(currentView.value, threads.value) : [])

const folderCounts = computed(() => ({
  inbox: runView(inboxView, threads.value)[0]!.threads.length,
  waiting: runView(waitingView, threads.value)[0]!.threads.length,
  drafts: 0,
}))

const selectedThread = computed<ThreadView | null>(() =>
  threads.value.find(t => t.thread.key === selectedThreadKey.value) ?? null)

function select(next: Selection) {
  selection.value = next
  selectedThreadKey.value = null
}

async function openThread(view: ThreadView) {
  selectedThreadKey.value = view.thread.key
  refreshExpiringImages(view)
  if (!view.unread) return
  // The host's clock, not ours, so a skewed clock can't hide a new message.
  const readThrough = view.lastMessage?.at ?? new Date().toISOString()
  local.value = {
    ...local.value,
    readThrough: { ...local.value.readThrough, [view.thread.key]: readThrough },
  }
  await store.markRead(view.thread.key, readThrough)
}

const REFRESH_AFTER_MS = 4 * 60_000
const lastRefreshed = new Map<string, number>()

/**
 * Pasted images on private repos use links that expire after a few minutes, so
 * a thread showing one gets fresh HTML when it's opened.
 */
function refreshExpiringImages(view: ThreadView) {
  if (!view.messages.some(m => m.bodyHtml?.includes('private-user-images'))) return
  const key = view.pr.key
  if (Date.now() - (lastRefreshed.get(key) ?? 0) < REFRESH_AFTER_MS) return
  lastRefreshed.set(key, Date.now())
  void engine.refresh(key).catch(() => {})
}

/** Posts a reply. Throws on failure, so the caller can keep the text. */
async function sendReply(view: ThreadView, body: string) {
  const target = replyTarget(view.thread, view.pr.nodeId, body, view.lastMessage)
  if (!target) throw new Error('This thread can’t be replied to.')
  if (target.kind === 'thread') await host.replyToThread(target.threadId, target.body)
  else await host.addComment(target.prNodeId, target.body)

  if (target.kind === 'comment' && target.linkTo) {
    const at = new Date().toISOString()
    local.value = { ...local.value, sentReplies: { ...local.value.sentReplies, [target.linkTo]: at } }
    await store.addSentLink(target.linkTo, at)
  }
  await engine.refresh(view.pr.key)
}

async function setResolved(view: ThreadView, resolved: boolean) {
  if (!view.thread.remoteId) throw new Error('This thread can’t be resolved.')
  const isResolved = await host.setThreadResolved(view.thread.remoteId, resolved)
  await engine.applyResolved(view.pr.key, view.thread.key, isResolved)
}

async function markDone(view: ThreadView) {
  const override = {
    state: 'resolved' as const,
    at: overrideTime(new Date().toISOString(), view.lastMessage?.at),
  }
  local.value = { ...local.value, overrides: { ...local.value.overrides, [view.thread.key]: override } }
  await store.setOverride(view.thread.key, override)
}

async function clearOverride(view: ThreadView) {
  const overrides = { ...local.value.overrides }
  delete overrides[view.thread.key]
  local.value = { ...local.value, overrides }
  await store.setOverride(view.thread.key, null)
}

const MENTIONS_MAX_AGE_MS = 24 * 60 * 60_000
const mentionables = shallowRef<Record<string, MentionableUser[]>>({})
const mentionsInFlight = new Set<string>()

/** Mentionable users per repo: from the cache at once, refreshed daily behind it. */
async function loadMentionables(repo: string) {
  if (mentionsInFlight.has(repo)) return
  mentionsInFlight.add(repo)
  try {
    const key = `mentionable:${repo}`
    const cached = await store.getSetting<{ at: number, users: MentionableUser[] }>(key)
    if (cached) mentionables.value = { ...mentionables.value, [repo]: cached.users }
    if (cached && Date.now() - cached.at < MENTIONS_MAX_AGE_MS) return
    const users = await host.mentionableUsers(repo)
    mentionables.value = { ...mentionables.value, [repo]: users }
    await store.setSetting(key, { at: Date.now(), users })
  }
  catch {
    // Without the list, typing an @login by hand still works.
  }
  finally {
    mentionsInFlight.delete(repo)
  }
}

const renderPreview = (repo: string, text: string) => host.renderMarkdown(repo, text)

async function setCheckout(repo: string, path: string | null) {
  const next = { ...checkouts.value }
  if (path) next[repo] = path
  else delete next[repo]
  checkouts.value = next
  await store.setSetting(CHECKOUTS_SETTING, next)
}

export function useWorkspace() {
  return {
    phase,
    failure,
    viewer,
    repos,
    snapshots,
    syncStates,
    selection,
    selectedThreadKey,
    selectedThread,
    sidebar,
    threads,
    currentView,
    currentGroups,
    folderCounts,
    checkouts,
    setCheckout,
    start,
    addRepo,
    removeRepo,
    select,
    openThread,
    sendReply,
    mentionables,
    loadMentionables,
    renderPreview,
    setResolved,
    markDone,
    clearOverride,
    syncNow: syncRepo,
  }
}
