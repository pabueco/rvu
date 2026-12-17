import { isRunning } from '@core/actions/run'
import type { CodeVersion, Version } from '@core/agents/references'
import type { PullRequest } from '@core/domain/types'
import { agentSnapshot, agentWorktreePrepare, agentWorktreeRemove, agentWorktreesList } from '~/platform/agents'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { historyOf } from './workspace/history'
import { services, whenReady } from './workspace/services'

/** Where an agent runs, and the code it reads there. */
interface PreparedFolder {
  folder: string
  code: CodeVersion
  /** It's rvu's worktree of the PR. Otherwise the viewer's own folder, where it may only read and run tests. */
  inCopy: boolean
}

/** What a run there works with. */
export interface FolderSetup extends PreparedFolder {
  pr: PullRequest
  /** The PR's description as rvu has it, for the prompt. */
  description: string | null
}

/** Starts a run in the folder, and has `letGo` called once it ends. False when it didn't start one. */
type StartIn = (setup: FolderSetup, letGo: () => void) => Promise<boolean>

const { checkouts } = usePreferences()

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

/** Whether rvu's copy of the PR stays at the commit it has, as something works there. */
const isCopyInUse = async (prKey: string): Promise<boolean> => runningOn(prKey) || hasSessionInCopy(prKey)

/**
 * Has `start` start a run in the folder. Without a folder of the viewer's, or if it can't be read any more, it runs in
 * rvu's worktree of the PR. Throws an Error whose message is for the user, e.g. "Needs a local checkout of o/r".
 */
async function startRun(pr: PullRequest, folder: string | null, start: StartIn): Promise<void> {
  const isViewers = folder !== null && !useWorktrees().isOwnCopy(folder)
  const prepared = isViewers ? await viewersFolder(pr, folder).catch(() => null) : null
  if (prepared) {
    // Nothing of rvu's worktree is used, so it isn't held.
    await start(setupIn(pr, prepared), () => {})
    return
  }

  // Decided now, not once its worktree call's turn comes: later asks may have reserved by then.
  // A run that's going works where the worktree is, so only a run that finds none moves it to the PR's head.
  const moveToHead = reserve(pr.key)
  function letGo() {
    release(pr.key)
    cleanUpWorktrees()
  }

  let started = false
  try {
    started = await start(await prepareCopy(pr, moveToHead), letGo)
  } finally {
    if (!started) release(pr.key)
  }
}

/**
 * Reads the PR in the viewer's folder, or without one in rvu's worktree, which stays still until `use` is done. For a
 * run that's stored by then.
 */
async function withSetup<T>(
  pr: PullRequest,
  folder: string | null,
  use: (setup: FolderSetup) => Promise<T>,
): Promise<T> {
  if (folder) return use(setupIn(pr, await viewersFolder(pr, folder)))

  const moveToHead = reserve(pr.key)
  try {
    return await use(await prepareCopy(pr, moveToHead))
  } finally {
    release(pr.key)
  }
}

async function prepareCopy(pr: PullRequest, moveToHead: boolean): Promise<FolderSetup> {
  const checkout = checkouts.value[pr.repo]
  if (!checkout) throw new Error(needsCheckout(pr.repo))

  return setupIn(pr, await onWorktree(pr.key, () => ownCopy(pr, checkout, moveToHead)))
}

const setupIn = (pr: PullRequest, prepared: PreparedFolder): FolderSetup => ({
  ...prepared,
  pr,
  description: descriptionOf(pr.key),
})

function descriptionOf(prKey: string): string | null {
  const events = useWorkspace().snapshots.value.get(prKey)?.events
  return events?.find(event => event.kind === 'description')?.body ?? null
}

async function ensureCommits(pr: PullRequest, commits: string[]) {
  const unserved = await historyOf(pr.repo).ensure(commits)
  if (unserved.size > 0) throw new Error('Couldn’t fetch the PR’s commits: GitHub doesn’t serve them.')
}

const mergeBaseOf = (pr: PullRequest, head: string) => historyOf(pr.repo).mergeBase(pr.baseOid, head)

/** Whether the commit is in the PR on GitHub. False when git can't tell. */
async function isPushed({ repo, headOid }: PullRequest, commit: string): Promise<boolean> {
  if (commit === headOid) return true

  const shared = await historyOf(repo)
    .mergeBase(headOid, commit)
    .catch(() => null)
  return shared === commit
}

/** The PR's code in a folder as it is, uncommitted changes too, left untouched. It may be ahead of what's pushed. */
async function codeIn(pr: PullRequest, folder: string): Promise<CodeVersion> {
  await ensureCommits(pr, [pr.baseOid])
  const head = await agentSnapshot(folder)

  return { base: await mergeBaseOf(pr, head), head, snapshot: !(await isPushed(pr, head)) }
}

/** A folder of the viewer's as it is. Throws when it can't be read, as when it's gone. */
const viewersFolder = async (pr: PullRequest, folder: string): Promise<PreparedFolder> => ({
  folder,
  code: await codeIn(pr, folder),
  inCopy: false,
})

/**
 * rvu's worktree of the PR, at its head unless another run or a session holds it. All of it in the run's turn: a later
 * run that's ready sooner would overtake it, and have the worktree moved under it.
 */
async function ownCopy(pr: PullRequest, checkout: string, moveToHead: boolean): Promise<PreparedFolder> {
  await ensureCommits(pr, [pr.headOid, pr.baseOid])
  const moves = moveToHead && !(await hasSessionInCopy(pr.key))
  const { path, head } = await agentWorktreePrepare(checkout, pr.repo, pr.number, pr.headOid, moves)

  return { folder: path, code: { base: await mergeBaseOf(pr, head), head, snapshot: false }, inCopy: true }
}

async function fileAt({ pr, code }: FolderSetup, path: string, at: Version): Promise<string | null> {
  return historyOf(pr.repo).fileText(code[at], path)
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

/** Once a run or a session is done there. */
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

function watchWorktrees() {
  cleanUpWorktrees()
  watch(closedPrs, cleanUpWorktrees)
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  // Started first, so it knows rvu's own worktrees by the time `watchWorktrees` looks for sessions in them.
  useWorktrees()
  whenReady(watchWorktrees)
}

/** Where an agent's run happens, and the code it reads there. */
export function useAgentRuns() {
  init()
  return {
    startRun,
    withSetup,
    isCopyInUse,
    cleanUpWorktrees,
    codeIn,
    fileAt,
  }
}
