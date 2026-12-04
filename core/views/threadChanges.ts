// Loads what each push did under a thread, comparing every head against the base the PR had at the time.
import { changesUnderThread, pushSteps, type PushStep, type StepVerdict } from '../domain/changeUnderThread'
import { buildThreadTimeline } from '../domain/threadTimeline'
import type { BaseChange, PullRequest, PullSnapshot, ThreadRecord } from '../domain/types'
import { HostError, type CompareResult } from '../sync/interfaces'

export type CompareFn = (base: string, head: string) => Promise<CompareResult>

/** The commit a branch name stands for, when it can't be compared by name. */
export type HeadOf = (ref: string) => string | null

/** Pushes this close together belong to one stack push, such as one `gt submit` (spec §1, "From a push"). */
const STACK_PUSH_GAP_MS = 2 * 60_000

/**
 * What to compare a head against: the base at that time, or a later commit or branch that
 * still contains it, since a three-dot compare finds where the head forked from it.
 */
export function baseAt(s: PullSnapshot, at: string, headOf: HeadOf = () => null): string {
  const later = (s.baseChanges ?? []).filter(c => c.at > at && !sameStackPush(c, at))

  // Until the base is next rewritten or left it only grows, so its tip just before then holds its state at `at`.
  for (const change of later) {
    // A merged parent's branch is usually deleted, but its PR's last head is still there to compare against.
    if (change.kind === 'retarget') return headOf(change.from) ?? change.from
    if (change.before !== null) return change.before
  }

  return s.pr.baseOid
}

/**
 * Graphite pushes a PR a few seconds before its parent's force push reaches the PR's timeline,
 * so a base force push within one stack push after `at` is the restack the head at `at` was made on.
 */
function sameStackPush(change: BaseChange, at: string): boolean {
  return change.kind === 'force_push' && Date.parse(change.at) - Date.parse(at) <= STACK_PUSH_GAP_MS
}

/** The head of the newest PR from `ref` in the repo, such as a merged parent whose branch is gone. */
export function branchHead(snapshots: Iterable<PullSnapshot>, repo: string, ref: string): string | null {
  let newest: PullRequest | null = null

  for (const { pr } of snapshots) {
    // A fork's branch of the same name isn't one the PR could have been based on.
    if (pr.repo !== repo || pr.headRef !== ref || pr.isCrossRepository) continue
    if (!newest || pr.createdAt > newest.createdAt) newest = pr
  }

  return newest?.headOid ?? null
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
