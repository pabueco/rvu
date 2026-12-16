import type { Action } from '@core/actions/action'
import { BACKGROUND_ENV } from '@core/actions/env'
import {
  endRun,
  failedToStart,
  isRunning,
  outcomeOf,
  reconcile,
  runNotification,
  runsToPrune,
  staleRuns,
  startRun,
  type ActionRun,
  type LiveRun,
} from '@core/actions/run'
import {
  hasNews,
  isBusy,
  newsAfter,
  readRunState,
  runStatus,
  stateNotification,
  type RunState,
} from '@core/actions/runState'
import { repoOfPrKey, type PullRequest } from '@core/domain/types'
import { matchesRole } from '@core/views/roleFilter'
import { entryPrKey, folderEntries, panelRuns, prNumberOf } from '@core/views/runList'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { unreadMarks } from '@core/views/unread'
import { disposeTerminal, lastTerminalSize } from '~/platform/terminals'
import { errorText } from '~/lib/errorText'
import {
  onRunEnded,
  onRunState,
  runCancel,
  runsList,
  runsPrune,
  type RunEnded,
  type RunStateCode,
} from '~/platform/runs'
import { nowIso } from '~/lib/time'
import { actionsPreference, runPanelOpenPreference } from './preferences/settings'
import { allReviews } from './useAgentReviews'
import { useAttempt } from './useAttempt'
import { notify } from './useNotifications'
import { usePreferences } from './usePreferences'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { processEnded, startProcess } from './workspace/runProcess'
import { services, whenReady } from './workspace/services'

const { actions, runPanelOpen, setRunPanelOpen, folderViews, folderFilters, setFolderFilter, notificationSettings } =
  usePreferences()

/** Every run in the history, newest first. */
const runs = shallowRef<ActionRun[]>([])
/** One for the whole app: only that run's terminal is on screen. */
const selectedRunId = ref<string | null>(null)
/**
 * Runs saved but not yet spawned. The first one waits for the login environment.
 * A terminal attaching before the host knows the run would get nothing.
 */
const starting = shallowRef(new Set<string>())
/** Runs the viewer asked to stop, until they have. */
const cancelling = shallowRef(new Set<string>())
/** What the running programs last said about themselves, by run id. One that says nothing has none. */
const states = shallowRef<ReadonlyMap<string, RunState>>(new Map())
/** The running sessions that need the viewer or finished their turn, and weren't looked at since. */
const news = shallowRef<ReadonlySet<string>>(new Set())
/** The PRs a run opened the panel for, whatever the setting says. */
const openedFor = shallowRef<ReadonlySet<string>>(new Set())
/** A new object each time, so asking twice for the same run still counts. */
const focusRequest = shallowRef<{ runId: string } | null>(null)
// Shared and cheap to start, and `watchedRunId` below needs it before any caller exists.
const windowFocused = useWindowFocus()

