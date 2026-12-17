import { wrapsInlineCommentsOnly } from './reviewers'
import { isMessage, sameLogin, type StatePolicy } from './threadState'
import type { ConvEvent, PullSnapshot, ThreadKind, ThreadRecord } from './types'
import { plural } from './words'

export type TimelineItem =
  | { kind: 'message'; key: string; event: ConvEvent; counted: boolean }
  | {
      kind: 'pushes'
      key: string
      count: number
      forced: number
      at: string
      approx: boolean
      actor: string | null
      commit: string | null
    }
  | { kind: 'inline'; key: string; actor: string | null; count: number; at: string; reviewIds: string[] }

const isPush = (e: ConvEvent) => e.kind === 'push' || e.kind === 'force_push'

/** A review that only wraps inline comments, which the timeline reads as those comments. */
export const isInlineOnly = (e: ConvEvent) =>
  wrapsInlineCommentsOnly(e) && !e.minimized && (e.inlineCommentCount ?? 0) > 0

/**
 * A thread's comments in order, with the pushes between them. Consecutive
 * pushes collapse into one marker, because restacking a stack can force-push a
 * PR many times between two comments. Pushes before the first comment are left
 * out: they don't belong to this conversation. Everything else is shown,
 * including bot comments, with `counted` saying whether it affected the state.
 *
 * The main thread also shows the PR's reviews, so a comment answering one has
 * its context. This is display only: they still count on their own threads. A
 * review that only wraps inline comments is a marker, because GitHub can make
 * one for every single comment, and consecutive ones from a person collapse.
 */
export function buildThreadTimeline(s: PullSnapshot, thread: ThreadRecord, policy?: StatePolicy): TimelineItem[] {
  const own = s.events.filter(
    e =>
      e.threadKey === thread.key ||
      (thread.kind === 'main' && e.kind === 'review' && (Boolean(e.threadKey) || isInlineOnly(e))),
  )
  if (!own.length) return []
  const start = own.reduce((min, e) => (e.at < min ? e.at : min), own[0]!.at)

  const merged = [...own, ...s.events.filter(e => isPush(e) && e.at > start)].sort((a, b) => a.at.localeCompare(b.at))

  return collapseTimeline(merged, e => isMessage(e, thread, policy))
}

/**
 * Events oldest first, as a timeline: one person's pushes in a row become one marker, and so
 * do their inline-only reviews. Shared with the Activity page, whose rules for what
 * counts differ, so the caller says which messages do.
 */
export function collapseTimeline(events: ConvEvent[], counted: (event: ConvEvent) => boolean): TimelineItem[] {
  const items: TimelineItem[] = []
  for (const event of events) {
    const previous = items.at(-1)
    if (isInlineOnly(event)) {
      const actor = event.actor?.login ?? null
      if (previous?.kind === 'inline' && previous.actor === actor) {
        previous.count += event.inlineCommentCount!
        previous.at = event.at
        previous.reviewIds.push(event.id)
      } else {
        items.push({
          kind: 'inline',
          key: `inline:${event.id}`,
          actor,
          count: event.inlineCommentCount!,
          at: event.at,
          reviewIds: [event.id],
        })
      }
      continue
    }

    if (!isPush(event)) {
      items.push({ kind: 'message', key: event.id, event, counted: counted(event) })
      continue
    }

    if (previous?.kind === 'pushes' && !pushedByAnother(previous.actor, event)) {
      previous.count++
      if (event.kind === 'force_push') previous.forced++
      previous.at = event.at
      previous.approx ||= event.atApprox ?? false
      previous.actor = event.actor?.login ?? previous.actor
      previous.commit = event.commit ?? previous.commit
    } else {
      items.push({
        kind: 'pushes',
        key: `pushes:${event.id}`,
        count: 1,
        forced: event.kind === 'force_push' ? 1 : 0,
        at: event.at,
        approx: event.atApprox ?? false,
        actor: event.actor?.login ?? null,
        commit: event.commit ?? null,
      })
    }
  }

  return items
}

/** A push by someone other than the pusher before, when both are known, which starts pushes of its own. */
const pushedByAnother = (previous: string | null, event: ConvEvent) =>
  previous !== null && event.actor !== null && !sameLogin(event.actor.login, previous)

/**
 * Whether a message starts folded to one line. Tool and bot output does, because it isn't part of the
 * conversation. A pending reply doesn't count yet either, but it's the viewer's own words. A review or
 * a description on its own is all its thread has, so folding it would leave nothing to read.
 */
export function startsFolded(
  message: { event: Pick<ConvEvent, 'pending'>; counted: boolean },
  threadKind: ThreadKind,
): boolean {
  if (message.counted || message.event.pending) return false
  return threadKind === 'main' || threadKind === 'code'
}

export const inlineCommentsLabel = (count: number) => plural(count, 'inline comment')

/**
 * Plain pushes reach us as commits, and one push can carry several, so these
 * are counted as commits. Force-pushes each are one event.
 */
export function pushLabel(item: Extract<TimelineItem, { kind: 'pushes' }>): string {
  const short = item.commit?.slice(0, 7)
  const commits = item.count - item.forced
  const parts: string[] = []
  if (item.forced) parts.push(item.forced === 1 ? 'force-pushed' : `force-pushed ${item.forced} times`)
  if (commits) parts.push(commits === 1 ? 'pushed' : `pushed ${commits} commits`)
  const label = parts.join(' and ')
  if (!short) return label
  return item.count === 1 ? `${label} ${short}` : `${label}, now at ${short}`
}
