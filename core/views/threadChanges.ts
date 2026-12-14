// Loads what each push did under a thread, counting every head's own changes from the commit it sits on.
import {
  changesUnderThread,
  pushSteps,
  type Compared,
  type LineRegion,
  type PushStep,
  type StepVerdict,
} from '../domain/changeUnderThread'
import type { FileChange } from '../domain/prFiles'
import { prPushes } from '../domain/prPushes'
import type { SinceHead } from '../domain/startingPoint'
import { buildThreadTimeline } from '../domain/threadTimeline'
import type { PullSnapshot, ThreadRecord } from '../domain/types'

/** A repo's commit history, injected so core stays pure. */
export interface History {
  /** Makes these commits readable, fetching the missing ones in one go. Resolves to those that can't be had. */
  ensure(commits: string[]): Promise<ReadonlySet<string>>
  mergeBase(a: string, b: string): Promise<string>
  /** The commits `head` has that `base` doesn't, descendants first. */
  commitsSince(base: string, head: string): Promise<string[]>
  /** The changes from `base` to `head`, with renames. */
  diff(base: string, head: string): Promise<FileChange[]>
}

/** Every head the newest saved PR from `ref` in the repo had: its pushes' `before`s and `after`s. Empty when none is saved. */
export type ParentHeads = (ref: string) => string[]

/** Thrown for a head that must sit on a parent's head no record names, so its changes can't be told from the parent's. */
export class UnknownParentError extends Error {}

/** Thrown for a head that couldn't be fetched. */
export class MissingCommitError extends Error {}

export const UNKNOWN_PARENT = 'Can’t tell what changed: GitHub is missing the parent’s push from then'

export function savedParentHeads(snapshots: Iterable<PullSnapshot>, repo: string, ref: string): string[] {
  let newest: PullSnapshot | null = null

  for (const s of snapshots) {
    // A fork's branch of the same name isn't one the PR could have been based on.
    if (s.pr.repo !== repo || s.pr.headRef !== ref || s.pr.isCrossRepository) continue
    if (!newest || s.pr.createdAt > newest.pr.createdAt) newest = s
  }
  if (!newest) return []

  const heads = prPushes(newest).flatMap(push => (push.before ? [push.before, push.after] : [push.after]))
  return [...new Set([...heads, newest.pr.headOid])]
}

/**
 * A side's own changes: from today's base when it sits on it, else from the closest parent head
 * a record names among its own commits, else from where it forked when the base only moved forward.
 */
export async function compareSide(
  s: PullSnapshot,
  side: SinceHead,
  history: History,
  parentHeads: ParentHeads,
): Promise<Compared> {
  const base = await baseOf(s, side, history, parentHeads)
  return { base, files: await history.diff(base, side.head) }
}

async function baseOf(s: PullSnapshot, side: SinceHead, history: History, parentHeads: ParentHeads): Promise<string> {
  const tip = await history.mergeBase(s.pr.baseOid, side.head)
  if (tip === s.pr.baseOid) return tip

  // A parent head is among the head's own commits, as the head was pushed onto it.
  const candidates = parentCandidates(s, parentHeads)
  const ownCommits = await history.commitsSince(tip, side.head)
  const parent = ownCommits.find(commit => candidates.has(commit))
  if (parent) return parent

  // A recorded parent head the base merged since is the tip itself, which isn't among the head's own commits.
  if (candidates.has(tip)) return tip

  // A base rewritten or left since the head was pushed holds none of the parent commits under it any more.
  if (baseMovedAfter(s, side)) throw new UnknownParentError(`No record names the parent head ${side.head} sits on`)
  return tip
}

/** Every parent head a record names: the base's force pushes, and the saved PRs of the base and of branches the PR left. */
function parentCandidates(s: PullSnapshot, parentHeads: ParentHeads): Set<string> {
  const candidates = new Set(parentHeads(s.pr.baseRef))

  for (const change of s.baseChanges ?? []) {
    if (change.kind === 'retarget') {
      for (const head of parentHeads(change.from)) candidates.add(head)
      continue
    }
    if (change.before) candidates.add(change.before)
    if (change.after) candidates.add(change.after)
  }

  return candidates
}

/** Whether the base was force pushed or left after the head was pushed: when its push made it the head, else `side.at`. */
function baseMovedAfter(s: PullSnapshot, side: SinceHead): boolean {
  const pushedAt = prPushes(s).findLast(push => push.after === side.head)?.at ?? side.at
  return (s.baseChanges ?? []).some(change => Date.parse(change.at) > Date.parse(pushedAt))
}

/** Each side's result, by side. */
export type SideResults = (side: SinceHead) => PromiseSettledResult<Compared>

/**
 * Compares every side once, fetching all their heads and the base tip in one go first. A side whose
 * head can't be had rejects with `MissingCommitError`. Throws what `ensure` throws.
 */
