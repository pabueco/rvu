import { GitHubAdapter } from '@adapters/github/adapter'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { AttachmentFile } from '@core/compose/attachments'
import type { MentionableUser } from '@core/compose/editing'
import { overrideTime } from '@core/compose/reply'
import { DEFAULT_APPROVAL_RULES } from '@core/domain/approval'
import {
  firstCommentId,
  PROVIDER_LABELS,
  resolveProvider,
  threadWebUrl,
  type Provider,
  type ProviderMode,
} from '@core/domain/prLinks'
import { deriveRole, type PrRole } from '@core/domain/roles'
import {
  DEFAULT_FOLDER_VIEWS,
  folderById,
  isFilterable,
  isFolderId,
  type FilterableFolder,
  type FolderId,
  type FolderView,
} from '@core/views/folders'
import { filterByRole, matchesRole, roleCounts, type RoleCounts, type RoleFilter } from '@core/views/roleFilter'
import { prGroupHeader, type PrGroupHeader } from '@core/views/threadCard'
import { DEFAULT_POLICY, hasGraphiteComment, type StatePolicy } from '@core/domain/threadState'
import {
  compileRule,
  linkSourceEvents,
  linkSources,
  resolvePrLinks,
  type LinkRule,
  type PrLinkGroup,
} from '@core/domain/commentLinks'
import {
  deriveThreadViews,
  emptyLocalState,
  latestActivityAt,
  MARKED_UNREAD,
  messageToOpenAt,
  type LocalState,
  type ThreadView,
} from '@core/domain/threadView'
import type { LocalBranch, PullRequest, PullSnapshot, Viewer } from '@core/domain/types'
import { SyncEngine } from '@core/sync/engine'
import { HostError, type RateBudget } from '@core/sync/interfaces'
import { nextDelayMs } from '@core/sync/schedule'
import { DEFAULT_TITLE_FORMAT, titleParserFor } from '@core/domain/prTitle'
import { findStackName, type SavedStackName } from '@core/domain/stackNames'
import {
  buildSidebarRepo,
  openHeadRefs,
  stackMembership,
  type SidebarInput,
  type SidebarRepo,
} from '@core/views/sidebar'
import { buildOverviewItems, type OverviewItem, type OverviewSort } from '@core/views/overview'
import { buildStackViews, type StackView } from '@core/views/stacks'
import { groupByStackAndPr, type GroupNode, type StackRef } from '@core/views/threadGroups'
import { move, startHistory, visit, type History } from '@core/views/history'
import { defaultThreadForPr } from '@core/views/navigation'
import {
  inboxView,
  needsYouByPr,
  needsYouSinceByPr,
  prView,
  runView,
  waitingView,
  type ViewDefinition,
  type ViewGroup,
} from '@core/views/threadViews'
import { parseBranchSummary } from '@adapters/git/branchSummary'
import { localBranchesFromGtState } from '@adapters/graphite/state'
import { clampSize, CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH, UI_ZOOM } from '~/displaySize'
import { errorText } from '~/errorText'
import { gitBranchSummary, gtState, tauriDb, tauriTransport } from '~/platform/tauri'
import { CLOSED_RETENTION_MS, nowIso, REFOCUS_AFTER_MS } from '~/time'
import { pruneCollapsedGroups } from './useCollapsed'
import { runReadyCallbacks, services, setServices } from './workspace/services'

const VIEWER_SETTING = 'viewer'

export interface RepoSyncState {
  syncing: boolean
  pending: number
  lastSyncedAt: number | null
  error: string | null
  offline: boolean
  nextSyncAt: number | null
}

const idleState = (): RepoSyncState => ({
  syncing: false,
  pending: 0,
  lastSyncedAt: null,
  error: null,
  offline: false,
  nextSyncAt: null,
})

// A desktop app has one workspace, so a single shared instance is the simple choice.
const phase = ref<'loading' | 'ready' | 'auth_failed' | 'failed'>('loading')
const failure = ref<string | null>(null)
const viewer = shallowRef<Viewer | null>(null)
const repos = ref<string[]>([])
const snapshots = shallowRef(new Map<string, PullSnapshot>())
const syncStates = ref<Record<string, RepoSyncState>>({})
/** GitHub's rate limits by resource, as of the last sync. */
const rateBudgets = shallowRef<Record<string, RateBudget>>({})
const local = shallowRef<LocalState>(emptyLocalState())
const prLoad = shallowRef<Record<string, 'loading' | 'done' | 'failed'>>({})
const savedStackNames = shallowRef<Record<string, SavedStackName[]>>({})
const stackNamesEnabled = shallowRef(true)

