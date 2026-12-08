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
  { kind: 'all' } | { kind: 'review'; login: string } | { kind: 'looked' } | { kind: 'push'; key: string }

export type StartingPoint = { kind: 'all' } | ({ kind: 'review' | 'looked' | 'push' } & SinceHead)

/** The picker's value for a choice: 'all', 'looked', `review:<login>`, or the push's key. */
export function choiceKey(choice: StartingPointChoice): string {
  switch (choice.kind) {
    case 'review':
      return `review:${choice.login}`
    case 'push':
      return choice.key
    default:
      return choice.kind
  }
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

/** `login`'s latest review that counts: submitted, made on a head, not one that only wraps replies. Dismissed ones count. */
export function latestReview(s: PullSnapshot, login: string): ConvEvent | null {
  return latestByLogin(s).get(login.toLowerCase()) ?? null
}

/** Each reviewer's latest review that counts, the PR's author left out: people by latest first, then bots by latest first. */
export function latestReviews(s: PullSnapshot): ConvEvent[] {
  const author = s.pr.author?.login
  const reviews = [...latestByLogin(s).values()]
    .filter(review => !author || !sameLogin(review.actor?.login, author))
    .sort((a, b) => b.at.localeCompare(a.at))

  const isBot = (review: ConvEvent) => review.actor?.kind === 'bot'
  return [...reviews.filter(review => !isBot(review)), ...reviews.filter(isBot)]
}

/** The latest review that counts, by lowercased login. */
function latestByLogin(s: PullSnapshot): Map<string, ConvEvent> {
  const latest = new Map<string, ConvEvent>()

  for (const event of s.events) {
    const login = event.actor?.login.toLowerCase()
    if (!login || !countsAsReview(event, s.events)) continue

    const prior = latest.get(login)
    if (!prior || event.at > prior.at) latest.set(login, event)
  }

  return latest
}

const countsAsReview = (event: ConvEvent, events: ConvEvent[]) =>
  event.kind === 'review' && !event.pending && Boolean(event.commit) && !wrapsRepliesOnly(event, events)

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
      return sinceReview(choice.login, ctx.s)
    case 'looked':
      return ctx.seen?.before ? { kind: 'looked', ...ctx.seen.before } : null
    case 'push':
      return sincePush(choice.key, ctx.pushes)
  }
}

function sinceReview(login: string, s: PullSnapshot): StartingPoint | null {
  const review = latestReview(s, login)
  if (!review?.commit) return null

  return { kind: 'review', head: review.commit, at: review.at }
}

/**
 * The pill's reference: your review on someone else's PR, else Since you looked on the visit that
 * moved the seen heads, else none. Coming back to a head you've looked at offers nothing new.
 * Without `reviews`, as on a stack, a review is never offered.
 */
export function suggestedChoice(
  ctx: StartingPointContext,
  newHead: boolean,
  { reviews = true }: { reviews?: boolean } = {},
): StartingPointChoice | null {
  // A comment on your own PR isn't a review of it.
  const { login } = ctx.viewer
  if (reviews && !isAuthor(ctx.s.pr, ctx.viewer) && latestReview(ctx.s, login)) return { kind: 'review', login }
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
