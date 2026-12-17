import { BACKGROUND_ENV } from '@core/actions/env'
import { isRunning } from '@core/actions/run'
import { changedLines, numberedDiff, type ChangedLines } from '@core/agents/diff'
import type { McpTool } from '@core/agents/mcp'
import type { CodeVersion, Version } from '@core/agents/references'
import type { RegionInput, RegionSource } from '@core/agents/regions'
import type { FileChange } from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import {
  agentRunCancel,
  agentRunOutput,
  agentRunsPrune,
  agentSnapshot,
  agentWorktreePrepare,
  agentWorktreeRemove,
  agentWorktreesList,
  onAgentRunEnded,
} from '~/platform/agents'
import type { RunEnded } from '~/platform/runs'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { historyOf } from './workspace/history'
import { OUTSIDE_RUN, processEnded, startProcess, type CallAnswers } from './workspace/runProcess'
import { services, whenReady } from './workspace/services'

/** Where a run works, at which head, and the diff from the merge base. */
export interface RunSetup {
  runId: string
  pr: PullRequest
  /** Where the agent runs: rvu's worktree of the PR, or the viewer's own folder that has their PR checked out. */
  worktree: string
  /** In the viewer's own folder, at a snapshot: the agent may only read and run tests there. */
  own: boolean
  base: string
  head: string
  files: FileChange[]
  changed: ChangedLines
  /** The PR's description as rvu has it, for the prompt. */
  description: string | null
}

/** Before it's known which run works there. */
export type FolderSetup = Omit<RunSetup, 'runId'>

export interface AgentLaunch {
  command: string
  sessionId: string
  /** Built once the run folder exists, as it names it. */
  prompt: (runDir: string) => string
  /** Added to `diff.txt` in the run folder. */
  files: Record<string, string>
  /** Variables of its own, over what every run gets. */
  env: Record<string, string>
  tools: McpTool[]
  /**
   * Just before the process starts, with nothing awaited between: false when the run is no longer
   * wanted (stopped or deleted while it was being prepared), and it doesn't start.
   */
  onStart: () => boolean
  answers: CallAnswers
  onEnd: (end: { exitCode: number | null; stopped: boolean }) => void
}

/** A run this page started that hasn't ended. */
interface LiveRun {
  prKey: string
  /** It reserved the PR's worktree, which is let go when it ends. */
  holdsWorktree: boolean
  onEnd: AgentLaunch['onEnd']
  /** Asked to stop, so its end isn't the agent's own doing. */
  stopping: boolean
}

const { checkouts } = usePreferences()

const live = new Map<string, LiveRun>()

/** Each PR's runs from the start of their prepare until they end or don't start, so its worktree stays still. */
const reservations = new Map<string, number>()

/** Each PR's last worktree call: runs get ready in the order they came, and no two git commands work in it at once. */
const worktreeCalls = new Map<string, Promise<unknown>>()

const runningOn = (prKey: string) => (reservations.get(prKey) ?? 0) > 0

/** True when no other run holds the PR. */
function reserve(prKey: string): boolean {
  const held = reservations.get(prKey) ?? 0
  reservations.set(prKey, held + 1)
  return held === 0
}

function release(prKey: string) {
  const left = (reservations.get(prKey) ?? 0) - 1
  if (left > 0) reservations.set(prKey, left)
  else reservations.delete(prKey)
}

/** Runs `call` once the PR's earlier worktree calls are done, whether or not they worked. */
function onWorktree<T>(prKey: string, call: () => Promise<T>): Promise<T> {
  const next = (worktreeCalls.get(prKey) ?? Promise.resolve()).catch(() => {}).then(call)
  worktreeCalls.set(prKey, next)
  return next
}

/**
 * Whether a prompt in the background or a continued session goes on in rvu's copy of the PR. From the store, where a
 * run is saved before it starts, so one that outlived a reload of the page counts too.
 */
async function hasSessionInCopy(prKey: string): Promise<boolean> {
  const { isOwnCopy } = useWorktrees()
  const actionRuns = await services().store.listRuns()
  return actionRuns.some(run => run.prKey === prKey && isRunning(run) && isOwnCopy(run.folder))
}

export const needsCheckout = (repo: string) => `Needs a local checkout of ${repo}`

type Build = (setup: RunSetup) => AgentLaunch | Promise<AgentLaunch>

/**
 * Prepares the PR's worktree, has `build` say what to run there, and starts it. Throws an Error whose
 * message is for the user, e.g. "Needs a local checkout of o/r".
 *
 * With a `folder`, where a session worked before, it runs there, or where it would without one if the folder can't
 * be read any more.
 */