const localBranches = shallowRef<Record<string, LocalBranch[]>>({})
const branchesCheckedAt = new Map<string, number>()
const BRANCHES_INTERVAL_MS = 5 * 60_000
const graphiteCheckouts = shallowRef<Record<string, boolean>>({})

const CHECKOUTS_SETTING = 'checkouts'
const checkouts = shallowRef<Record<string, string>>({})

const PROVIDERS_SETTING = 'providers'
/** Only what the viewer chose. A repo that isn't here is on auto. */
const providerModes = shallowRef<Record<string, Provider>>({})

const POLICY_SETTING = 'ignoredLogins'
const ignoredLogins = shallowRef<string[]>([])

const COUNTED_BOTS_SETTING = 'countedBots'
const countedBots = shallowRef<string[]>([])

const REVIEW_BOTS_SETTING = 'reviewBots'
/** Bots whose reviews count toward a PR's approvals. Apart from `countedBots`, as a bot's comments can be worth reading while its verdict isn't one anyone waits for. */
const reviewBots = shallowRef<string[]>([])

const REQUIRE_ALL_APPROVALS_SETTING = 'requireAllApprovals'
const requireAllApprovals = shallowRef(DEFAULT_APPROVAL_RULES.requireAllApprovals)

const LINK_RULES_SETTING = 'linkRules'
const linkRules = shallowRef<LinkRule[]>([])

const TITLE_FORMAT_SETTING = 'prTitleFormat'
const titleFormat = shallowRef(DEFAULT_TITLE_FORMAT)

export type PrListDensity = 'default' | 'compact'
const DENSITY_SETTING = 'prListDensity'
const prListDensity = shallowRef<PrListDensity>('default')

export type ReplyPlacement = 'bottom' | 'right'
const REPLY_PLACEMENT_SETTING = 'replyPlacement'
const replyPlacement = shallowRef<ReplyPlacement>('bottom')

const SPLIT_PREVIEW_SETTING = 'splitPreview'
const splitPreview = shallowRef(false)

const SHOW_AVATARS_SETTING = 'showAvatars'
const showAvatars = shallowRef(true)

const SIDEBAR_HIDDEN_SETTING = 'sidebarHidden'
const sidebarHidden = shallowRef(false)

const UI_ZOOM_SETTING = 'uiZoom'
const uiZoom = shallowRef(UI_ZOOM.default)

const CONTENT_TEXT_SIZE_SETTING = 'contentTextSize'
const contentTextSize = shallowRef(CONTENT_TEXT_SIZE.default)

const IMAGE_MAX_WIDTH_SETTING = 'imageMaxWidth'
const imageMaxWidth = shallowRef(IMAGE_MAX_WIDTH.default)

const MENU_BAR_SETTING = 'showInMenuBar'
const showInMenuBar = shallowRef(true)

export type Selection =
  | { kind: 'folder'; id: FolderId }
  | { kind: 'pr'; prKey: string }
  /** The stacks and PRs the viewer has a part in, of the repo `overviewRepo` picks. */
  | { kind: 'overview' }
  /** Every folder the repos are checked out in. */
  | { kind: 'worktrees' }

/** A page of its own across both panes, with no threads to open. */
export const isPage = (place: Selection) => place.kind === 'overview' || place.kind === 'worktrees'

const FOLDER_VIEWS_SETTING = 'folderViews'
const folderViews = shallowRef(DEFAULT_FOLDER_VIEWS)

const FOLDER_FILTERS_SETTING = 'folderFilters'
const DEFAULT_FOLDER_FILTERS: Record<FilterableFolder, RoleFilter> = { inbox: 'all', waiting: 'all', actions: 'all' }
const folderFilters = shallowRef(DEFAULT_FOLDER_FILTERS)

const OVERVIEW_REPO_SETTING = 'overviewRepo'
const overviewRepoSetting = shallowRef<string | null>(null)
/** The repo the Overview shows, or null for all of them, as for one that's been removed. */
const overviewRepo = computed(() => {
  const repo = overviewRepoSetting.value
  return repo && repos.value.includes(repo) ? repo : null
})

const OVERVIEW_FILTER_SETTING = 'overviewFilter'
const overviewFilter = shallowRef<RoleFilter>('all')

const OVERVIEW_SORT_SETTING = 'overviewSort'
const overviewSort = shallowRef<OverviewSort>('waiting')

