import { deriveState, OVERRIDE_REASON, threadMessages, type DerivedState, type StateOverride, type StatePolicy } from './threadState'
import { isDirectlyRequested } from './roles'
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
  /** Who asked for the viewer's review, on a review request where that's known. */
  requestedBy?: string
  /** The viewer replied in their review, which isn't submitted, so nobody has seen it yet. */
  inReview?: boolean
}

export interface DeriveInput {
  snapshots: Iterable<PullSnapshot>
  viewer: Viewer
  local: LocalState
  policy?: StatePolicy
}

function firstUnreadOf(thread: ThreadRecord, pr: PullRequest, messages: ConvEvent[], viewer: Viewer, local: LocalState): ConvEvent | null {
  if (local.readThrough[thread.key] === MARKED_UNREAD) return null
  // Anything older than adding the repo starts as read, or a big repo would
  // arrive with thousands of unread threads.
  const seen = local.readThrough[thread.key] ?? local.repoAddedAt[pr.repo]
  return messages.find(m =>
    m.actor?.login.toLowerCase() !== viewer.login.toLowerCase() && (seen === undefined || m.at > seen)) ?? null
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

function reviewRequestView(s: PullSnapshot, viewer: Viewer, local: LocalState): ThreadView {
  const key = `${s.pr.key}:review_request`
  const override = local.overrides[key]
  const thread: ThreadRecord = {
    key,
    prKey: s.pr.key,
    kind: 'review_request',
    remoteId: null,
    isResolved: false,
    isOutdated: false,
    path: null,
    lineRange: null,
    diffHunk: null,
    can: { reply: false, resolve: false, unresolve: false },
    url: s.pr.url,
  }
  return {
    thread,
    pr: s.pr,
    messages: [],
    lastMessage: null,
    review: null,
    unread: !local.readThrough[key],
    firstUnread: null,
    overridden: Boolean(override),
    requestedBy: s.reviewRequestedBy?.[viewer.login.toLowerCase()],
    ...(override
      ? { state: override.state, reason: OVERRIDE_REASON, awaitingSince: null }
      : {
          state: 'needs_you',
          reason: 'Your review was requested.',
          // Until the details arrive, the PR's own age is the best guess.
          awaitingSince: s.reviewRequestedAt?.[viewer.login.toLowerCase()] ?? s.pr.createdAt,
        }),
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
    if (isDirectlyRequested(s, viewer)) views.push(reviewRequestView(s, viewer, local))
    const description = s.events.find(e => e.kind === 'description')
    if (description) views.push(descriptionView(s, description))
    for (const thread of s.threads) {
      const messages = threadMessages(s, thread, policy)
      const derived = deriveState(s, thread, {
        viewer,
        override: local.overrides[thread.key],
        sentReplyAt: local.sentReplies[thread.key],
        policy,
      })
      // An override only counts while it's what decided the state.
      const override = local.overrides[thread.key]
      const overridden = Boolean(override) && (derived.reason === OVERRIDE_REASON)
      const firstUnread = firstUnreadOf(thread, s.pr, messages, viewer, local)
      views.push({
        thread,
        pr: s.pr,
        messages,
        lastMessage: messages.at(-1) ?? null,
        review: thread.kind === 'review_summary'
          ? s.events.find(e => e.kind === 'review' && e.threadKey === thread.key) ?? null
          : null,
        unread: local.readThrough[thread.key] === MARKED_UNREAD || firstUnread !== null,
        firstUnread,
        overridden,
        inReview: s.pendingReview?.comments.some(c => c.threadKey === thread.key) ?? false,
        ...derived,
      })
    }
  }
  return views
}