function apply(changed: ActionRun[]) {
  const byId = new Map(runs.value.map(run => [run.id, run]))
  for (const run of changed) byId.set(run.id, run)
  runs.value = [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

async function save(changed: ActionRun[]) {
  if (!changed.length) return
  apply(changed)
  await services().store.saveRuns(changed)
}

const findRun = (id: string | null) => runs.value.find(run => run.id === id) ?? null

/** The PR on screen's runs, for the panel. */
const currentPrRuns = computed(() => {
  const pr = useWorkspace().currentPr.value
  return pr ? panelRuns(runs.value, pr.key) : []
})

/** The folder shows the selected run's terminal in its own detail pane, so the panel would show it twice. */
const inActionsFolder = computed(() => {
  const selection = useWorkspace().selection.value
  return selection.kind === 'folder' && selection.id === 'actions'
})

/** What the Actions folder lists, runs and reviews, as its filter has it. */
const folderEntryList = computed(() => {
  const { roleOf } = useWorkspace()
  return folderEntries(runs.value, allReviews.value, folderFilters.value.actions, roleOf.value)
})

/** The same, by stack and PR, while the folder is grouped. */
const folderEntryTree = computed(() => {
  const { stackOf } = useWorkspace()
  return folderViews.value.actions === 'grouped'
    ? groupByStackAndPr(folderEntryList.value, entryPrKey, stackOf.value)
    : null
})

/** Runs and reviews at work, for the Actions row's spinner. A session waiting for the viewer isn't. */
const busyCount = computed(
  () =>
    runs.value.filter(run => isBusy(run, states.value.get(run.id))).length +
    allReviews.value.filter(review => review.status === 'running').length,
)

const panelOpenFor = (prKey: string) => runPanelOpen.value || openedFor.value.has(prKey)

/** Where the panel can show: on a PR, which the Actions folder's own detail pane already does for its runs. */
const panelAvailable = computed(() => useWorkspace().currentPr.value !== null && !inActionsFolder.value)

const panelVisible = computed(() => {
  const pr = useWorkspace().currentPr.value
  return panelAvailable.value && pr !== null && panelOpenFor(pr.key)
})

/** The run whose terminal is on screen, if any. */
const shownRunId = computed(() => {
  const list = inActionsFolder.value ? runs.value : panelVisible.value ? currentPrRuns.value : []
  return list.some(run => run.id === selectedRunId.value) ? selectedRunId.value : null
})

/** The run in front of the viewer, if any. Its ending is no news to them. */
const watchedRunId = computed(() => (windowFocused.value ? shownRunId.value : null))

/** Where unread dots show: the Inbox for threads, and Actions and PR rows for runs and reviews. */
const unread = computed(() => unreadMarks(useWorkspace().inboxThreads.value, runs.value, allReviews.value, news.value))

/** Selects the run and opens the panel for its PR, which is where it shows outside the Actions folder. */
function showRun(run: ActionRun) {
  selectedRunId.value = run.id
  openedFor.value = new Set(openedFor.value).add(run.prKey)
}

const openPanel = () => setRunPanelOpen(true)

async function closePanel() {
  const pr = useWorkspace().currentPr.value
  if (pr) openedFor.value = new Set([...openedFor.value].filter(key => key !== pr.key))
  await setRunPanelOpen(false)
}

async function togglePanel() {
  if (!panelAvailable.value) return
  await (panelVisible.value ? closePanel() : openPanel())
}

function setNews(runId: string, isNews: boolean) {
  const next = new Set(news.value)
  if (isNews) next.add(runId)
  else next.delete(runId)
  news.value = next
}

/** A running session's news isn't stored, so only an ended run is saved as read. */
async function markRead(run: ActionRun) {
  setNews(run.id, false)
  if (!isRunning(run)) await save([{ ...run, readAt: nowIso() }])
}
const markUnread = (run: ActionRun) => save([{ ...run, readAt: null }])

async function dismiss(run: ActionRun) {
  if (isRunning(run)) return
  await save([{ ...run, dismissed: true }])
  disposeTerminal(run.id)
}

async function clearFinished(prKey: string) {
  const finished = panelRuns(runs.value, prKey).filter(run => !isRunning(run))
  await save(finished.map(run => ({ ...run, dismissed: true })))
  for (const run of finished) disposeTerminal(run.id)
}

function setState(runId: string, state: RunState) {
  states.value = new Map(states.value).set(runId, state)
}

/** A run that ended takes no state: a job it left in the background can still print one. */
function onState({ runId, code }: RunStateCode) {
  const run = findRun(runId)
  const state = readRunState(code)
  if (!run || !isRunning(run) || !state) return

  const before = states.value.get(runId)
  const isNews = newsAfter(news.value.has(runId), before, state, watchedRunId.value === runId)
  setState(runId, state)
  setNews(runId, isNews)
  if (!isNews || before?.phase === state.phase) return

  const notification = stateNotification(run, state, prNumberOf(run.prKey), notificationSettings.value.runs)
  if (notification) notify(notification)
}

async function onEnded(ended: RunEnded) {
  const run = findRun(ended.runId)
  if (run && isRunning(run)) await recordEnd(run, ended)

  await processEnded(ended.runId)
}

async function recordEnd(run: ActionRun, exit: RunEnded) {
  const watched = watchedRunId.value === run.id
  // Quitting a session that had nothing to do is no news, though a finished turn nobody saw still is.
  const rested = runStatus(run, states.value.get(run.id)) === 'idle'
  const known = watched || (rested && !news.value.has(run.id))
  const ended = endRun(run, outcomeOf(exit, cancelling.value.has(run.id), nowIso()), known)
  forgetProgress(run.id)
  await save([ended])

  const notification =
    watched || rested ? null : runNotification(ended, prNumberOf(run.prKey), notificationSettings.value.runs)
  if (notification) notify(notification)

  // Actions often add worktrees, or commit in them.
  void useWorktrees().refresh(repoOfPrKey(run.prKey))
}

/** Drops what only a running run has. */
function forgetProgress(runId: string) {
  states.value = new Map([...states.value].filter(([id]) => id !== runId))
  setNews(runId, false)
  cancelling.value = new Set([...cancelling.value].filter(id => id !== runId))
}

/** One heard since the host was asked is newer than its answer. */
function adoptStates(live: LiveRun[]) {
  for (const { runId, state: code } of live) {
    const run = findRun(runId)
    const state = code && readRunState(code)
    if (run && isRunning(run) && state && !states.value.has(runId)) setState(runId, state)
  }
}

/** Pulls in what happened while the page wasn't there, and trims the history. */
async function load() {
  const { store } = services()
  await actionsPreference.load()
  await runPanelOpenPreference.load()

  // Before listing, so an end or a state between the two isn't missed. One before it is in the list.
  await onRunEnded(ended => void onEnded(ended))
  await onRunState(onState)
  runs.value = await store.listRuns()
  const live = await runsList()
  const reconciled = reconcile(runs.value, live, nowIso())
  apply(reconciled)
  adoptStates(live)
  // Panels open with only what's news.
  await save([...reconciled, ...staleRuns(runs.value).map(run => ({ ...run, dismissed: true }))])

  const pruned = runsToPrune(runs.value)
  await store.deleteRuns(pruned)
  runs.value = runs.value.filter(run => !pruned.includes(run.id))
  await runsPrune(runs.value.map(run => run.id))

  watchSelection()
}

function watchSelection() {
  // A new PR on screen, or the selected run leaving its list, selects the newest one there.
  // The Actions folder lists every run, and its selection is the viewer's.
  watch(
    [currentPrRuns, inActionsFolder],
    ([list, inFolder]) => {
      if (inFolder || list.some(run => run.id === selectedRunId.value)) return
      selectedRunId.value = list[0]?.id ?? null
    },
    { immediate: true },
  )
  // Coming into view is reading it.
  watch(watchedRunId, id => {
    const run = findRun(id)
    if (run && hasNews(run, news.value)) void markRead(run)
  })
}

/** From a notification: the Actions folder with that run selected, which works even once its PR has closed. */
export async function openRun(runId: string) {
  const { select, roleOf } = useWorkspace()
  select({ kind: 'folder', id: 'actions' })
  const run = findRun(runId)
  if (!run) return
  // It was asked for, so the list shouldn't hide it.
  if (!matchesRole(folderFilters.value.actions, roleOf.value(run.prKey))) await setFolderFilter('actions', 'all')
  selectedRunId.value = run.id
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(load)
}

/** PR actions: what the viewer defined, and their runs. Reads the workspace, which never reads this. */
export function useActionRuns() {
  init()
  const { snapshots } = useWorkspace()
  const { folderOf } = useWorktrees()
  const toast = useToast()
  const attempt = useAttempt()

  /**
   * Selects it, unless that would take the viewer away from a program they're typing
   * into. A terminal run opens the panel and takes the keyboard. A background one
   * stays out of the way, with a toast if its panel is closed.
   */
  function reveal(run: ActionRun) {
    const selected = findRun(selectedRunId.value)
    const busy = selected && isRunning(selected) && selected.mode === 'terminal'
    if (run.mode === 'terminal') {
      showRun(run)
      focusRequest.value = { runId: run.id }
      return
    }
    if (!busy) selectedRunId.value = run.id
    if (!panelOpenFor(run.prKey) && !inActionsFolder.value) {
      toast.add({ title: `Started ${run.actionName}`, actions: [{ label: 'Show', onClick: () => showRun(run) }] })
    }
  }

  async function launch(action: Action, pr: PullRequest) {
    // Starting a prompt comes with the agents' terminals.
    if (action.does === 'prompt') {
      toast.add({ title: `${action.name} is a prompt, which can’t be started yet.`, color: 'error' })
      return
    }

    const run = startRun(
      {
        actionId: action.id,
        actionName: action.name,
        command: action.command,
        mode: action.mode,
        prKey: pr.key,
        prTitle: pr.title,
        folder: null,
        agent: null,
        note: '',
        items: [],
      },
      crypto.randomUUID(),
      nowIso(),
    )
    // Before it's listed, since being listed can put its terminal on screen.
    starting.value = new Set([...starting.value, run.id])
    try {
      // Saved before starting, so a run that starts can't go unrecorded.
      await save([run])
    } catch (e) {
      starting.value = new Set([...starting.value].filter(id => id !== run.id))
      toast.add({ title: `Couldn’t start ${run.actionName}: ${errorText(e)}`, color: 'error' })
      return
    }
    reveal(run)
    try {
      const folder = await folderOf(pr)
      if (!folder) throw new Error(`Set a checkout for ${pr.repo} to run actions.`)
      await save([{ ...run, folder }])
      await startProcess({
        runId: run.id,
        pr,
        command: run.command,
        folder,
        sessionId: crypto.randomUUID(),
        tools: [],
        files: {},
        env: run.mode === 'background' ? BACKGROUND_ENV : {},
        input: { kind: 'terminal', ...lastTerminalSize() },
      })
    } catch (e) {
      await save([failedToStart(run, errorText(e), nowIso(), watchedRunId.value === run.id)])
    } finally {
      starting.value = new Set([...starting.value].filter(id => id !== run.id))
    }
  }

  /** Picking an action that's already running on the PR shows that run rather than starting another. */
  async function start(action: Action, pr: PullRequest) {
    const running = runs.value.find(run => run.actionId === action.id && run.prKey === pr.key && isRunning(run))
    if (running) {
      if (running.dismissed) await save([{ ...running, dismissed: false }])
      showRun(running)
      if (running.mode === 'terminal') focusRequest.value = { runId: running.id }
      return
    }
    await launch(action, pr)
  }

  /** The action as it's defined now, so a fixed command takes effect, or as it ran if it's gone. */
  async function runAgain(run: ActionRun) {
    const pr = snapshots.value.get(run.prKey)?.pr
    if (!pr) {
      toast.add({ title: 'That PR isn’t stored any more, so it can’t run again.', color: 'error' })
      return
    }
    const action: Action = actions.value.find(a => a.id === run.actionId) ?? {
      id: run.actionId,
      name: run.actionName,
      does: 'command',
      command: run.command,
      mode: run.mode,
      checksOutPr: false,
      repos: null,
    }
    await launch(action, pr)
  }

  async function cancel(run: ActionRun) {
    if (!isRunning(run)) return
    cancelling.value = new Set([...cancelling.value, run.id])
    await attempt(
      () => runCancel(run.id),
      message => `Couldn’t cancel ${run.actionName}: ${message}`,
    )
  }

  return {
    runs,
    states,
    news,
    hasNews: (run: ActionRun) => hasNews(run, news.value),
    currentPrRuns,
    folderEntryList,
    folderEntryTree,
    busyCount,
    selectedRunId,
    openedFor,
    panelAvailable,
    panelVisible,
    openPanel,
    closePanel,
    togglePanel,
    inActionsFolder,
    unread,
    starting,
    cancelling,
    focusRequest,
    start,
    runAgain,
    cancel,
    dismiss,
    clearFinished,
    markRead,
    markUnread,
  }
}
