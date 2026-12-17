import { BACKGROUND_ENV } from '@core/actions/env'
import {
  endRun,
  failedToStart,
  isRunning,
  isUnread,
  outcomeOf,
  reconcile,
  runNotification,
  runsToPrune,
  staleRuns,
  startRun,
  type ActionRun,
  type LiveRun,
  type NewRun,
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
import { refused } from '@core/agents/mcp'
import type { ItemRef } from '@core/actions/items'
import type { RunAgent } from '@core/agents/agent'
import type { CodeVersion } from '@core/agents/references'
import { reportOfRun, runsOfReport, runsWithNews, type Report } from '@core/agents/reports'
import { REPORTING_TOOLS } from '@core/agents/reportTools'
import { repoOfPrKey, type PullRequest } from '@core/domain/types'
import { matchesRole } from '@core/views/roleFilter'
import { folderRuns, panelRuns, prNumberOf } from '@core/views/runList'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { unreadMarks } from '@core/views/unread'
import { disposeTerminal, lastTerminalSize } from '~/platform/terminals'
import { errorText } from '~/lib/errorText'
import { onRunState, runsList, runsPrune, type RunEnded, type RunStateCode } from '~/platform/runs'
import { nowIso } from '~/lib/time'
import { actionsPreference, runPanelOpenPreference } from './preferences/settings'
import { cleanUpCopies, codeIn, watchClosedPrs } from './agentFolders'
import { answerReporting } from './reportCalls'
import { useAttempt } from './useAttempt'
import { notify } from './useNotifications'
import { usePreferences } from './usePreferences'
import { useReports } from './useReports'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import {
  forgetProcess,
  listenToProcesses,
  OUTSIDE_RUN,
  resumeProcess,
  runningProcesses,
  startProcess,
  stopProcess,
  type ProcessOwner,
} from './workspace/runProcess'
import { services, whenReady } from './workspace/services'

const { runPanelOpen, setRunPanelOpen, folderViews, folderFilters, setFolderFilter, notificationSettings } =
  usePreferences()

/** Every run in the history, newest first. */
const runs = shallowRef<ActionRun[]>([])
/** One for the whole app: only that run's terminal is on screen. */
const selectedRunId = ref<string | null>(null)
/**
 * Runs that are listed while what they need is prepared and their process is spawned, which waits for the login
 * environment the first time. A terminal attaching before the host knows the run would get nothing.
 */
const starting = shallowRef(new Set<string>())
/** Runs the viewer asked to stop, until they have. */
const cancelling = shallowRef(new Set<string>())
/** What the running programs last said about themselves, by run id. One that says nothing has none. */
const states = shallowRef<ReadonlyMap<string, RunState>>(new Map())
/** The running sessions that need the viewer or finished their turn, and weren't looked at since. */
const sessionNews = shallowRef<ReadonlySet<string>>(new Set())
/** The PRs a run opened the panel for, whatever the setting says. */
const openedFor = shallowRef<ReadonlySet<string>>(new Set())
/** The report the Agent tab shows, also by one of its items. Null while the tab isn't on screen. Set by `useAgentTab`. */
export const reportOnScreen = shallowRef<{ prKey: string; key: string } | null>(null)
/** A new object each time, so asking twice for the same run still counts. */
const focusRequest = shallowRef<{ runId: string } | null>(null)
// Shared and cheap to start, and what's watched below needs it before any caller exists.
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

/** Runs with an item that needs the viewer, until they look at the run or at its report. */
const itemNews = computed(() => {
  const { reports, items } = useReports()
  return runsWithNews(reports.value, items.value)
})

/** Every run with news besides its end. */
const news = computed<ReadonlySet<string>>(() => new Set([...sessionNews.value, ...itemNews.value]))

/** What Open report opens, if the run reported. */
function reportOf(run: ActionRun): Report | null {
  const { reports, items } = useReports()
  return reportOfRun(run.id, reports.value, items.value)
}

const findRun = (id: string | null) => runs.value.find(run => run.id === id) ?? null

/** Changes the run as it is at that moment, which may have ended since it was read. */
async function changeRun(id: string, edit: (run: ActionRun) => ActionRun) {
  const run = findRun(id)
  if (run) await save([edit(run)])
}

/**
 * The code a run's agent points at: what the run reads if that's fixed, else the PR's folder as it is now. Null when
 * rvu can't tell, such as in a folder that's no checkout. What's reported is kept all the same.
 */
async function codeOf({ code, folder, prKey }: ActionRun): Promise<CodeVersion | null> {
  if (code) return code

  const pr = useWorkspace().snapshots.value.get(prKey)?.pr
  if (!pr) return null

  const { isOwnCopy, isCheckedOutIn, checkedOutIn } = useWorktrees()
  // The PR may have been checked out elsewhere since the run started. A session in rvu's copy stays there.
  const isThere = folder !== null && (isOwnCopy(folder) || (await isCheckedOutIn(folder, pr)))
  const readIn = isThere ? folder : ((await checkedOutIn(pr)) ?? folder)
  if (!readIn) return null

  return codeIn(pr, readIn).catch(() => null)
}

/**
 * The host gives up on a call after 30 seconds (`CALL_TIMEOUT` in `mcp.rs`) and has the agent send it again, which
 * would report the same thing twice. A fetch or a snapshot can take longer, so it's reported without its code then.
 */
const READ_CODE_FOR_MS = 20_000

const codeInTime = (run: ActionRun): Promise<CodeVersion | null> =>
  Promise.race([codeOf(run), new Promise<null>(resolve => setTimeout(() => resolve(null), READ_CODE_FOR_MS))])

/** From the run as it's kept, so a reload of the page changes nothing for its agent. */
const ownerOf = (runId: string): ProcessOwner => ({
  async onCall(call) {
    const run = findRun(runId)
    if (!run) return refused('This run is over.')

    return answerReporting(run, call, () => codeInTime(run))
  },
  // A command has no agent of rvu's, so there's no session to continue.
  onSession: sessionId => changeRun(runId, run => ({ ...run, agent: run.agent && { ...run.agent, sessionId } })),
  async onEnd(ended, stopped) {
    const run = findRun(runId)
    if (run && isRunning(run)) await recordEnd(run, ended, stopped)
  },
})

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

/** What the Actions folder lists, as its filter has it. */
const folderRunList = computed(() => folderRuns(runs.value, folderFilters.value.actions, useWorkspace().roleOf.value))

/** The same, by stack and PR, while the folder is grouped. */
const folderRunTree = computed(() => {
  const { stackOf } = useWorkspace()
  return folderViews.value.actions === 'grouped'
    ? groupByStackAndPr(folderRunList.value, run => run.prKey, stackOf.value)
    : null
})

/** Runs at work, for the Actions row's spinner. A session waiting for the viewer isn't. */
const busyCount = computed(() => runs.value.filter(run => isBusy(run, states.value.get(run.id))).length)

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

/** The report in front of the viewer, if any. Its items and its runs' ends are no news to them. */
const watchedReport = computed(() => {
  const shown = reportOnScreen.value
  return windowFocused.value && shown ? useReports().reportOf(shown.prKey, shown.key) : null
})

/** Where unread dots show: the Inbox for threads, and Actions and PR rows for runs. */
const unread = computed(() => unreadMarks(useWorkspace().inboxThreads.value, runs.value, news.value))

/** Whether the run can show where the viewer is: on its PR, or in the Actions folder. */
const canShowHere = (run: ActionRun) => inActionsFolder.value || useWorkspace().currentPr.value?.key === run.prKey

/** Another PR's run would only take away the terminal on screen. Its own PR selects it on the next visit. */
function selectIfOnScreen(run: ActionRun) {
  if (canShowHere(run)) selectedRunId.value = run.id
}

/** Selects the run and opens the panel for its PR, which is where it shows outside the Actions folder. */
function showRun(run: ActionRun) {
  selectIfOnScreen(run)
  openedFor.value = new Set(openedFor.value).add(run.prKey)
}

/** Shows a run that's already going, with the keyboard in its terminal. */
function showGoing(run: ActionRun): ActionRun {
  showRun(run)
  if (run.mode === 'terminal') focusRequest.value = { runId: run.id }
  return run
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

function setSessionNews(runId: string, isNews: boolean) {
  const next = new Set(sessionNews.value)
  if (isNews) next.add(runId)
  else next.delete(runId)
  sessionNews.value = next
}

function saveRead(ended: ActionRun[]) {
  const readAt = nowIso()
  return save(ended.map(run => ({ ...run, readAt })))
}

/** The runs with news among this report's items. */
const newsIn = (report: Report) => runsWithNews([report], useReports().items.value)

/** Only the reports where this run has news: in others it may be another run's, which wasn't looked at. */
async function readReportsOf(runId: string) {
  const { reports, markRead } = useReports()
  await Promise.all(reports.value.filter(report => newsIn(report).has(runId)).map(markRead))
}

/** A running session's news isn't stored, so only an ended run is saved as read. Its items' news is in their reports. */
async function markRead(run: ActionRun) {
  setSessionNews(run.id, false)
  await Promise.all([saveRead(isRunning(run) ? [] : [run]), readReportsOf(run.id)])
}

/** Looking at a report is also seeing that its runs ended. */
async function markReportRead(report: Report) {
  const { items, markRead } = useReports()
  const runIds = runsOfReport(report, items.value)
  await Promise.all([markRead(report), saveRead(runs.value.filter(run => runIds.has(run.id) && isUnread(run)))])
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
  const isNews = newsAfter(sessionNews.value.has(runId), before, state, watchedRunId.value === runId)
  setState(runId, state)
  setSessionNews(runId, isNews)
  // A session that rests may have checked the PR out, or committed.
  if (runStatus(run, state) === 'idle') void useWorktrees().refresh(repoOfPrKey(run.prKey))
  if (!isNews || before?.phase === state.phase) return

  const notification = stateNotification(run, state, prNumberOf(run.prKey), notificationSettings.value.runs)
  if (notification) notify(notification)
}

const isRunOfWatchedReport = ({ id }: ActionRun) =>
  watchedReport.value !== null && runsOfReport(watchedReport.value, useReports().items.value).has(id)

async function recordEnd(run: ActionRun, exit: RunEnded, stopped: boolean) {
  const watched = watchedRunId.value === run.id || isRunOfWatchedReport(run)
  // Quitting a session that had nothing to do is no news, though a finished turn nobody saw still is.
  const rested = runStatus(run, states.value.get(run.id)) === 'idle'
  const known = watched || (rested && !sessionNews.value.has(run.id))
  const ended = endRun(run, outcomeOf(exit, stopped, nowIso()), known)
  forgetProgress(run.id)
  await save([ended])

  const notification =
    watched || rested
      ? null
      : runNotification(ended, reportOf(ended), prNumberOf(run.prKey), notificationSettings.value.runs)
  if (notification) notify(notification)

  if (useWorktrees().isOwnCopy(run.folder)) cleanUpCopies()
  // Actions often add worktrees, or commit in them.
  void useWorktrees().refresh(repoOfPrKey(run.prKey))
}

/** Drops what only a running run has. */
function forgetProgress(runId: string) {
  states.value = new Map([...states.value].filter(([id]) => id !== runId))
  setSessionNews(runId, false)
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

  runs.value = await store.listRuns()
  // Known before anything is heard, or an agent's call would be turned away. This is before anything is saved, as
  // questions are heard through it too, whether or not saving works.
  for (const { id, prKey, folder, agent } of runs.value.filter(isRunning)) {
    resumeProcess({ runId: id, prKey, folder, sessionId: agent?.sessionId ?? null }, ownerOf(id))
  }
  // Before Rust is asked, so an end or a state between the two isn't missed. One before it is in Rust's list.
  await listenToProcesses()
  await onRunState(onState)

  // Panels open with only what's news. Picked before reconciling, so a run that quitting cut off still shows once:
  // that's the way back to its session.
  const stale = staleRuns(runs.value).filter(run => !hasNews(run, news.value))
  const live = await runsList()
  const reconciled = reconcile(runs.value, live, nowIso())
  apply(reconciled)
  adoptStates(live)
  for (const { id } of reconciled) await forgetProcess(id)
  watchClosedPrs()

  await save([...reconciled, ...stale.map(run => ({ ...run, dismissed: true }))])

  const pruned = runsToPrune(runs.value)
  await store.deleteRuns(pruned)
  runs.value = runs.value.filter(run => !pruned.includes(run.id))
  await runsPrune(await runsToKeep())

  watchSelection()
  watchReading()
}

/** Whose output and folder stay: the runs of the history and of stored questions, and what copied commands name. */
async function runsToKeep(): Promise<string[]> {
  const conversations = await services().store.listConversations()
  const turns = conversations.flatMap(conversation => conversation.turns)
  const questionRuns = turns.flatMap(turn => (turn.runId ? [turn.runId] : []))

  return [...runs.value.map(run => run.id), ...questionRuns, OUTSIDE_RUN]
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
}

/** Coming into view is reading it, also by being there at the start, and so is an item that becomes news in view. */
function watchReading() {
  watch(
    watchedRunId,
    id => {
      const run = findRun(id)
      if (run && hasNews(run, news.value)) void markRead(run)
    },
    { immediate: true },
  )
  watch(
    () => windowFocused.value && reportOnScreen.value,
    () => {
      if (watchedReport.value) void markReportRead(watchedReport.value)
    },
    { immediate: true },
  )

  // By the items' news, not by whether the run is unread, or "Mark as unread" would undo itself.
  watch(
    () => watchedRunId.value !== null && itemNews.value.has(watchedRunId.value),
    isNews => {
      if (isNews && watchedRunId.value) void readReportsOf(watchedRunId.value)
    },
  )
  watch(
    () => watchedReport.value !== null && newsIn(watchedReport.value).size > 0,
    isNews => {
      if (isNews && watchedReport.value) void markReportRead(watchedReport.value)
    },
  )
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

/** What a run's process starts with, once it's prepared. */
export interface RunStart {
  folder: string
  code: CodeVersion | null
  /** The ones that still exist. */
  items: ItemRef[]
  /** With the session it has from now on, so a run cut off before this has none to continue. */
  agent: RunAgent | null
  /** What the process gets, also when the run doesn't keep it. */
  sessionId: string
  env: Record<string, string>
  /** Given on stdin, without a terminal. Null runs the command in one. */
  prompt: string | null
}

const cancelled = (run: ActionRun): ActionRun => endRun(run, { status: 'cancelled', at: nowIso() }, true)

function doneStarting(runId: string) {
  starting.value = new Set([...starting.value].filter(id => id !== runId))
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  // Started first: by the time an agent's call is answered, the reports and their keys are known, and rvu's own copies.
  useReports()
  useWorktrees()
  whenReady(load)
}

/** The runs of PR actions, which `usePrActions` starts. Reads the workspace, which never reads this. */
export function useActionRuns() {
  init()
  const toast = useToast()
  const attempt = useAttempt()

  /**
   * Selects it, unless that would take the viewer away from a program they're typing
   * into. A terminal run opens the panel and takes the keyboard. A background one
   * stays out of the way.
   */
  function reveal(run: ActionRun) {
    if (run.mode === 'terminal') {
      showGoing(run)
      return
    }

    const selected = findRun(selectedRunId.value)
    const busy = selected && isRunning(selected) && selected.mode === 'terminal'
    if (!busy) selectIfOnScreen(run)
  }

  /** A background run works out of sight while its panel is closed. */
  function sayStarted(run: ActionRun) {
    if (run.mode === 'terminal' || panelOpenFor(run.prKey) || inActionsFolder.value) return

    // The viewer may have gone elsewhere by the time they click.
    const show = () => (canShowHere(run) ? showRun(run) : void openRun(run.id))
    toast.add({
      title: `Started ${run.actionName}`,
      actions: [{ label: 'Show', onClick: show }],
    })
  }

  const sayFailed = (run: ActionRun, error: string) =>
    toast.add({ title: `Couldn’t start ${run.actionName}: ${error}`, color: 'error' })

  /** Starts the run's process, unless the run was cancelled while this was prepared. */
  async function begin(runId: string, pr: PullRequest, { sessionId, env, prompt, ...known }: RunStart) {
    // Saved before starting, so what an agent reports is about the code it was given.
    await changeRun(runId, run => (isRunning(run) ? { ...run, ...known } : run))
    const run = findRun(runId)
    if (!run || !isRunning(run)) return

    await startProcess({
      runId,
      // The head it reads, which may not be the PR's newest.
      pr: known.code ? { ...pr, headOid: known.code.head } : pr,
      command: run.command,
      folder: known.folder,
      sessionId,
      tools: REPORTING_TOOLS,
      owner: ownerOf(runId),
      env: run.mode === 'background' ? { ...BACKGROUND_ENV, ...env } : env,
      input: prompt ? { kind: 'stdin', text: prompt } : { kind: 'terminal', ...lastTerminalSize() },
    })
    if (!cancelling.value.has(runId)) sayStarted(run)
  }

  /** One that was cancelled meanwhile stays cancelled. */
  async function failStart(runId: string, error: string) {
    const run = findRun(runId)
    if (!run || !isRunning(run)) return

    const isCancelled = cancelling.value.has(runId)
    if (!isCancelled && shownRunId.value !== runId) sayFailed(run, error)
    forgetProgress(runId)
    await save([isCancelled ? cancelled(run) : failedToStart(run, error, nowIso(), watchedRunId.value === runId)])
  }

  /**
   * Lists the run, then has `prepare` get it ready and start it. One that can't start ends as failed, with a toast
   * unless it's on screen. Null when it couldn't be saved.
   */
  async function launch(
    newRun: NewRun,
    pr: PullRequest,
    prepare: (start: (at: RunStart) => Promise<void>) => Promise<void>,
  ): Promise<ActionRun | null> {
    const run = startRun(newRun, crypto.randomUUID(), nowIso())
    // Before it's listed, since being listed can put its terminal on screen.
    starting.value = new Set([...starting.value, run.id])
    try {
      // Saved before starting, so a run that starts can't go unrecorded.
      await save([run])
    } catch (e) {
      doneStarting(run.id)
      runs.value = runs.value.filter(({ id }) => id !== run.id)
      sayFailed(run, errorText(e))
      return null
    }

    reveal(run)
    try {
      await prepare(at => begin(run.id, pr, at))
    } catch (e) {
      await failStart(run.id, errorText(e))
    } finally {
      doneStarting(run.id)
    }
    return run
  }

  async function cancel(run: ActionRun) {
    if (!isRunning(run)) return

    const isPreparing = starting.value.has(run.id) && !runningProcesses().some(({ runId }) => runId === run.id)
    if (isPreparing) {
      doneStarting(run.id)
      await changeRun(run.id, cancelled)
      return
    }

    cancelling.value = new Set([...cancelling.value, run.id])
    await attempt(
      () => stopProcess(run.id),
      message => `Couldn’t cancel ${run.actionName}: ${message}`,
    )
  }

  return {
    runs,
    states,
    sessionNews,
    reportOf,
    hasNews: (run: ActionRun) => hasNews(run, news.value),
    currentPrRuns,
    folderRunList,
    folderRunTree,
    busyCount,
    selectedRunId,
    openedFor,
    panelAvailable,
    panelVisible,
    openPanel,
    closePanel,
    togglePanel,
    unread,
    starting,
    cancelling,
    focusRequest,
    launch,
    showGoing,
    cancel,
    dismiss,
    clearFinished,
    markRead,
    markUnread,
  }
}
