import { mentionsLogin } from '../domain/mentions'
import { wrapsInlineCommentsOnly } from '../domain/reviewers'
import { fileOf, reviewVerdict } from '../domain/threadActivity'
import { isMessage, sameLogin, threadMessages, type StatePolicy } from '../domain/threadState'
import { collapseTimeline, isInlineOnly, pushLabel, type TimelineItem } from '../domain/threadTimeline'
import { isUnreadMessage, type LocalState } from '../domain/threadView'
import type { Actor, ConvEvent, PullRequest, PullSnapshot, ThreadRecord, Viewer } from '../domain/types'

// What one PR's events say on the Activity page, as lines. The page itself is in `activity.ts`.

export type ActivityCategory = 'comments' | 'reviews' | 'requests' | 'pushes' | 'lifecycle'

/** What the PR itself records, beside its conversation. */
type PrRecord =
  | { kind: 'opened' | 'merged' | 'closed'; id: string; prKey: string; at: string; actor: Actor | null }
  | { kind: 'request'; id: string; prKey: string; at: string; actor: Actor | null; reviewer: string }

/** What happened on a PR: its conversation's events, plus what the PR itself records. */
export type ActivityEvent = ConvEvent | PrRecord

export interface LineContext {
  viewer: Viewer
  local: LocalState
  policy: StatePolicy
}

interface LineBase {
  key: string
  prKey: string
  at: string
  /** Null for a deleted account. */
  actor: Actor | null
  /** What they did, after their name: "replied", "pushed 2 commits". Empty beside a verdict badge. */
  action: string
  unread: boolean
  /** Set when it's one person doing the same to several PRs of a stack at once, read as one line. */
  span: StackSpan | null
}

/** The PRs of a stack one line covers. */
export interface StackSpan {
  /** Top first. */
  prKeys: string[]
  /** Their places in the stack, bottom first. */
  places: { prKey: string; place: number }[]
}

/**
 * The ends of three or more places in a row, which read as "#1 – #22" so a restack stays short.
 * Fewer, or with a gap, are listed whole, which is null here.
 */
export function placeRun<T extends { place: number }>(places: T[]): { first: T; last: T } | null {
  const inRow = places.every((item, index) => index === 0 || item.place === places[index - 1]!.place + 1)
  if (places.length < 3 || !inRow) return null
  return { first: places[0]!, last: places.at(-1)! }
}

/** A comment, on its own line or in a review's, shown with a header that says where it is. */
export interface ActivityComment {
  event: ConvEvent
  thread: ThreadRecord
  /** The thread's messages after this one, by anyone. */
  replies: number
}

export type ActivityLine =
  | (LineBase & ActivityComment & { kind: 'comment' })
  | (LineBase & {
      kind: 'review'
      /** The review when it says something. Null for inline comments outside a review. */
      event: ConvEvent | null
      /** For `ReviewBadge`: set for approved and changes requested only. */
      reviewState: string | null
      /** Oldest first. */
      comments: ActivityComment[]
      reviewIds: string[]
      /** The review's own thread, or its first comment's. */
      threadKey: string
    })
  | (LineBase & {
      kind: 'push'
      /** Every push in it was a force-push. */
      forced: boolean
    })
  | (LineBase & { kind: 'request'; /** Only when it asks the viewer. */ stats: PullRequest['stats'] })
  | (LineBase & { kind: 'opened' | 'merged' | 'closed' })

const CATEGORIES: Record<ActivityLine['kind'], ActivityCategory> = {
  comment: 'comments',
  review: 'reviews',
  request: 'requests',
  push: 'pushes',
  opened: 'lifecycle',
  merged: 'lifecycle',
  closed: 'lifecycle',
}

export function lineCategory(line: ActivityLine): ActivityCategory {
  return CATEGORIES[line.kind]
}

/** Where opening a line goes: a comment or review in its thread at its message, anything else to its PR. */
export interface LineTarget {
  prKey: string
  thread: { key: string; messageId: string | undefined } | null
}

export function lineTarget(line: ActivityLine): LineTarget {
  switch (line.kind) {
    case 'comment':
      return { prKey: line.prKey, thread: { key: line.thread.key, messageId: line.event.id } }
    case 'review': {
      // Inline comments outside a review have no message of their own, so they open at the first.
      const event = line.event ?? line.comments[0]?.event
      return { prKey: line.prKey, thread: { key: line.threadKey, messageId: event?.id } }
    }
    default:
      return { prKey: line.prKey, thread: null }
  }
}

/** Everything that happened on a PR, before any filter. */
export function prEvents(s: PullSnapshot, policy: StatePolicy): ActivityEvent[] {
  const conversation = s.events.filter(event => event.kind !== 'description' && !openedWith(event, s.pr))
  const ignored = (actor: Actor | null) =>
    actor !== null && policy.ignoredLogins.some(login => sameLogin(actor.login, login))

  return [...conversation, ...prRecords(s)].filter(event => !ignored(event.actor))
}

