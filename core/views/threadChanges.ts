// Loads what each push did under a thread, comparing every head against the base the PR had at the time.
import { changesUnderThread, pushSteps, type PushStep, type StepVerdict } from '../domain/changeUnderThread'
import { buildThreadTimeline } from '../domain/threadTimeline'
import type { PullSnapshot, ThreadRecord } from '../domain/types'
import { HostError, type CompareResult } from '../sync/interfaces'

export type CompareFn = (base: string, head: string) => Promise<CompareResult>

/**
 * What to compare a head against: the base at that time, or a later commit or branch that
 * still contains it, since a three-dot compare finds where the head forked from it.
 */
export function baseAt(s: PullSnapshot, at: string): string {
  const later = (s.baseChanges ?? []).filter(c => c.at > at)

  // Until the base is next rewritten or left it only grows, so its tip just before then holds its state at `at`.
  for (const change of later) {
    if (change.kind === 'retarget') return change.from
    if (change.before !== null) return change.before
  }

  return s.pr.baseOid
}

/** Every push marker's verdict for a thread, keyed by the marker's key. Empty when the thread can't be followed. */
export async function loadThreadChanges(
  s: PullSnapshot,
  thread: ThreadRecord,
  compare: CompareFn,
): Promise<Map<string, StepVerdict>> {
  const first = s.events.find(e => e.threadKey === thread.key && e.kind === 'comment')
  if (!thread.path || !thread.originalRange || !first?.commit) return new Map()

  const steps = pushSteps(buildThreadTimeline(s, thread), first.commit)
  if (!steps.length) return new Map()

  // Heads in order, each against its base at the time: the comment's commit, then each push's.
  const heads = [
    { head: first.commit, at: first.at },
    ...steps.map(step => ({ head: step.after, at: step.at })),
  ]
  const settled = await Promise.allSettled(heads.map(({ head, at }) => compare(baseAt(s, at), head)))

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
  // GitHub drops a force-pushed-away commit after a while, and its 404 says only "Not Found".
  if (error instanceof HostError && error.kind === 'not_found') {
    return { kind: 'unavailable', reason: 'This push’s earlier version is gone from GitHub' }
  }
  return { kind: 'unavailable', reason: error instanceof Error ? error.message : String(error) }
}
