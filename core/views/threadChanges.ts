// Loads what each push did under a thread, comparing every head against the base the PR had at the time.
import { changesUnderThread, pushSteps, type PushStep, type StepVerdict } from '../domain/changeUnderThread'
import { prPushes, type PrPush } from '../domain/prPushes'
import type { SinceHead } from '../domain/startingPoint'
import { buildThreadTimeline } from '../domain/threadTimeline'
import type { BaseChange, PullSnapshot, ThreadRecord } from '../domain/types'
import { HostError, type CompareResult } from '../sync/interfaces'

export type CompareFn = (base: string, head: string) => Promise<CompareResult>

/** The commit a branch name stood for at a time, when it can't be compared by name. */
export type HeadOf = (ref: string, at: string) => string | null

/** Pushes this close together belong to one stack push, such as one `gt submit` (spec §1, "From a push"). */
const STACK_PUSH_GAP_MS = 2 * 60_000

/**
 * What a head is compared against, and the parent heads of the time it holds if it was pushed onto the parent:
 * `ref` itself, or the parent's last known head by the cut-off when the parent only moved forward from there.
 * None for the base branch's tip or a branch name, which may have moved past the head, as when GitHub shows the PR.
 */
export interface Base {
  ref: string
  parentHeads: string[]
}

/**
 * What to compare a head against: the base when it was pushed, or seen when its push isn't known,
 * or a later commit or branch that still contains it, since a three-dot compare finds where the head forked from it.
 */
export function baseAt(s: PullSnapshot, side: SinceHead, headOf: HeadOf = () => null): Base {
  const pushes = prPushes(s).filter(push => !Number.isNaN(Date.parse(push.at)))
  const at = baseTime(pushes, side)
  const until = restackedUntil(pushes, at)
  const changes = s.baseChanges ?? []
  const later = changes.filter(change => !cameBefore(change, at, until))
  const left = later.find(change => change.kind === 'retarget')
  const earlier = changes.filter(change => cameBefore(change, at, until))
  const lastForcePushed = lastForcePushedTo(earlier)
  const onParentHead = (ref: string): Base => {
    if (ref === s.pr.baseOid) return { ref, parentHeads: [] }
    return { ref, parentHeads: lastForcePushed && lastForcePushed !== ref ? [ref, lastForcePushed] : [ref] }
  }

  // GitHub leaves some of a parent's force pushes off its child's timeline, so the parent PR's own pushes come first.
  // A base never force pushed under the PR, such as main, is no parent's branch, even when a release PR is from it.
  const parentBranch = left ? left.from : forcePushedUnder(changes) ? s.pr.baseRef : null
  const pushedOnto = parentBranch ? headOf(parentBranch, until) : null
  if (pushedOnto) return onParentHead(pushedOnto)

  const rewritten = nextRewritten(later)
  if (!left) return rewritten ? onParentHead(rewritten) : { ref: s.pr.baseOid, parentHeads: [] }

  // A branch the PR left is usually deleted, so it's compared by the commit the PR's timeline says it was force pushed to.
  const recorded = lastForcePushed ?? rewritten
  return recorded ? onParentHead(recorded) : { ref: left.from, parentHeads: [] }
}

/** Whether the PR's current base was force pushed since the PR moved onto it, as a parent PR's branch is when restacked. */
function forcePushedUnder(changes: BaseChange[]): boolean {
  const movedOnto = changes.findLastIndex(change => change.kind === 'retarget')
  return changes.slice(movedOnto + 1).some(change => change.kind === 'force_push')
}

/** Until the base is next rewritten or left it only grows, so its tip just before then holds its state at `at`. */
function nextRewritten(later: BaseChange[]): string | null {
  for (const change of later) {
    if (change.kind === 'retarget') return null
    if (change.before !== null) return change.before
  }

  return null
}

/** What the branch the PR was on was last force pushed to, of the `earlier` changes. */
function lastForcePushedTo(earlier: BaseChange[]): string | null {
  let head: string | null = null

  for (const change of earlier) {
    // A force push before the PR moved onto the branch was to another one.
    head = change.kind === 'retarget' ? null : change.after
  }

  return head
}

/**
 * A head's base is the parent it was pushed onto, so it's read at the push that made it the head.
 * A review or look on it later doesn't move it, even after the parent alone was pushed again.
 */
function baseTime(pushes: PrPush[], side: SinceHead): string {
  const made = pushes.findLast(push => push.after === side.head)
  if (made) return made.at

  // A head known only as the one a push replaced was on its parent until just before then,
  // not on the parent that push's stack push restacked.
  const replaced = pushes.find(push => push.before === side.head)
  if (!replaced) return side.at

  const justBefore = Date.parse(replaced.at) - 1
  return Date.parse(side.at) < justBefore ? side.at : new Date(justBefore).toISOString()
}