/** A push from before the PR was opened, which "opened it" already stands for. */
const openedWith = (event: ConvEvent, pr: PullRequest) =>
  (event.kind === 'push' || event.kind === 'force_push') && Date.parse(event.at) <= Date.parse(pr.createdAt)

function prRecords({ pr, reviewRequestedAt = {}, reviewRequestedBy = {} }: PullSnapshot): PrRecord[] {
  const records: PrRecord[] = [
    { kind: 'opened', id: `${pr.key}:opened`, prKey: pr.key, at: pr.createdAt, actor: pr.author },
  ]

  // Stored before it was read, a closed PR has no time, so there's no day to put it on.
  if (pr.closedAt) {
    const kind = pr.merged ? 'merged' : 'closed'
    records.push({ kind, id: `${pr.key}:${kind}`, prKey: pr.key, at: pr.closedAt, actor: pr.closedBy ?? null })
  }

  for (const [reviewer, at] of Object.entries(reviewRequestedAt)) {
    const by = reviewRequestedBy[reviewer]
    const actor: Actor | null = by ? { login: by, kind: 'user' } : null
    records.push({ kind: 'request', id: `${pr.key}:request:${reviewer}`, prKey: pr.key, at, actor, reviewer })
  }

  return records
}

/** One PR's snapshot, with what reading its events takes. */
interface PrScope extends LineContext {
  s: PullSnapshot
  threads: Map<string, ThreadRecord>
}

const RECORD_KINDS = new Set<ActivityEvent['kind']>(['opened', 'merged', 'closed', 'request'])

export const isPrRecord = (event: ActivityEvent): event is PrRecord => RECORD_KINDS.has(event.kind)

export const byTime = (a: { at: string }, b: { at: string }) => Date.parse(a.at) - Date.parse(b.at)

/** One PR's lines from its events, already filtered and in range, oldest first. The page forms them a day at a time. */
export function prLines(s: PullSnapshot, events: ActivityEvent[], context: LineContext): ActivityLine[] {
  const scope: PrScope = { ...context, s, threads: new Map(s.threads.map(thread => [thread.key, thread])) }
  const sorted = [...events].sort(byTime)
  const said = sorted.filter((event): event is ConvEvent => !isPrRecord(event))

  const conversation = conversationLines(said, scope)
  const records = sorted.filter(isPrRecord).map(record => recordLine(record, scope))

  return [...conversation, ...records].sort(byTime)
}

/** The conversation as the thread view collapses it, with each review holding its inline comments. */
function conversationLines(events: ConvEvent[], scope: PrScope): ActivityLine[] {
  const shown = events.filter(event => counts(event, events, scope))
  const reviewIds = new Set(shown.filter(event => event.kind === 'review').map(event => event.id))
  const standalone = shown.filter(event => event.reviewId === undefined || !reviewIds.has(event.reviewId))

  return collapseTimeline(standalone, () => true).map(item => itemLine(item, shown, scope))
}

function itemLine(item: TimelineItem, shown: ConvEvent[], scope: PrScope): ActivityLine {
  switch (item.kind) {
    case 'message': {
      const { event } = item
      if (event.kind !== 'review') return commentLine(event, scope)
      return reviewLine(event, [event], reviewComments([event], shown, scope), scope)
    }
    case 'inline': {
      const reviews = shown.filter(event => item.reviewIds.includes(event.id))
      const comments = reviewComments(reviews, shown, scope)
      // GitHub files a review around every single reply, which reads as just that reply.
      if (comments.length === 1) return commentLine(comments[0]!.event, scope)
      return reviewLine(null, reviews, comments, scope)
    }
    case 'pushes':
      return pushLine(item, scope)
  }
}

/**
 * Whether an event shows, by the thread states' rules. A review that only wraps inline
 * comments has no thread of its own, so it shows when one of its comments does.
 */
function counts(event: ConvEvent, events: ConvEvent[], scope: PrScope): boolean {
  if (event.kind === 'push' || event.kind === 'force_push') return true
  if (isInlineOnly(event)) return events.some(other => other.reviewId === event.id && counts(other, events, scope))

  const thread = findThread(event, scope)
  return thread !== undefined && isMessage(event, thread, scope.policy)
}

const findThread = (event: ConvEvent, scope: PrScope) =>
  event.threadKey ? scope.threads.get(event.threadKey) : undefined

/** The thread of a message that counted, which always has one. */
function threadOf(event: ConvEvent, scope: PrScope): ThreadRecord {
  const thread = findThread(event, scope)
  if (!thread) throw new Error(`No thread for ${event.id}`)
  return thread
}

const isUnread = (event: ConvEvent, thread: ThreadRecord, { s, viewer, local }: PrScope) =>
  s.pr.status === 'open' && isUnreadMessage(event, thread, s.pr, viewer, local)

