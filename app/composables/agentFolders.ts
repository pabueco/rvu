import type { CodeVersion } from '@core/agents/references'
import type { PullRequest } from '@core/domain/types'
import { agentSnapshot, agentWorktreePrepare, agentWorktreeRemove, agentWorktreesList } from '~/platform/agents'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { historyOf } from './workspace/history'
import { runningProcesses } from './workspace/runProcess'

// Where an agent reads a PR: in a folder of the viewer's as it is, or in rvu's copy of the PR, its own worktree.

export interface AgentFolder {
  folder: string
  code: CodeVersion
  /** It's rvu's copy of the PR. Otherwise the viewer's own folder, where it may only read and run tests. */
  inCopy: boolean
  /** The PR's description as rvu has it, for the prompt. */
  description: string | null
}

const { checkouts } = usePreferences()

/** The last one to take its turn with each PR's copy. */
const turns = new Map<string, Promise<unknown>>()

/** One at a time with a PR's copy, in the order they came, whether or not the earlier ones worked. */
function inTurn<T>(prKey: string, use: () => Promise<T>): Promise<T> {
  const turn = (turns.get(prKey) ?? Promise.resolve()).catch(() => {}).then(use)
  turns.set(prKey, turn)
  return turn
}

/** Whether something works in rvu's copy of the PR, so it has to stay as it is. */
const isCopyInUse = (prKey: string): boolean =>
  runningProcesses().some(process => process.prKey === prKey && useWorktrees().isOwnCopy(process.folder))

export const needsCheckout = (repo: string) => `Needs a local checkout of ${repo}`

/**
 * Has `start` start a run in the folder, or without one in rvu's copy of the PR, which stays as it is until `start` is
 * done. The run's process is known by then, and keeps it there. Throws when the folder can't be read, with a message
 * for the viewer.
 */
export async function inAgentFolder<T>(
  pr: PullRequest,
  folder: string | null,
  start: (at: AgentFolder) => Promise<T>,
): Promise<T> {
  const description = descriptionOf(pr.key)
  if (folder === null || useWorktrees().isOwnCopy(folder)) {
    return inTurn(pr.key, async () => start({ ...(await prepareCopy(pr)), inCopy: true, description }))
  }

  return start({ folder, code: await codeIn(pr, folder), inCopy: false, description })
}

function descriptionOf(prKey: string): string | null {
  const events = useWorkspace().snapshots.value.get(prKey)?.events
  return events?.find(event => event.kind === 'description')?.body ?? null
}

/** rvu's copy of the PR, moved to the PR's head unless something works there. */
async function prepareCopy(pr: PullRequest): Promise<Pick<AgentFolder, 'folder' | 'code'>> {
  const checkout = checkouts.value[pr.repo]
  if (!checkout) throw new Error(needsCheckout(pr.repo))

  await ensureCommits(pr, [pr.headOid, pr.baseOid])
  const moveToHead = !isCopyInUse(pr.key)
  const { path, head } = await agentWorktreePrepare(checkout, pr.repo, pr.number, pr.headOid, moveToHead)

  return { folder: path, code: { base: await mergeBaseOf(pr, head), head, snapshot: false } }
}

/** The PR's code in a folder as it is, uncommitted changes too, left untouched. It may be ahead of what's pushed. */
export async function codeIn(pr: PullRequest, folder: string): Promise<CodeVersion> {
  await ensureCommits(pr, [pr.baseOid])
  const head = await agentSnapshot(folder)

  return { base: await mergeBaseOf(pr, head), head, snapshot: !(await isPushed(pr, head)) }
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

/** Removes rvu's copies of PRs that closed or are gone, unless something still works there. */
export function cleanUpCopies() {
  removeFinishedCopies().catch((e: unknown) => console.error('Couldn’t remove an agent worktree', e))
}

async function removeFinishedCopies() {
  const { snapshots } = useWorkspace()
  for (const { repo, number } of await agentWorktreesList()) {
    const prKey = `${repo}#${number}`
    const checkout = checkouts.value[repo]
    if (!checkout || snapshots.value.get(prKey)?.pr.status === 'open') continue

    await inTurn(prKey, async () => {
      if (!isCopyInUse(prKey)) await agentWorktreeRemove(checkout, repo, number)
    })
  }
}

/** The PRs that aren't open, as one value that changes only when the set does. */
const closedPrs = computed(() =>
  [...useWorkspace().snapshots.value.values()]
    .filter(snapshot => snapshot.pr.status !== 'open')
    .map(snapshot => snapshot.pr.key)
    .sort()
    .join(' '),
)

/** From now on, whenever a PR closes. Started once the running processes are known, as their copies have to stay. */
export function watchClosedPrs() {
  watch(closedPrs, cleanUpCopies, { immediate: true })
}