/**
 * Until when the parent's pushes count as before `at`. Graphite pushes a PR a few seconds before
 * its parent's force push reaches the PR's timeline, yet the PR was made on that parent, so a parent
 * push within one stack push after the PR's latest own push by `at` came with it, unless the PR
 * was pushed again first.
 */
function restackedUntil(pushes: PrPush[], at: string): string {
  // A time that doesn't parse is after no push, so it stays `at`.
  const index = pushes.findLastIndex(push => Date.parse(push.at) <= Date.parse(at))
  const ownPush = pushes[index]
  if (!ownPush) return at

  const next = pushes[index + 1]
  const stackPushEnd = Date.parse(ownPush.at) + STACK_PUSH_GAP_MS
  const until = Math.min(stackPushEnd, next ? Date.parse(next.at) : Infinity)
  return new Date(Math.max(Date.parse(at), until)).toISOString()
}

/** A retarget counts from its own time, a base force push up to `until`. */
function cameBefore(change: BaseChange, at: string, until: string): boolean {
  const limit = change.kind === 'force_push' ? until : at
  return Date.parse(change.at) <= Date.parse(limit)
}

/**
 * The head at `at` of the newest PR from `ref` in the repo, such as a parent or a merged parent whose branch is gone.
 * A closed one's last head when its pushes aren't known, and null for an open one whose pushes don't reach past `at`.
 */
export function branchHead(snapshots: Iterable<PullSnapshot>, repo: string, ref: string, at: string): string | null {
  let newest: PullSnapshot | null = null

  for (const s of snapshots) {
    // A fork's branch of the same name isn't one the PR could have been based on.
    if (s.pr.repo !== repo || s.pr.headRef !== ref || s.pr.isCrossRepository) continue
    if (!newest || s.pr.createdAt > newest.pr.createdAt) newest = s
  }
  if (!newest) return null

  // A commit known only by its commit date may have been pushed after `at`, onto a head the child never had.
  const pushes = prPushes(newest).filter(push => !push.approx)

  // An open PR may have been pushed since it was saved, and only a push after `at` shows its pushes reach that far.
  if (newest.pr.status === 'open' && !pushes.some(push => Date.parse(push.at) > Date.parse(at))) return null

  // A parent restacked again before it merged no longer holds where its child forked from it.
  const pushedBy = pushes.filter(push => Date.parse(push.at) <= Date.parse(at))
  const lastPushed = pushedBy.at(-1)
  if (lastPushed) return lastPushed.after

  // After a force push GitHub lists only the current commits, so the first push known may come after `at`.
  return pushes[0]?.before ?? newest.pr.headOid
}

/** What a failed compare means, in a sentence. */
export function compareFailure(error: unknown): string {
  // GitHub drops a force-pushed-away commit after a while, and its 404 says only "Not Found".
  if (error instanceof HostError && error.kind === 'not_found') return 'This push’s earlier version is gone from GitHub'
  return error instanceof Error ? error.message : String(error)
}

/** Every push marker's verdict for a thread, keyed by the marker's key. Empty when the thread can't be followed. */
export async function loadThreadChanges(
  s: PullSnapshot,
  thread: ThreadRecord,
  compare: CompareFn,
  headOf?: HeadOf,
): Promise<Map<string, StepVerdict>> {
  const first = s.events.find(e => e.threadKey === thread.key && e.kind === 'comment')
  if (!thread.path || !thread.originalRange || !first?.commit) return new Map()

  const steps = pushSteps(buildThreadTimeline(s, thread), first.commit)
  if (!steps.length) return new Map()

  // Heads in order, each against its base at the time: the comment's commit, then each push's.
  const heads = [{ head: first.commit, at: first.at }, ...steps.map(step => ({ head: step.after, at: step.at }))]
  const settled = await Promise.allSettled(heads.map(side => compare(baseAt(s, side, headOf).ref, side.head)))

  const verdicts = new Map<string, StepVerdict>()
  const loaded: Array<{ step: PushStep; older: CompareResult; newer: CompareResult }> = []

  steps.forEach((step, i) => {
    const older = settled[i]!
    const newer = settled[i + 1]!

    if (older.status === 'rejected') verdicts.set(step.key, unavailable(older.reason))
    else if (newer.status === 'rejected') verdicts.set(step.key, unavailable(newer.reason))
    else loaded.push({ step, older: older.value, newer: newer.value })
  })

  // The lines carry across a failed step from the last one that loaded, which only approximates where they are.
  const loadedVerdicts = changesUnderThread(thread.path, thread.originalRange, loaded)
  return new Map([...verdicts, ...loadedVerdicts])
}

function unavailable(error: unknown): StepVerdict {
  return { kind: 'unavailable', reason: compareFailure(error) }
}