export async function compareSides(
  s: PullSnapshot,
  sides: SinceHead[],
  history: History,
  parentHeads: ParentHeads,
): Promise<SideResults> {
  const idOf = (side: SinceHead) => `${side.head}@${side.at}`
  const unique = new Map(sides.map(side => [idOf(side), side]))
  const heads = new Set([...unique.values()].map(side => side.head))
  const unavailable = await history.ensure([s.pr.baseOid, ...heads])

  const once = diffingOnce(history)
  const compared = [...unique.values()].map(side => {
    if (unavailable.has(side.head)) return Promise.reject(new MissingCommitError(`${side.head} can’t be fetched`))
    return compareSide(s, side, once, parentHeads)
  })

  const settled = await Promise.allSettled(compared)
  const byId = new Map([...unique.keys()].map((id, i) => [id, settled[i]!]))
  return side => byId.get(idOf(side))!
}

/** The history with each diff asked for once, as sides of one head usually share a base. */
function diffingOnce(history: History): History {
  const diffs = new Map<string, Promise<FileChange[]>>()

  return {
    ensure: commits => history.ensure(commits),
    mergeBase: (a, b) => history.mergeBase(a, b),
    commitsSince: (base, head) => history.commitsSince(base, head),
    diff(base, head) {
      const key = `${base}..${head}`
      const files = diffs.get(key) ?? history.diff(base, head)
      diffs.set(key, files)
      return files
    },
  }
}

/** What a failed compare means, in a sentence. `side` is which of the two compared heads failed. */
export function compareFailure(error: unknown, side: 'older' | 'newer'): string {
  if (error instanceof MissingCommitError && side === 'older') return 'This push’s earlier version is gone from GitHub'
  if (error instanceof MissingCommitError) return 'GitHub doesn’t serve this push’s commit'
  if (error instanceof UnknownParentError) return UNKNOWN_PARENT
  return error instanceof Error ? error.message : String(error)
}

/** Every push marker's verdict for a thread, keyed by the marker's key. Empty when the thread can't be followed. */
export async function loadThreadChanges(
  s: PullSnapshot,
  thread: ThreadRecord,
  history: History,
  parentHeads: ParentHeads,
): Promise<Map<string, StepVerdict>> {
  const first = s.events.find(e => e.threadKey === thread.key && e.kind === 'comment')
  if (!thread.path || !thread.originalRange || !first?.commit) return new Map()

  const steps = pushSteps(buildThreadTimeline(s, thread), first.commit)
  if (!steps.length) return new Map()

  // Heads in order: the comment's commit, then each push's.
  const heads = [{ head: first.commit, at: first.at }, ...steps.map(step => ({ head: step.after, at: step.at }))]
  let compared: SideResults
  try {
    compared = await compareSides(s, heads, history, parentHeads)
  } catch (error) {
    // `ensure` failing is about no head in particular.
    return new Map(steps.map(step => [step.key, unavailable(error, 'newer')]))
  }

  const verdicts = new Map<string, StepVerdict>()
  const loaded: Array<{ step: PushStep; older: Compared; newer: Compared }> = []

  steps.forEach((step, i) => {
    const older = compared(heads[i]!)
    const newer = compared(heads[i + 1]!)

    if (older.status === 'rejected') verdicts.set(step.key, unavailable(older.reason, 'older'))
    else if (newer.status === 'rejected') verdicts.set(step.key, unavailable(newer.reason, 'newer'))
    else loaded.push({ step, older: older.value, newer: newer.value })
  })

  // The lines carry across a failed step from the last one that loaded, which only approximates where they are.
  const loadedVerdicts = changesUnderThread(thread.path, thread.originalRange, loaded)
  return new Map([...verdicts, ...loadedVerdicts])
}

function unavailable(error: unknown, side: 'older' | 'newer'): StepVerdict {
  return { kind: 'unavailable', reason: compareFailure(error, side) }
}

/** What the pushes since `from` did to the lines. Null when the PR's head is still `from.head`. */
export async function loadRegionChange(
  s: PullSnapshot,
  path: string,
  lines: LineRegion,
  from: SinceHead,
  history: History,
  parentHeads: ParentHeads,
): Promise<StepVerdict | null> {
  if (s.pr.headOid === from.head) return null

  const now = { head: s.pr.headOid, at: prPushes(s).at(-1)?.at ?? from.at }
  let compared: SideResults
  try {
    compared = await compareSides(s, [from, now], history, parentHeads)
  } catch (error) {
    return unavailable(error, 'newer')
  }

  const older = compared(from)
  const newer = compared(now)
  if (older.status === 'rejected') return unavailable(older.reason, 'older')
  if (newer.status === 'rejected') return unavailable(newer.reason, 'newer')

  const step = { key: 'region', before: from.head, after: now.head, at: now.at }
  const verdicts = changesUnderThread(path, lines, [{ step, older: older.value, newer: newer.value }])
  return verdicts.get(step.key)!
}
