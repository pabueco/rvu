import { deriveState, OVERRIDE_REASON, threadMessages, type DerivedState, type StateOverride, type StatePolicy } from './threadState'
import { directRequest, type DirectRequest } from './roles'
import type { ConvEvent, PullRequest, PullSnapshot, ThreadRecord, Viewer } from './types'

/** What only this machine knows. Keyed by thread key. */
export interface LocalState {
  repoAddedAt: Record<string, string>
  readThrough: Record<string, string>
  overrides: Record<string, StateOverride>
  sentReplies: Record<string, string>
}

export const emptyLocalState = (): LocalState => ({
  repoAddedAt: {},
  readThrough: {},
  overrides: {},
  sentReplies: {},
})

/**
 * A `readThrough` value for a thread the viewer marked unread. Having no value isn't
 * the same: that leaves old threads read, as they are when a repo is added.
 */
export const MARKED_UNREAD = ''

/** A thread plus everything derived about it. Never stored. */
export interface ThreadView extends DerivedState {
  thread: ThreadRecord
  pr: PullRequest
  /** Messages, oldest first. */
  messages: ConvEvent[]
  lastMessage: ConvEvent | null
  /** The review behind a review thread, including a bot's, which isn't a message. */
  review: ConvEvent | null
  unread: boolean
  /** Where reading should pick up. Null if the thread was marked unread by hand. */
  firstUnread: ConvEvent | null
  /** A manual state is currently in effect. */
  overridden: boolean
  /** The viewer's open review request, on the main thread, where reviews are written. */
  reviewRequest?: DirectRequest
  /** The viewer replied in their review, which isn't submitted, so nobody has seen it yet. */
  inReview?: boolean
}

export interface DeriveInput {
  snapshots: Iterable<PullSnapshot>
  viewer: Viewer
  local: LocalState
  policy?: StatePolicy
}

/** Anything older than adding the repo starts as read, or a big repo would arrive with thousands of unread threads. */
const seenThrough = (thread: ThreadRecord, pr: PullRequest, local: LocalState): string | undefined =>
  local.readThrough[thread.key] ?? local.repoAddedAt[pr.repo]

function firstUnreadOf(thread: ThreadRecord, pr: PullRequest, messages: ConvEvent[], viewer: Viewer, local: LocalState): ConvEvent | null {
  if (local.readThrough[thread.key] === MARKED_UNREAD) return null
  const seen = seenThrough(thread, pr, local)
  return messages.find(m =>
    m.actor?.login.toLowerCase() !== viewer.login.toLowerCase() && (seen === undefined || m.at > seen)) ?? null
}

/** The newest thing on a thread: its last message, or being asked to review after it. */
export function latestActivityAt(view: Pick<ThreadView, 'lastMessage' | 'reviewRequest'>): string | null {
  const messageAt = view.lastMessage?.at ?? null
  const requestAt = view.reviewRequest?.at ?? null
  if (messageAt === null || (requestAt !== null && requestAt > messageAt)) return requestAt
  return messageAt
}

/**
 * The message a thread opens at: where reading picks up, otherwise the newest,
 * which is what its card describes. Null means the top, for a thread's first
 * message, so a code thread's diff stays in view above it.
 */
export function messageToOpenAt(view: ThreadView): string | null {
  const target = view.firstUnread ?? view.lastMessage
  return target && target.id !== view.messages[0]?.id ? target.id : null
}

/**
 * The main thread of a PR whose details haven't arrived, with the key the real one
 * will have. A review request is known from the PR list alone, and needs somewhere to show.
 */
function mainThreadBeforeDetails(pr: PullRequest): ThreadRecord {
  return {
    key: `${pr.key}:main`,
    prKey: pr.key,
    kind: 'main',
    remoteId: pr.nodeId,
    isResolved: false,
    isOutdated: false,
    path: null,
    lineRange: null,
    diffHunk: null,
    can: { reply: false, resolve: false, unresolve: false },
    url: pr.url,
  }
}

/**
 * The PR's description on its own, above its threads. It also stays in the main thread,
 * which keeps deriving its state from it, so this one is always quiet and read.
 */
function descriptionView(s: PullSnapshot, description: ConvEvent): ThreadView {
  return {
    thread: {
      key: `${s.pr.key}:description`,
      prKey: s.pr.key,
      kind: 'description',
      remoteId: null,
      isResolved: false,
      isOutdated: false,
      path: null,
      lineRange: null,
      diffHunk: null,
      can: { reply: false, resolve: false, unresolve: false },
      url: s.pr.url,
    },
    pr: s.pr,
    messages: [description],
    lastMessage: description,
    review: null,
    unread: false,
    firstUnread: null,
    overridden: false,
    state: 'quiet',
    reason: 'The PR’s description. Replies go in the main thread.',
    awaitingSince: null,
  }
}

/** Every thread on every open PR, with its state. The input to all thread views. */
export function deriveThreadViews({ snapshots, viewer, local, policy }: DeriveInput): ThreadView[] {
  const views: ThreadView[] = []
  for (const s of snapshots) {
    if (s.pr.status !== 'open') continue
    const request = directRequest(s, viewer)
    const description = s.events.find(e => e.kind === 'description')
    if (description) views.push(descriptionView(s, description))
    const threads = request && !s.threads.some(t => t.kind === 'main') ? [mainThreadBeforeDetails(s.pr), ...s.threads] : s.threads
    for (const thread of threads) {
      const messages = threadMessages(s, thread, policy)
      const derived = deriveState(s, thread, {
        viewer,
        override: local.overrides[thread.key],
        sentReplyAt: local.sentReplies[thread.key],
        reviewRequest: request,
        policy,
      })
      // An override only counts while it's what decided the state.
      const override = local.overrides[thread.key]
      const overridden = Boolean(override) && (derived.reason === OVERRIDE_REASON)
      const firstUnread = firstUnreadOf(thread, s.pr, messages, viewer, local)
      const reviewRequest = thread.kind === 'main' ? request ?? undefined : undefined
      const seen = seenThrough(thread, s.pr, local)
      const unreadRequest = reviewRequest !== undefined && (seen === undefined || reviewRequest.at > seen)
      views.push({
        thread,
        pr: s.pr,
        messages,
        lastMessage: messages.at(-1) ?? null,
        review: thread.kind === 'review_summary'
          ? s.events.find(e => e.kind === 'review' && e.threadKey === thread.key) ?? null
          : null,
        unread: local.readThrough[thread.key] === MARKED_UNREAD || firstUnread !== null || unreadRequest,
        firstUnread,
        overridden,
        inReview: s.pendingReview?.comments.some(c => c.threadKey === thread.key) ?? false,
        reviewRequest,
        ...derived,
      })
    }
  }
  return views
}
