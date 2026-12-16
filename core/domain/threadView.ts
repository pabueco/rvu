import {
  DEFAULT_APPROVAL_RULES,
  viewerApprovals,
  type ApprovalRules,
  type MergeTurn,
  type ViewerApproval,
} from './approval'
import { pendingComments, pendingThreadKeys } from './pendingReview'
import {
  deriveState,
  OVERRIDE_REASON,
  sameLogin,
  threadMessages,
  type DerivedState,
  type StateOverride,
  type StatePolicy,
  type ThreadState,
} from './threadState'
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
  /** Messages, oldest first. In a pending thread, the viewer's pending comments. */
  messages: ConvEvent[]
  lastMessage: ConvEvent | null
  /** The newest message by someone other than the viewer, which is what's news to them. */
  lastFromOthers: ConvEvent | null
  /** The review behind a review thread, including a bot's, which isn't a message. */
  review: ConvEvent | null
  unread: boolean
  /** Where reading should pick up. Null if the thread was marked unread by hand. */
  firstUnread: ConvEvent | null
  overridden: boolean
  /** The viewer's open review request, on the main thread, where reviews are written. */
  reviewRequest?: DirectRequest
  /** The viewer's approved PR is theirs to merge or unblock, on the main thread, which carries that. */
  mergeTurn?: MergeTurn
  /** The viewer replied in their review, which isn't submitted, so nobody has seen it yet. A thread that's all pending says so by its state. */
  inReview?: boolean
}

export interface DeriveInput {
  snapshots: Iterable<PullSnapshot>
  viewer: Viewer
  local: LocalState
  policy?: StatePolicy
  approvalRules?: ApprovalRules
}

/** Anything older than adding the repo starts as read, or a big repo would arrive with thousands of unread threads. */
const seenThrough = (thread: ThreadRecord, pr: PullRequest, local: LocalState): string | undefined =>
  local.readThrough[thread.key] ?? local.repoAddedAt[pr.repo]

const byViewer = (m: ConvEvent, viewer: Viewer) => sameLogin(m.actor?.login, viewer.login)

/**
 * Whether someone else wrote this message after the viewer last read the thread. A thread
 * marked unread by hand makes no single message unread: reading picks up at the top then.
 */
export function isUnreadMessage(
  message: ConvEvent,
  thread: ThreadRecord,
  pr: PullRequest,
  viewer: Viewer,
  local: LocalState,
): boolean {
  if (local.readThrough[thread.key] === MARKED_UNREAD) return false
  const seen = seenThrough(thread, pr, local)
  return !byViewer(message, viewer) && (seen === undefined || message.at > seen)
}

function firstUnreadOf(
  thread: ThreadRecord,
  pr: PullRequest,
  messages: ConvEvent[],
  viewer: Viewer,
  local: LocalState,
): ConvEvent | null {
  return messages.find(m => isUnreadMessage(m, thread, pr, viewer, local)) ?? null
}

/** The newest thing on a thread: its last message, or being asked to review or approved after it. */
export function latestActivityAt(view: Pick<ThreadView, 'lastMessage' | 'reviewRequest' | 'mergeTurn'>): string | null {
  const times = [view.lastMessage, view.reviewRequest, view.mergeTurn].flatMap(news => (news ? [news.at] : []))
  return times.sort().at(-1) ?? null
}

/**
 * Where marking a thread read should reach: the newest of its messages and requests. A
 * stand-in's time is this machine's, which could be ahead of GitHub's and hide the real
 * message arriving next.
 */
export function readThroughOf(view: Pick<ThreadView, 'messages' | 'reviewRequest' | 'mergeTurn'>): string | null {
  const confirmed = view.messages.filter(message => !message.unconfirmed)
  const times = [...confirmed, view.reviewRequest, view.mergeTurn].flatMap(news => (news ? [news.at] : []))
  return times.sort().at(-1) ?? null
}

/**
 * The merge turn, unless something someone said since the approval is still waiting on
 * the viewer. Once they've answered it, the approval is what's left to do.
 */
