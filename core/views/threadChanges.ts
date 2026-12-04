// Loads what each push did under a thread, comparing every head against the base the PR had at the time.
import { changesUnderThread, pushSteps, type StepVerdict } from '../domain/changeUnderThread'
import { buildThreadTimeline } from '../domain/threadTimeline'
import type { PullSnapshot, ThreadRecord } from '../domain/types'
import type { CompareResult } from '../sync/interfaces'

export type CompareFn = (base: string, head: string) => Promise<CompareResult>

/** What to compare a head against: the base branch, or the commit it stood at then. */
export function baseAt(s: PullSnapshot, at: string): string {
  const changes = s.baseChanges ?? []

  const retarget = changes.find(c => c.kind === 'retarget' && c.at > at)
  const ref = retarget?.kind === 'retarget' ? retarget.from : s.pr.baseRef
  // A branch the PR has left has no recorded commits, and a three-dot compare finds its fork point.
  if (ref !== s.pr.baseRef) return ref

  const forcePushes = changes.flatMap(c => (c.kind === 'force_push' ? [c] : []))
  const before = forcePushes.filter(c => c.at <= at && c.after !== null)
  const after = forcePushes.filter(c => c.at > at && c.before !== null)

  return before.at(-1)?.after ?? after[0]?.before ?? s.pr.baseOid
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
  const loaded: Array<{ step: (typeof steps)[number]; older: CompareResult; newer: CompareResult }> = []

  steps.forEach((step, i) => {
    const older = settled[i]!
    const newer = settled[i + 1]!

    if (older.status === 'fulfilled' && newer.status === 'fulfilled') {
      loaded.push({ step, older: older.value, newer: newer.value })
      return
    }

    const failure = older.status === 'rejected' ? older : newer
    if (failure.status !== 'rejected') return

    verdicts.set(step.key, { kind: 'unavailable', reason: failureMessage(failure) })
  })

  // The lines carry across a failed step from the last one that loaded, which only approximates where they are.
  const loadedVerdicts = changesUnderThread(thread.path, thread.originalRange, loaded)
  return new Map([...verdicts, ...loadedVerdicts])
}

function failureMessage(failure: PromiseRejectedResult): string {
  const reason: unknown = failure.reason
  return reason instanceof Error ? reason.message : String(reason)
}
