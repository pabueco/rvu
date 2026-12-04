// A PR's pushes, each with the head it replaced, for picking where a re-review starts.
import type { ConvEvent, PullSnapshot, PushActivity } from './types'

export interface PrPush {
  key: string
  /** The head it replaced. Null for the push that created the branch. */
  before: string | null
  after: string
  /** When `after` became the head. */
  at: string
  approx: boolean
  actor: string | null
  forced: boolean
}

/** The PR's pushes, oldest first: from its push activity when that's for the current head, else from the timeline. */
export function prPushes(s: PullSnapshot): PrPush[] {
  const hasActivity = s.pushActivityHead === s.pr.headOid && s.pushActivity.length > 0
  return hasActivity ? fromActivity(s.pushActivity) : fromTimeline(s.events)
}

/** The pushes after `at`, oldest first. */
export function pushesAfter(pushes: PrPush[], at: string): PrPush[] {
  return pushes.filter(push => push.at > at)
}

const oldestFirst = <T extends { at: string }>(items: T[]) => [...items].sort((a, b) => a.at.localeCompare(b.at))

function fromActivity(activity: PushActivity[]): PrPush[] {
  const pushes: PrPush[] = []

  for (const entry of oldestFirst(activity)) {
    // Activity stored before `before` was read lacks it, and the previous push's head is the best guess.
    const before = entry.before === undefined ? (pushes.at(-1)?.after ?? null) : entry.before
    pushes.push({
      key: `push:${entry.after}`,
      before,
      after: entry.after,
      at: entry.at,
      approx: false,
      actor: entry.actor,
      forced: entry.forced,
    })
  }

  return pushes
}

/**
 * The timeline lists commits, not pushes. Commits sharing an exact time came in one push,
 * while a commit with only its commit date can't be grouped, so it stands alone.
 */
function fromTimeline(events: ConvEvent[]): PrPush[] {
  const pushes: PrPush[] = []

  for (const event of oldestFirst(events)) {
    if (event.kind !== 'push' && event.kind !== 'force_push') continue
    if (!event.commit) continue

    const previous = pushes.at(-1)
    if (previous && sharesPush(previous, event)) {
      pushes[pushes.length - 1] = { ...previous, key: `push:${event.commit}`, after: event.commit }
      continue
    }

    pushes.push({
      key: `push:${event.commit}`,
      // Only a force push names the head it replaced.
      before: event.replacedCommit ?? previous?.after ?? null,
      after: event.commit,
      at: event.at,
      approx: event.atApprox ?? false,
      actor: event.actor?.login ?? null,
      forced: event.kind === 'force_push',
    })
  }

  return pushes
}

const sharesPush = (previous: PrPush, event: ConvEvent) =>
  event.kind === 'push' && !event.atApprox && !previous.forced && !previous.approx && previous.at === event.at