const selection = shallowRef<Selection>({ kind: 'folder', id: 'inbox' })
const selectedThreadKey = ref<string | null>(null)

/** What PR view shows. It stays as PRs change, so a stack can be read file by file. */
export type PrTab = 'conversation' | 'files' | 'stack'
const prTab = ref<PrTab>('conversation')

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

const reloading = ref(false)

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

/** The number of the PR being refreshed on its own, for the status line. */
const refreshingPr = ref<number | null>(null)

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

    checkouts.value = (await store.getSetting<Record<string, string>>(CHECKOUTS_SETTING)) ?? {}
    providerModes.value = (await store.getSetting<Record<string, Provider>>(PROVIDERS_SETTING)) ?? {}
    folderViews.value = {
      ...DEFAULT_FOLDER_VIEWS,
      ...(await store.getSetting<Partial<Record<FolderId, FolderView>>>(FOLDER_VIEWS_SETTING)),
    }
    folderFilters.value = {
      ...DEFAULT_FOLDER_FILTERS,
      ...(await store.getSetting<Partial<Record<FilterableFolder, RoleFilter>>>(FOLDER_FILTERS_SETTING)),
    }
    overviewRepoSetting.value = (await store.getSetting<string>(OVERVIEW_REPO_SETTING)) ?? null
    overviewFilter.value = (await store.getSetting<RoleFilter>(OVERVIEW_FILTER_SETTING)) ?? 'all'
    overviewSort.value = (await store.getSetting<OverviewSort>(OVERVIEW_SORT_SETTING)) ?? 'waiting'
    ignoredLogins.value = (await store.getSetting<string[]>(POLICY_SETTING)) ?? []
    countedBots.value = (await store.getSetting<string[]>(COUNTED_BOTS_SETTING)) ?? []
    reviewBots.value = (await store.getSetting<string[]>(REVIEW_BOTS_SETTING)) ?? []
    requireAllApprovals.value =
      (await store.getSetting<boolean>(REQUIRE_ALL_APPROVALS_SETTING)) ?? DEFAULT_APPROVAL_RULES.requireAllApprovals
    linkRules.value = (await store.getSetting<LinkRule[]>(LINK_RULES_SETTING)) ?? []
    titleFormat.value = (await store.getSetting<string>(TITLE_FORMAT_SETTING)) ?? DEFAULT_TITLE_FORMAT
    prListDensity.value = (await store.getSetting<PrListDensity>(DENSITY_SETTING)) ?? 'default'
    replyPlacement.value = (await store.getSetting<ReplyPlacement>(REPLY_PLACEMENT_SETTING)) ?? 'bottom'
    splitPreview.value = (await store.getSetting<boolean>(SPLIT_PREVIEW_SETTING)) ?? false
    showAvatars.value = (await store.getSetting<boolean>(SHOW_AVATARS_SETTING)) ?? true
    sidebarHidden.value = (await store.getSetting<boolean>(SIDEBAR_HIDDEN_SETTING)) ?? false
    uiZoom.value = (await store.getSetting<number>(UI_ZOOM_SETTING)) ?? UI_ZOOM.default
    contentTextSize.value = (await store.getSetting<number>(CONTENT_TEXT_SIZE_SETTING)) ?? CONTENT_TEXT_SIZE.default
    imageMaxWidth.value = (await store.getSetting<number>(IMAGE_MAX_WIDTH_SETTING)) ?? IMAGE_MAX_WIDTH.default
    showInMenuBar.value = (await store.getSetting<boolean>(MENU_BAR_SETTING)) ?? true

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

const policy = computed<StatePolicy>(() => ({
  ...DEFAULT_POLICY,
  ignoredLogins: ignoredLogins.value,
  countedBots: countedBots.value,
}))

/** Every thread with its state. Everything the panes show is a view over this. */
const threads = computed<ThreadView[]>(() => {
  const me = viewer.value
  if (!me) return []
  return deriveThreadViews({
    snapshots: snapshots.value.values(),
    viewer: me,
    local: local.value,
    policy: policy.value,
    approvalRules: { reviewBots: reviewBots.value, requireAllApprovals: requireAllApprovals.value },
  })
})

const needsYouCounts = computed(() => needsYouByPr(threads.value))
const needsYouSince = computed(() => needsYouSinceByPr(threads.value))

const titleParser = computed(() => titleParserFor(titleFormat.value))

