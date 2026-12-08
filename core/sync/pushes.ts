import type { ConvEvent, PullSnapshot, PushActivity } from '../domain/types'

/**
 * Every push line needs its pusher and its push time, and only plain pushes
 * lack them, because force-pushes already carry both. If the newest commit
 * came in through a force-push, nothing is missing. A closed PR gets no more
 * pushes, and those it had were read while it was open, but for any since the
 * last sync when it closes during this one. A PR the viewer opened always
 * wants them, as its pushes are listed as starting points.
 */
export function wantsPushActivity(s: PullSnapshot, opened: boolean, closingNow = false): boolean {
  if (opened) return true
  if (s.pr.status !== 'open' && !closingNow) return false

  const forced = s.events.filter(e => e.kind === 'force_push')
  return !forced.some(e => e.commit === s.pr.headOid)
}

/**
 * Plain pushes reach us as commits with only a commit date, which is when the
 * commit was made rather than pushed. Each commit takes the time and pusher of
 * the first push at or after it in history. A commit a force-push brought in is
 * left out, as the force-push shows it. Commits with no known push keep their
 * commit date, marked as approximate.
 */
export function buildPushEvents(s: PullSnapshot, activity: PushActivity[]): ConvEvent[] {
  const others = s.events.filter(e => e.kind !== 'push')
  const commits = s.events.filter(e => e.kind === 'push')
  if (!commits.length) return s.events

  const pushAfter = pushesByHead(others, activity)
  const timed: ConvEvent[] = []
  // Timeline commits arrive oldest first, so walk from the newest back.
  let current: PushActivity | undefined
  for (const commit of [...commits].reverse()) {
    current = (commit.commit && pushAfter.get(commit.commit)) || current
    if (current?.forced) continue
    timed.push(
      current
        ? {
            ...commit,
            at: current.at,
            atApprox: false,
            actor: current.actor ? { login: current.actor, kind: 'user' } : commit.actor,
          }
        : { ...commit, atApprox: true },
    )
  }
  return [...others, ...timed.reverse()]
}

/** Each known push by the head it left. Without activity, the timeline's force-pushes are still known. */
function pushesByHead(events: ConvEvent[], activity: PushActivity[]): Map<string, PushActivity> {
  const forced = events.flatMap((e): PushActivity[] =>
    e.kind === 'force_push' && e.commit
      ? [{ at: e.at, after: e.commit, actor: e.actor?.login ?? null, forced: true }]
      : [],
  )
  return new Map([...forced, ...activity].map(push => [push.after, push]))
}