async function startRun(pr: PullRequest, build: Build, folder: string | null = null): Promise<void> {
  const inCopy = useWorktrees().isOwnCopy(folder)
  const prepared = folder && !inCopy ? await viewersFolder(pr, folder) : null
  if (prepared) {
    // Nothing of rvu's worktree is used, so it isn't held.
    await launchIn(await setupIn(pr, prepared), build, false)
    return
  }

  // Decided now, not once its worktree call's turn comes: later asks may have reserved by then.
  // A run that's going works where the worktree is, so only a run that finds none moves it to the PR's head.
  const moveToHead = reserve(pr.key)
  let started = false
  try {
    started = await launchIn(await prepareRun(pr, moveToHead, inCopy), build, true)
  } finally {
    if (!started) release(pr.key)
  }
}

async function launchIn(folderSetup: FolderSetup, build: Build, holdsWorktree: boolean): Promise<boolean> {
  const setup = { ...folderSetup, runId: crypto.randomUUID() }
  return launchRun(setup, await build(setup), holdsWorktree)
}

/** Prepares the folder agents read the PR in, and holds it there until `use` is done. For a run that's stored by then. */
async function withSetup<T>(pr: PullRequest, use: (setup: FolderSetup) => Promise<T>): Promise<T> {
  const moveToHead = reserve(pr.key)
  try {
    return await use(await prepareRun(pr, moveToHead))
  } finally {
    release(pr.key)
  }
}

async function prepareRun(pr: PullRequest, moveToHead: boolean, inCopy = false): Promise<FolderSetup> {
  const checkout = checkouts.value[pr.repo]
  if (!checkout) throw new Error(needsCheckout(pr.repo))

  return setupIn(pr, await onWorktree(pr.key, () => prepareFolder(pr, checkout, moveToHead, inCopy)))
}

async function setupIn(pr: PullRequest, { folder, own, code }: PreparedFolder): Promise<FolderSetup> {
  const { base, head } = code
  const files = await historyOf(pr.repo).diff(base, head)

  return {
    pr,
    worktree: folder,
    own,
    base,
    head,
    files,
    changed: changedLines(files),
    description: descriptionOf(pr.key),
  }
}

function descriptionOf(prKey: string): string | null {
  const events = useWorkspace().snapshots.value.get(prKey)?.events
  return events?.find(event => event.kind === 'description')?.body ?? null
}

/** The folder the viewer has their own PR checked out in. Someone else's PR runs in rvu's worktree wherever it's checked out. */
async function ownFolderOf(pr: PullRequest): Promise<string | null> {
  if (useWorkspace().roleOf.value(pr.key) !== 'mine') return null
  return useWorktrees().checkedOutIn(pr)
}

async function ensureCommits(pr: PullRequest, commits: string[]) {
  const unserved = await historyOf(pr.repo).ensure(commits)
  if (unserved.size > 0) throw new Error('Couldn’t fetch the PR’s commits: GitHub doesn’t serve them.')
}

const mergeBaseOf = (pr: PullRequest, head: string) => historyOf(pr.repo).mergeBase(pr.baseOid, head)

/** The PR's code in a folder as it is, uncommitted changes too, left untouched. It may be ahead of what's pushed. */
async function codeIn(pr: PullRequest, folder: string): Promise<CodeVersion> {
  await ensureCommits(pr, [pr.baseOid])
  const head = await agentSnapshot(folder)

  return { base: await mergeBaseOf(pr, head), head, snapshot: true }
}

interface PreparedFolder {
  folder: string
  own: boolean
  code: CodeVersion
}

/** A folder of the viewer's, at a snapshot. Null when there's none to take, as when it's gone. */
async function viewersFolder(pr: PullRequest, folder: string): Promise<PreparedFolder | null> {
  const code = await codeIn(pr, folder).catch(() => null)
  return code && { folder, own: true, code }
}

/**
 * The viewer's own folder unless it's to be rvu's copy, or else rvu's worktree of the PR, at its head unless another run
 * or a session holds it. All of it in the run's turn: a later run that's ready sooner would overtake it, and have the
 * worktree moved under it.
 */
async function prepareFolder(
  pr: PullRequest,
  checkout: string,
  moveToHead: boolean,
  inCopy: boolean,
): Promise<PreparedFolder> {
  const ownFolder = inCopy ? null : await ownFolderOf(pr)
  if (ownFolder) return { folder: ownFolder, own: true, code: await codeIn(pr, ownFolder) }

  await ensureCommits(pr, [pr.headOid, pr.baseOid])
  const moves = moveToHead && !(await hasSessionInCopy(pr.key))
  const { path, head } = await agentWorktreePrepare(checkout, pr.repo, pr.number, pr.headOid, moves)

  return { folder: path, own: false, code: { base: await mergeBaseOf(pr, head), head, snapshot: false } }
}