/** What each repo's sidebar section and stacks are built from, so both say the same. */
const repoInputs = computed<SidebarInput[]>(() => {
  const me = viewer.value
  if (!me) return []
  const byRepo = new Map<string, PullSnapshot[]>()
  for (const s of snapshots.value.values()) {
    const list = byRepo.get(s.pr.repo)
    if (list) list.push(s)
    else byRepo.set(s.pr.repo, [s])
  }
  const counts = needsYouCounts.value
  const since = needsYouSince.value
  return repos.value.map(repo => ({
    repo,
    snapshots: byRepo.get(repo) ?? [],
    viewer: me,
    needsYou: key => counts.get(key) ?? 0,
    needsYouSince: key => since.get(key) ?? null,
    localBranches: localBranches.value[repo],
    titleParser: titleParser.value,
    reviewBots: reviewBots.value,
    requireAllApprovals: requireAllApprovals.value,
    stackName: stackNamesEnabled.value
      ? keys => findStackName(keys, savedStackNames.value[repo] ?? [])?.name ?? null
      : undefined,
  }))
})

const sidebar = computed<SidebarRepo[]>(() => repoInputs.value.map(buildSidebarRepo))

/** Every stack by repo, with everyone's PRs together. */
const stackViews = computed(
  () => new Map<string, StackView[]>(repoInputs.value.map(input => [input.repo, buildStackViews(input)])),
)

/** What the Overview can list, by repo. */
const overviewItems = computed(
  () =>
    new Map<string, OverviewItem[]>(
      repoInputs.value.map(input => [input.repo, buildOverviewItems(input, stackViews.value.get(input.repo) ?? [])]),
    ),
)

const currentView = computed<ViewDefinition | null>(() => {
  const current = selection.value
  if (current.kind === 'pr') {
    const pr = snapshots.value.get(current.prKey)?.pr
    return pr ? prView(pr.key, `#${pr.number} ${pr.title}`) : null
  }
  if (isPage(current)) return null
  if (current.id === 'inbox') return inboxView
  if (current.id === 'waiting') return waitingView
  return null
})

/**
 * A PR's role, worked out when asked for. Most PRs are never in these lists, and working
 * one out reads all of its messages for mentions.
 */
const roleOf = computed(() => {
  const all = snapshots.value
  const me = viewer.value
  const known = new Map<string, PrRole>()
  return (prKey: string): PrRole => {
    let role = known.get(prKey)
    if (!role) {
      const snapshot = all.get(prKey)
      role = snapshot && me ? deriveRole(snapshot, me) : 'other'
      known.set(prKey, role)
    }
    return role
  }
})

const filterableFolder = computed<FilterableFolder | null>(() => {
  const current = selection.value
  return current.kind === 'folder' && isFilterable(current.id) ? current.id : null
})

const currentGroups = computed<ViewGroup[]>(() => {
  const view = currentView.value
  if (!view) return []
  const folder = filterableFolder.value
  return runView(view, folder ? filterByRole(threads.value, folderFilters.value[folder], roleOf.value) : threads.value)
})

/** Counted before filtering, so each tab says what it would show. */
const currentRoleCounts = computed<RoleCounts | null>(() => {
  const view = currentView.value
  if (!view || !filterableFolder.value) return null
  return roleCounts(
    runView(view, threads.value).flatMap(g => g.threads),
    roleOf.value,
  )
})

const stackOf = computed(() => {
  const membership = stackMembership(sidebar.value)
  return (prKey: string): StackRef | null => membership.get(prKey) ?? null
})

/** The thread list as a tree, when it's a folder of threads in its grouped view. */
const currentThreadTree = computed<GroupNode<ThreadView>[] | null>(() => {
  const current = selection.value
  if (
    current.kind !== 'folder' ||
    folderById(current.id).list !== 'threads' ||
    folderViews.value[current.id] !== 'grouped'
  )
    return null
  return groupByStackAndPr(
    currentGroups.value.flatMap(g => g.threads),
    t => t.pr.key,
    stackOf.value,
  )
})

const inboxThreads = computed(() => runView(inboxView, threads.value)[0]!.threads)
const waitingThreads = computed(() => runView(waitingView, threads.value)[0]!.threads)

const folderCounts = computed(() => ({
  inbox: inboxThreads.value.length,
  waiting: waitingThreads.value.length,
}))

const findThread = (threadKey: string | null | undefined): ThreadView | null =>
  threads.value.find(t => t.thread.key === threadKey) ?? null

const selectedThread = computed(() => findThread(selectedThreadKey.value))