/** A comment with its thread, and how many messages followed it there. */
function commentOf(event: ConvEvent, scope: PrScope): ActivityComment {
  const thread = threadOf(event, scope)
  const messages = threadMessages(scope.s, thread, scope.policy)
  const replies = messages.filter(message => Date.parse(message.at) > Date.parse(event.at)).length
  return { event, thread, replies }
}

function commentLine(event: ConvEvent, scope: PrScope): ActivityLine {
  const comment = commentOf(event, scope)
  return {
    kind: 'comment',
    key: event.id,
    prKey: scope.s.pr.key,
    at: event.at,
    actor: event.actor,
    action: commentAction(comment, scope),
    unread: isUnread(event, comment.thread, scope),
    span: null,
    ...comment,
  }
}

/** Where it is, the comment's header says, as for a review's comments. */
function commentAction({ event, thread }: ActivityComment, { s, viewer, policy }: PrScope): string {
  const byOthers = !sameLogin(event.actor?.login, viewer.login)
  if (byOthers && mentionsLogin(event.body, viewer.login)) return 'mentioned you'
  if (!fileOf(thread)) return 'commented'

  const first = threadMessages(s, thread, policy)[0]
  return first?.id === event.id ? 'commented' : 'replied'
}

/** The shown comments filed in these reviews, oldest first. */
function reviewComments(reviews: ConvEvent[], shown: ConvEvent[], scope: PrScope): ActivityComment[] {
  const filed = shown.filter(event => reviews.some(review => review.id === event.reviewId))
  return filed.map(event => commentOf(event, scope))
}

/** A review that says something, or one person's inline comments outside a review (`event` null). */
function reviewLine(
  event: ConvEvent | null,
  reviews: ConvEvent[],
  comments: ActivityComment[],
  scope: PrScope,
): ActivityLine {
  const thread = event ? threadOf(event, scope) : null
  const verdict = reviewVerdict(event)
  const reviewState = verdict.kind === 'reviewed' ? null : (event?.reviewState ?? null)
  const unread =
    (event !== null && thread !== null && isUnread(event, thread, scope)) ||
    comments.some(comment => isUnread(comment.event, comment.thread, scope))

  return {
    kind: 'review',
    key: reviews[0]!.id,
    prKey: scope.s.pr.key,
    at: reviews.at(-1)!.at,
    actor: reviews[0]!.actor,
    action: reviewState ? '' : 'reviewed',
    unread,
    span: null,
    event,
    reviewState,
    comments,
    reviewIds: reviews.map(review => review.id),
    threadKey: thread?.key ?? comments[0]!.thread.key,
  }
}

function pushLine(item: Extract<TimelineItem, { kind: 'pushes' }>, { s }: PrScope): ActivityLine {
  // The timeline names the pusher by login, so their actor comes from their events.
  const pusher = item.actor
  const actor = pusher === null ? null : (s.events.find(event => sameLogin(event.actor?.login, pusher))?.actor ?? null)
  return {
    kind: 'push',
    key: item.key,
    prKey: s.pr.key,
    at: item.at,
    actor,
    action: pushLabel({ ...item, commit: null }),
    unread: false,
    span: null,
    forced: item.forced === item.count,
  }
}

const LIFECYCLE_ACTIONS = { opened: 'opened it', merged: 'merged it', closed: 'closed it' }

function recordLine(record: PrRecord, scope: PrScope): ActivityLine {
  const base = { key: record.id, prKey: record.prKey, at: record.at, actor: record.actor, unread: false, span: null }
  if (record.kind === 'request') return { ...base, kind: 'request', ...requestAction(record, scope) }

  const draft = record.kind === 'opened' && scope.s.pr.isDraft
  return { ...base, kind: record.kind, action: draft ? 'opened a draft' : LIFECYCLE_ACTIONS[record.kind] }
}

function requestAction(
  request: Extract<PrRecord, { kind: 'request' }>,
  { s, viewer }: PrScope,
): { action: string; stats: PullRequest['stats'] } {
  if (!sameLogin(request.reviewer, viewer.login)) {
    return { action: `asked ${reviewerName(request.reviewer, s)} to review`, stats: null }
  }

  const reviewedBefore = s.events.some(
    event =>
      event.kind === 'review' &&
      !wrapsInlineCommentsOnly(event) &&
      sameLogin(event.actor?.login, viewer.login) &&
      Date.parse(event.at) < Date.parse(request.at),
  )
  return { action: reviewedBefore ? 'asked for your review again' : 'requested your review', stats: s.pr.stats }
}

/** A reviewer as GitHub writes their login, since the request times are keyed in lowercase. */
function reviewerName(key: string, { pr, events }: PullSnapshot): string {
  for (const request of pr.reviewRequests) {
    if (request.kind === 'user' && sameLogin(request.login, key)) return request.login
  }
  return events.find(event => sameLogin(event.actor?.login, key))?.actor?.login ?? key
}