/** True once the process started; false when the run was no longer wanted. */
async function launchRun(setup: RunSetup, launch: AgentLaunch, holdsWorktree: boolean): Promise<boolean> {
  const { runId, pr } = setup

  function onStart(): boolean {
    if (!launch.onStart()) return false

    // Before it starts, so a quick end can't come too early.
    live.set(runId, { prKey: pr.key, holdsWorktree, onEnd: launch.onEnd, stopping: false })
    return true
  }

  try {
    return await startProcess({
      runId,
      // The worktree's head, which is the PR's only when no other run held it, or the snapshot.
      pr: { ...pr, headOid: setup.head },
      command: launch.command,
      folder: setup.worktree,
      sessionId: launch.sessionId,
      tools: launch.tools,
      answers: launch.answers,
      files: { 'diff.txt': numberedDiff(setup.files), ...launch.files },
      env: { ...BACKGROUND_ENV, ...launch.env },
      input: { kind: 'stdin', text: launch.prompt, inPanel: false },
      onStart,
    })
  } catch (e) {
    live.delete(runId)
    throw e
  }
}

async function stopRun(runId: string): Promise<void> {
  const run = live.get(runId)
  if (run) run.stopping = true
  await agentRunCancel(runId)
}

async function fileAt(
  setup: Pick<RunSetup, 'pr' | 'base' | 'head'>,
  path: string,
  at: Version,
): Promise<string | null> {
  return historyOf(setup.pr.repo).fileText(at === 'base' ? setup.base : setup.head, path)
}

/** Each file the regions name, read once at the run's base or head. */
async function readRegions(
  setup: RunSetup,
  regions: readonly RegionInput[],
): Promise<(path: string, at: Version) => RegionSource> {
  const keyOf = (path: string, at: Version) => `${at}:${path}`
  const wanted = new Map(regions.map(({ path, at }) => [keyOf(path, at), { path, at }]))
  const read = [...wanted].map(async ([key, { path, at }]) => [key, await fileAt(setup, path, at)] as const)
  const texts = new Map(await Promise.all(read))

  return (path, at) => ({
    text: texts.get(keyOf(path, at)) ?? null,
    commit: at === 'base' ? setup.base : setup.head,
    changed: setup.changed[at].get(path) ?? new Set(),
  })
}

async function onEnded({ runId, exitCode }: RunEnded) {
  const run = live.get(runId)
  if (!run) return

  live.delete(runId)
  if (run.holdsWorktree) release(run.prKey)
  await processEnded(runId)
  run.onEnd({ exitCode, stopped: run.stopping })
  cleanUpWorktrees()
}

/** rvu's worktrees of PRs that closed or are gone, unless a run or a session is still going there. */
async function removeFinishedWorktrees() {
  const { snapshots } = useWorkspace()
  for (const { repo, number } of await agentWorktreesList()) {
    const prKey = `${repo}#${number}`
    const checkout = checkouts.value[repo]
    if (!checkout || snapshots.value.get(prKey)?.pr.status === 'open') continue

    // Checked once it's this call's turn: a run may have begun preparing meanwhile.
    await onWorktree(prKey, async () => {
      if (runningOn(prKey) || (await hasSessionInCopy(prKey))) return
      await agentWorktreeRemove(checkout, repo, number)
    })
  }
}

function cleanUpWorktrees() {
  removeFinishedWorktrees().catch((e: unknown) => console.error('Couldn’t remove an agent worktree', e))
}

/** The PRs that aren't open, as one value that changes only when the set does. */
const closedPrs = computed(() =>
  [...useWorkspace().snapshots.value.values()]
    .filter(snapshot => snapshot.pr.status !== 'open')
    .map(snapshot => snapshot.pr.key)
    .sort()
    .join(' '),
)

/** Keeps the run folders of every stored question, review and action run, and the one for outside. Deletes the rest. */
async function pruneRuns() {
  const { store } = services()
  const [conversations, reviews, actionRuns] = await Promise.all([
    store.listConversations(),
    store.listReviews(),
    store.listRuns(),
  ])
  const turns = conversations.flatMap(conversation => conversation.turns)
  const turnRuns = turns.flatMap(turn => (turn.runId ? [turn.runId] : []))

  await agentRunsPrune([
    ...turnRuns,
    ...reviews.map(review => review.runId),
    ...actionRuns.map(run => run.id),
    OUTSIDE_RUN,
  ])
}

async function listen() {
  await onAgentRunEnded(ended => void onEnded(ended))
  cleanUpWorktrees()
  watch(closedPrs, cleanUpWorktrees)

  await pruneRuns()
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  // Started first, so it knows rvu's own worktrees by the time `listen` looks for sessions in them.
  useWorktrees()
  whenReady(listen)
}

/** How an agent's run happens: the worktree, what its run folder says and its end. */
export function useAgentRuns() {
  init()
  return {
    startRun,
    withSetup,
    stopRun,
    codeIn,
    runOutput: agentRunOutput,
    fileAt,
    readRegions,
  }
}