/** The PR the panes are about: the selected one, or the one the open thread is on. */
const currentPr = computed<PullRequest | null>(() => {
  const current = selection.value
  if (current.kind === 'pr') return snapshots.value.get(current.prKey)?.pr ?? null
  if (isPage(current)) return null
  return selectedThread.value?.pr ?? null
})

const mainThread = computed(
  () => threads.value.find(t => t.pr.key === currentPr.value?.key && t.thread.kind === 'main') ?? null,
)

const currentStack = computed<StackView | null>(() => {
  const pr = currentPr.value
  if (!pr) return null
  return stackViews.value.get(pr.repo)?.find(stack => stack.members.some(m => m.pr.key === pr.key)) ?? null
})

const sources = computed(() => linkSources(linkRules.value))

const currentSnapshot = computed(() => (currentPr.value ? (snapshots.value.get(currentPr.value.key) ?? null) : null))

/** Links that tools posted on the current PR, such as its Linear issues. */
const currentPrLinks = computed<PrLinkGroup[]>(() =>
  currentSnapshot.value ? resolvePrLinks(currentSnapshot.value, sources.value) : [],
)

/** Comments on the current PR that its links come from, with the label of their group. */
const currentLinkComments = computed(() =>
  currentSnapshot.value ? linkSourceEvents(currentSnapshot.value, sources.value) : new Map<string, string>(),
)

/** How many open PRs a rule would show links on, so a new one can be judged before saving. */
function linkRuleReach(rule: LinkRule): number {
  const source = compileRule(rule)
  return [...snapshots.value.values()].filter(s => s.pr.status === 'open' && resolvePrLinks(s, [source]).length > 0)
    .length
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

/** Where the open thread starts. A new object each time, so reopening goes back there. */
const openedAt = shallowRef<{ messageId: string | null }>({ messageId: null })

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
const mentionables = shallowRef<Record<string, MentionableUser[]>>({})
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
  const { store } = services()
  const next = { ...checkouts.value }
  if (path) next[repo] = path
  else delete next[repo]
  checkouts.value = next
  await store.setSetting(CHECKOUTS_SETTING, next)
  void refreshLocalBranches(repo, true)
}

const reposWithGraphiteComments = computed(() => {
  const found = new Set<string>()
  for (const s of snapshots.value.values()) {
    if (!found.has(s.pr.repo) && hasGraphiteComment(s)) found.add(s.pr.repo)
  }
  return found
})

const providerModeOf = (repo: string): ProviderMode => providerModes.value[repo] ?? 'auto'

const graphiteDetected = (repo: string) =>
  Boolean(graphiteCheckouts.value[repo]) || reposWithGraphiteComments.value.has(repo)

const providerOf = (repo: string): Provider => resolveProvider(providerModeOf(repo), graphiteDetected(repo))

const hostNameOf = (repo: string): string => PROVIDER_LABELS[providerOf(repo)]

const prHeaderOf = (prKey: string): PrGroupHeader | null => {
  const pr = snapshots.value.get(prKey)?.pr
  return pr ? prGroupHeader(pr, titleParser.value) : null
}

/** Where a thread lives on the web, on its repo's provider. */
function threadUrlFor(view: ThreadView): string {
  const snapshot = snapshots.value.get(view.pr.key)
  return threadWebUrl({
    thread: view.thread,
    pr: view.pr,
    commentId: snapshot && firstCommentId(snapshot, view.thread.key),
    provider: providerOf(view.pr.repo),
  })
}

async function setProviderMode(repo: string, mode: ProviderMode) {
  const { store } = services()
  const next = { ...providerModes.value }
  if (mode === 'auto') delete next[repo]
  else next[repo] = mode
  providerModes.value = next
  await store.setSetting(PROVIDERS_SETTING, next)
}

async function setFolderFilter(folder: FilterableFolder, filter: RoleFilter) {
  const { store } = services()
  folderFilters.value = { ...folderFilters.value, [folder]: filter }
  await store.setSetting(FOLDER_FILTERS_SETTING, folderFilters.value)
}

async function setOverviewRepo(repo: string | null) {
  const { store } = services()
  overviewRepoSetting.value = repo
  await store.setSetting(OVERVIEW_REPO_SETTING, repo)
}

async function setOverviewFilter(filter: RoleFilter) {
  const { store } = services()
  overviewFilter.value = filter
  await store.setSetting(OVERVIEW_FILTER_SETTING, filter)
}

async function setOverviewSort(sort: OverviewSort) {
  const { store } = services()
  overviewSort.value = sort
  await store.setSetting(OVERVIEW_SORT_SETTING, sort)
}

