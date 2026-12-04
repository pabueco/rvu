// Loads what each push did under a thread, comparing every head against the base the PR had at the time.
import { changesUnderThread, pushSteps, type PushStep, type StepVerdict } from '../domain/changeUnderThread'
import { prPushes } from '../domain/prPushes'
import { buildThreadTimeline } from '../domain/threadTimeline'
import type { PullSnapshot, ThreadRecord } from '../domain/types'
import { HostError, type CompareResult } from '../sync/interfaces'

export type CompareFn = (base: string, head: string) => Promise<CompareResult>

/** The commit a branch name stood for at a time, when it can't be compared by name. */
export type HeadOf = (ref: string, at: string) => string | null

/** Pushes this close together belong to one stack push, such as one `gt submit` (spec §1, "From a push"). */
const STACK_PUSH_GAP_MS = 2 * 60_000

/**
 * Whether `then` comes before `at` or in the same stack push after it. Graphite pushes a PR a few
 * seconds before its parent's force push reaches the PR's timeline, yet the PR was made on that parent.
 */
const byStackPush = (at: string, then: string) => Date.parse(then) - Date.parse(at) <= STACK_PUSH_GAP_MS

/**
 * What to compare a head against: the base at that time, or a later commit or branch that
 * still contains it, since a three-dot compare finds where the head forked from it.
 */
export function baseAt(s: PullSnapshot, at: string, headOf: HeadOf = () => null): string {
  const later = (s.baseChanges ?? []).filter(c => c.at > at && !(c.kind === 'force_push' && byStackPush(at, c.at)))

  // Until the base is next rewritten or left it only grows, so its tip just before then holds its state at `at`.
  for (const change of later) {
    // A merged parent's branch is usually deleted, but its PR's head of the time is still there to compare against.
    if (change.kind === 'retarget') return headOf(change.from, at) ?? change.from
    if (change.before !== null) return change.before
  }

  return s.pr.baseOid
}

/**
 * The head at `at` of the newest PR from `ref` in the repo, such as a merged parent whose branch is gone.
 * Its last head when its pushes aren't known.
 */
export function branchHead(snapshots: Iterable<PullSnapshot>, repo: string, ref: string, at: string): string | null {
  let newest: PullSnapshot | null = null

  for (const s of snapshots) {
    // A fork's branch of the same name isn't one the PR could have been based on.
    if (s.pr.repo !== repo || s.pr.headRef !== ref || s.pr.isCrossRepository) continue
    if (!newest || s.pr.createdAt > newest.pr.createdAt) newest = s
  }
  if (!newest) return null

  // A parent restacked again before it merged no longer holds where its child forked from it.
  const pushedBy = prPushes(newest).filter(push => byStackPush(at, push.at))
  return pushedBy.at(-1)?.after ?? newest.pr.headOid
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
  const settled = await Promise.allSettled(heads.map(({ head, at }) => compare(baseAt(s, at, headOf), head)))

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