export function approvalNews(view: Pick<ThreadView, 'mergeTurn' | 'lastMessage' | 'lastFromOthers'>): MergeTurn | null {
  const { mergeTurn, lastMessage, lastFromOthers } = view
  if (!mergeTurn) return null
  const unanswered = lastFromOthers !== null && lastFromOthers === lastMessage
  return unanswered && lastFromOthers.at > mergeTurn.at ? null : mergeTurn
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
function descriptionView(s: PullSnapshot, description: ConvEvent, viewer: Viewer): ThreadView {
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
    lastFromOthers: byViewer(description, viewer) ? null : description,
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
export function deriveThreadViews({
  snapshots,
  viewer,
  local,
  policy,
  approvalRules = DEFAULT_APPROVAL_RULES,
}: DeriveInput): ThreadView[] {
  const open = [...snapshots].filter(s => s.pr.status === 'open')
  const approvals = viewerApprovals(open, viewer, approvalRules)

  return open.flatMap(s =>
    prThreadViews(s, { viewer, local, policy }, directRequest(s, viewer), approvals.get(s.pr.key)),
  )
}

/**
 * A closed PR's threads, for its own page. Only open PRs are in `deriveThreadViews`, so closed ones
 * stay out of every folder, count and notification. Nobody is asked to review or merge a closed PR,
 * nor to answer on one, so its page agrees with the Inbox: what isn't settled is quiet.
 */
export function closedPrThreadViews(s: PullSnapshot, context: ThreadContext): ThreadView[] {
  const reason = `The PR was ${s.pr.merged ? 'merged' : 'closed'}, so nothing is expected here.`
  return prThreadViews(s, context, null, undefined).map(view =>
    KEPT_WHEN_CLOSED.includes(view.state) ? view : { ...view, state: 'quiet', reason, awaitingSince: null },
  )
}

const KEPT_WHEN_CLOSED: ThreadState[] = ['done', 'resolved', 'quiet', 'pending']

/** Nobody is asked for anything in a thread only the viewer sees, whatever else its PR says. */
const PENDING_THREAD: DerivedState = {
  state: 'pending',
  reason: 'In your review. Nobody sees it until you submit the review.',
  awaitingSince: null,
}

type ThreadContext = Pick<DeriveInput, 'viewer' | 'local' | 'policy'>

function prThreadViews(
  s: PullSnapshot,
  { viewer, local, policy }: ThreadContext,
  request: DirectRequest | null,
  approved: ViewerApproval | undefined,
): ThreadView[] {
  const views: ThreadView[] = []

  const description = s.events.find(e => e.kind === 'description')
  if (description) views.push(descriptionView(s, description, viewer))

  const threads =
    request && !s.threads.some(t => t.kind === 'main') ? [mainThreadBeforeDetails(s.pr), ...s.threads] : s.threads
  const ownComments = pendingComments(s)
  const pendingOnly = pendingThreadKeys(s)

  for (const thread of threads) {
    const ownPending = ownComments.filter(comment => comment.threadKey === thread.key)
    const isPending = pendingOnly.has(thread.key)

    const messages = isPending ? ownPending : threadMessages(s, thread, policy)
    const derived = isPending
      ? PENDING_THREAD
      : deriveState(s, thread, {
          viewer,
          override: local.overrides[thread.key],
          sentReplyAt: local.sentReplies[thread.key],
          reviewRequest: request,
          approved: approved !== undefined,
          mergeTurn: approved?.mergeTurn,
          policy,
        })

    // An override only counts while it's what decided the state.
    const override = local.overrides[thread.key]
    const overridden = Boolean(override) && derived.reason === OVERRIDE_REASON
    const firstUnread = firstUnreadOf(thread, s.pr, messages, viewer, local)
    const reviewRequest = thread.kind === 'main' ? (request ?? undefined) : undefined
    const mergeTurn = thread.kind === 'main' ? (approved?.mergeTurn ?? undefined) : undefined

    const seen = seenThrough(thread, s.pr, local)
    // Being asked to review, or the PR being approved, is news even without a message.
    // A PR is either the viewer's to review or theirs to merge, never both.
    const newsAt = reviewRequest?.at ?? mergeTurn?.at
    const unreadNews = newsAt !== undefined && (seen === undefined || newsAt > seen)

    views.push({
      thread,
      pr: s.pr,
      messages,
      lastMessage: messages.at(-1) ?? null,
      lastFromOthers: messages.findLast(m => !byViewer(m, viewer)) ?? null,
      review:
        thread.kind === 'review_summary'
          ? (s.events.find(e => e.kind === 'review' && e.threadKey === thread.key) ?? null)
          : null,
      unread: local.readThrough[thread.key] === MARKED_UNREAD || firstUnread !== null || unreadNews,
      firstUnread,
      overridden,
      inReview: !isPending && ownPending.length > 0,
      reviewRequest,
      mergeTurn,
      ...derived,
    })
  }

  return views
}