async function setFolderView(folder: FolderId, view: FolderView) {
  const { store } = services()
  folderViews.value = { ...folderViews.value, [folder]: view }
  await store.setSetting(FOLDER_VIEWS_SETTING, folderViews.value)
}

async function setIgnoredLogins(logins: string[]) {
  const { store } = services()
  ignoredLogins.value = logins
  await store.setSetting(POLICY_SETTING, logins)
}

async function setLinkRules(rules: LinkRule[]) {
  const { store } = services()
  linkRules.value = rules
  await store.setSetting(LINK_RULES_SETTING, rules)
}

async function setCountedBots(logins: string[]) {
  const { store } = services()
  countedBots.value = logins
  await store.setSetting(COUNTED_BOTS_SETTING, logins)
}

async function setReviewBots(logins: string[]) {
  const { store } = services()
  reviewBots.value = logins
  await store.setSetting(REVIEW_BOTS_SETTING, logins)
}

async function setRequireAllApprovals(required: boolean) {
  const { store } = services()
  requireAllApprovals.value = required
  await store.setSetting(REQUIRE_ALL_APPROVALS_SETTING, required)
}

async function setTitleFormat(format: string) {
  const { store } = services()
  titleFormat.value = format
  await store.setSetting(TITLE_FORMAT_SETTING, format)
}

async function setPrListDensity(density: PrListDensity) {
  const { store } = services()
  prListDensity.value = density
  await store.setSetting(DENSITY_SETTING, density)
}

async function setReplyPlacement(placement: ReplyPlacement) {
  const { store } = services()
  replyPlacement.value = placement
  await store.setSetting(REPLY_PLACEMENT_SETTING, placement)
}

async function setSplitPreview(split: boolean) {
  const { store } = services()
  splitPreview.value = split
  await store.setSetting(SPLIT_PREVIEW_SETTING, split)
}

async function setShowAvatars(show: boolean) {
  const { store } = services()
  showAvatars.value = show
  await store.setSetting(SHOW_AVATARS_SETTING, show)
}

async function setSidebarHidden(hidden: boolean) {
  const { store } = services()
  sidebarHidden.value = hidden
  await store.setSetting(SIDEBAR_HIDDEN_SETTING, hidden)
}

async function setUiZoom(percent: number) {
  const { store } = services()
  uiZoom.value = clampSize(percent, UI_ZOOM)
  await store.setSetting(UI_ZOOM_SETTING, uiZoom.value)
}

async function setContentTextSize(size: number) {
  const { store } = services()
  contentTextSize.value = clampSize(size, CONTENT_TEXT_SIZE)
  await store.setSetting(CONTENT_TEXT_SIZE_SETTING, contentTextSize.value)
}

async function setImageMaxWidth(width: number) {
  const { store } = services()
  imageMaxWidth.value = clampSize(width, IMAGE_MAX_WIDTH)
  await store.setSetting(IMAGE_MAX_WIDTH_SETTING, imageMaxWidth.value)
}

async function setShowInMenuBar(show: boolean) {
  const { store } = services()
  showInMenuBar.value = show
  await store.setSetting(MENU_BAR_SETTING, show)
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
    folderViews,
    setFolderView,
    folderFilters,
    setFolderFilter,
    overviewRepo,
    setOverviewRepo,
    overviewFilter,
    setOverviewFilter,
    overviewSort,
    setOverviewSort,
    filterableFolder,
    currentRoleCounts,
    roleOf,
    folderCounts,
    inboxThreads,
    waitingThreads,
    checkouts,
    setCheckout,
    providerModeOf,
    providerOf,
    hostNameOf,
    setProviderMode,
    policy,
    ignoredLogins,
    setIgnoredLogins,
    countedBots,
    setCountedBots,
    reviewBots,
    setReviewBots,
    requireAllApprovals,
    setRequireAllApprovals,
    linkRules,
    setLinkRules,
    linkRuleReach,
    currentPrLinks,
    currentLinkComments,
    titleFormat,
    titleParser,
    setTitleFormat,
    prListDensity,
    setPrListDensity,
    replyPlacement,
    setReplyPlacement,
    splitPreview,
    setSplitPreview,
    showAvatars,
    setShowAvatars,
    sidebarHidden,
    setSidebarHidden,
    uiZoom,
    setUiZoom,
    contentTextSize,
    setContentTextSize,
    imageMaxWidth,
    setImageMaxWidth,
    showInMenuBar,
    setShowInMenuBar,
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
