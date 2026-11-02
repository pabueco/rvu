import type { ConvEvent, PullSnapshot, PushActivity } from '../domain/types'

/**
 * Exact times only matter if a thread could be compared against them, and only
 * for plain pushes, because force-pushes already carry a time. If the newest
 * commit came in through a force-push, nothing is missing.
 */
export function wantsPushActivity(s: PullSnapshot): boolean {
  const hasDiscussion = s.threads.some(t => t.kind === 'code')
  if (!hasDiscussion) return false
  const forced = s.events.filter(e => e.kind === 'force_push')
  return !forced.some(e => e.commit === s.pr.headOid)
}

/**
 * Plain pushes reach us as commits with only a commit date, which is when the
 * commit was made rather than pushed. Each commit takes the time of the first
 * push at or after it in history. Commits with no known push keep their commit
 * date, marked as approximate.
 */
export function buildPushEvents(s: PullSnapshot, activity: PushActivity[]): ConvEvent[] {
  const others = s.events.filter(e => e.kind !== 'push')
  const commits = s.events.filter(e => e.kind === 'push')
  if (!commits.length) return s.events

  const pushAfter = new Map(activity.filter(a => !a.forced).map(a => [a.after, a]))
  const timed: ConvEvent[] = []
  // Timeline commits arrive oldest first, so walk from the newest back.
  let current: PushActivity | undefined
  for (const commit of [...commits].reverse()) {
    current = (commit.commit && pushAfter.get(commit.commit)) || current
    timed.push(current
      ? { ...commit, at: current.at, atApprox: false, actor: current.actor ? { login: current.actor, kind: 'user' } : commit.actor }
      : { ...commit, atApprox: true })
  }
  return [...others, ...timed.reverse()]
}

/** The time of the most recent push, used to tell whether a thread moved on since. */
export function latestPushAt(events: ConvEvent[]): string | null {
  let latest: string | null = null
  for (const e of events) {
    if ((e.kind === 'push' || e.kind === 'force_push') && (latest === null || e.at > latest)) latest = e.at
  }
  return latest
}
