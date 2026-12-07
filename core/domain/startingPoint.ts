// Where a re-review starts: which head each starting-point choice means.
import type { PrPush } from './prPushes'
import { wrapsInlineCommentsOnly } from './reviewers'
import { isAuthor } from './roles'
import { sameLogin } from './threadState'
import type { ConvEvent, PullSnapshot, Viewer } from './types'

/** A head, and a time it was the PR's head, for its base. */
export interface SinceHead {
  head: string
  at: string
}

export interface SeenHeads {
  last: SinceHead
  before: SinceHead | null
}

export type StartingPointChoice =
  { kind: 'all' } | { kind: 'review' } | { kind: 'looked' } | { kind: 'push'; key: string }

export type StartingPoint = { kind: 'all' } | ({ kind: 'review' | 'looked' | 'push' } & SinceHead)

/** The picker's value for a choice: 'all', 'looked', 'review', or the push's key. */
export function choiceKey(choice: StartingPointChoice): string {
  return choice.kind === 'push' ? choice.key : choice.kind
}

export interface StartingPointContext {
  s: PullSnapshot
  viewer: Viewer
  seen: SeenHeads | null
  pushes: PrPush[]
}

/** The head-shift rule: a new head moves "last" to "before"; the same head changes nothing (same object back). */
export function lookAt(seen: SeenHeads | null, head: string, at: string): SeenHeads {
  if (seen?.last.head === head) return seen

  return { last: { head, at }, before: seen?.last ?? null }
}

/** The viewer's latest submitted review made on a head, leaving out reviews that only wrap replies. */
export function latestReview(s: PullSnapshot, viewer: Viewer): ConvEvent | null {
  let latest: ConvEvent | null = null

  for (const event of s.events) {
    if (event.kind !== 'review' || event.pending || !event.commit) continue
    if (!sameLogin(event.actor?.login, viewer.login)) continue
    if (wrapsRepliesOnly(event, s.events)) continue

    if (!latest || event.at > latest.at) latest = event
  }

  return latest
}

/**
 * GitHub wraps every lone reply in a bodiless review, and a quick reply shouldn't move the
 * starting point. A lone new comment still counts, since its author read the code to write it.
 * Unlike `wrapsInlineCommentsOnly`, this keeps real reviews made of new inline comments only.
 */
function wrapsRepliesOnly(review: ConvEvent, events: ConvEvent[]): boolean {
  if (!wrapsInlineCommentsOnly(review)) return false

  const comments = events.filter(e => e.kind === 'comment' && e.reviewId === review.id)
  return !comments.some(c => startsThread(c, events))
}

const startsThread = (comment: ConvEvent, events: ConvEvent[]) =>
  !events.some(e => e.kind === 'comment' && e.threadKey === comment.threadKey && e.at < comment.at)

/** Null when the choice isn't there, such as Since your review without a review. */
export function startingPointOf(choice: StartingPointChoice, ctx: StartingPointContext): StartingPoint | null {
  switch (choice.kind) {
    case 'all':
      return { kind: 'all' }
    case 'review':
      return sinceReview(ctx)
    case 'looked':
      return ctx.seen?.before ? { kind: 'looked', ...ctx.seen.before } : null
    case 'push':
      return sincePush(choice.key, ctx.pushes)
  }
}

function sinceReview(ctx: StartingPointContext): StartingPoint | null {
  const review = latestReview(ctx.s, ctx.viewer)
  if (!review?.commit) return null

  return { kind: 'review', head: review.commit, at: review.at }
}

/**
 * The pill's reference: your review on someone else's PR, else Since you looked on the visit that
 * moved the seen heads, else none. Coming back to a head you've looked at offers nothing new.
 */
export function suggestedChoice(ctx: StartingPointContext, newHead: boolean): StartingPointChoice | null {
  // A comment on your own PR isn't a review of it.
  if (!isAuthor(ctx.s.pr, ctx.viewer) && latestReview(ctx.s, ctx.viewer)) return { kind: 'review' }
  if (newHead && ctx.seen?.before) return { kind: 'looked' }

  return null
}

/** A push starts at the head it replaced, which became the head with the push before it. */
export function sincePush(key: string, pushes: PrPush[]): (SinceHead & { kind: 'push' }) | null {
  const index = pushes.findIndex(p => p.key === key)
  const push = pushes[index]
  if (!push?.before) return null

  const madeHead = pushes[index - 1] ?? push
  return { kind: 'push', head: push.before, at: madeHead.at }
}
