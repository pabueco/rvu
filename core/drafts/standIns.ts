import { withEditedMessage, withResolved } from '../domain/unconfirmed'
import type {
  CommentPlace,
  ConvEvent,
  PendingReviewComment,
  PullSnapshot,
  ReviewVerdict,
  ThreadRecord,
  Viewer,
} from '../domain/types'
import type { ReplyHow } from '../compose/reply'
import { findPosted, isEdit, planSend, type Draft, type SendPlan } from './drafts'

/** A draft on its way out, with what the stand-in for its message needs. */
export interface SentDraft {
  draft: Draft
  how: ReplyHow
  viewer: Viewer
  /** This machine's clock, so it only stands for the time GitHub will give. */
  at: string
  bodyHtml: string
}

/** Stands in for the viewer's pending review when GitHub doesn't have one yet. */
export const UNCONFIRMED_REVIEW_ID = 'unconfirmed'

const REVIEW_STATES: Record<ReviewVerdict, string> = {
  approve: 'APPROVED',
  request_changes: 'CHANGES_REQUESTED',
  comment: 'COMMENTED',
}

/**
 * Lays what sending a draft will do over GitHub's copy, so the message shows at once. Does
 * nothing for a draft that can't be sent, and nothing for a message GitHub already has.
 */
export function withSentDraft(s: PullSnapshot, sent: SentDraft): PullSnapshot {
  const plan = planSend(sent.draft, s, sent.how)
  if (!plan.ok) return s

  const withMessage = plan.target ? withMessageOf(s, sent, plan.target) : s
  return plan.resolveThreadId ? withResolved(withMessage, sent.draft.threadKey, true) : withMessage
}

type SendTarget = NonNullable<Extract<SendPlan, { ok: true }>['target']>

function withMessageOf(s: PullSnapshot, sent: SentDraft, target: SendTarget): PullSnapshot {
  const { draft } = sent
  if (isEdit(draft)) {
    const edit = { eventId: draft.edit.messageId, body: target.body, bodyHtml: sent.bodyHtml, at: sent.at }
    return withEditedMessage(s, edit)
  }
  if (isAlreadyShown(s, sent)) return s

  switch (target.kind) {
    case 'edit':
      return s
    case 'thread':
      return withReply(s, sent, target)
    case 'comment':
      return withEvent(s, standInEvent(s, sent, target.body, `${s.pr.key}:main`))
    case 'review':
      return withReview(s, sent, target)
    case 'new_thread':
      return withNewThread(s, sent, target)
  }
}

/** Either GitHub has the message, or an earlier pass already laid the stand-in down. */
function isAlreadyShown(s: PullSnapshot, sent: SentDraft): boolean {
  return s.events.some(event => event.id === standInId(sent)) || findPosted(sent.draft, s, sent.viewer) !== null
}

/** One per send, so a second reply sent while the first waits for its re-read shows too. */
const standInId = (sent: SentDraft) => `unconfirmed:${sent.draft.threadKey}:${sent.at}`

function standInEvent(s: PullSnapshot, sent: SentDraft, body: string, threadKey: string): ConvEvent {
  return {
    id: standInId(sent),
    kind: 'comment',
    prKey: s.pr.key,
    threadKey,
    at: sent.at,
    actor: { login: sent.viewer.login, kind: 'user' },
    body,
    bodyHtml: sent.bodyHtml,
    unconfirmed: true,
  }
}

const withEvent = (s: PullSnapshot, event: ConvEvent): PullSnapshot => ({ ...s, events: [...s.events, event] })

function withReply(s: PullSnapshot, sent: SentDraft, target: Extract<SendTarget, { kind: 'thread' }>): PullSnapshot {
  const thread = s.threads.find(t => t.key === sent.draft.threadKey)
  const event = standInEvent(s, sent, target.body, sent.draft.threadKey)
  if (!target.review || !thread) return withEvent(s, event)

  const comment: PendingReviewComment = {
    id: event.id,
    threadKey: thread.key,
    path: thread.path ?? '',
    line: thread.lineRange?.end ?? null,
    place: thread.place,
    body: target.body,
    bodyHtml: sent.bodyHtml,
    url: thread.url,
  }
  return withPendingComment(withEvent(s, { ...event, pending: true }), comment)
}

function withPendingComment(s: PullSnapshot, comment: PendingReviewComment): PullSnapshot {
  const pendingReview = s.pendingReview ?? { id: UNCONFIRMED_REVIEW_ID, comments: [] }
  return { ...s, pendingReview: { ...pendingReview, comments: [...pendingReview.comments, comment] } }
}

function withReview(s: PullSnapshot, sent: SentDraft, target: Extract<SendTarget, { kind: 'review' }>): PullSnapshot {
  const threadKey = `${s.pr.key}:r:${standInId(sent)}`
  const event: ConvEvent = {
    ...standInEvent(s, sent, target.body, threadKey),
    kind: 'review',
    reviewState: REVIEW_STATES[target.verdict],
  }
  const hasSomethingToSay = target.verdict !== 'comment' || target.body.trim() !== ''
  const threads = hasSomethingToSay ? [...s.threads, standInThread(s, threadKey, 'review_summary')] : s.threads
  const withReviewEvent = withEvent({ ...s, threads }, event)

  return target.pendingReviewId ? withPendingReviewSubmitted(withReviewEvent) : withReviewEvent
}

/** Submitting the pending review posts its comments, so none of them is pending any more. */
function withPendingReviewSubmitted(s: PullSnapshot): PullSnapshot {
  const events = s.events.map(event => (event.pending ? { ...event, pending: false } : event))
  return { ...s, events, pendingReview: null }
}

function withNewThread(
  s: PullSnapshot,
  sent: SentDraft,
  target: Extract<SendTarget, { kind: 'new_thread' }>,
): PullSnapshot {
  const { path, place } = target.anchor
  const thread: ThreadRecord = {
    ...standInThread(s, sent.draft.threadKey, 'code'),
    path,
    lineRange: lineRangeOf(place),
    place,
  }
  const event = standInEvent(s, sent, target.body, thread.key)
  const withThread = { ...s, threads: [...s.threads, thread] }
  if (!target.review) return withEvent(withThread, event)

  const comment: PendingReviewComment = {
    id: event.id,
    threadKey: thread.key,
    path,
    line: thread.lineRange?.end ?? null,
    place,
    body: target.body,
    bodyHtml: sent.bodyHtml,
    url: s.pr.url,
  }
  return withPendingComment(withEvent(withThread, { ...event, pending: true }), comment)
}

function lineRangeOf(place: CommentPlace): ThreadRecord['lineRange'] {
  return place.subject === 'lines' ? { start: place.start, end: place.end } : null
}

/** A thread GitHub doesn't know yet, so nothing can be done to it. */
function standInThread(s: PullSnapshot, key: string, kind: ThreadRecord['kind']): ThreadRecord {
  return {
    key,
    prKey: s.pr.key,
    kind,
    remoteId: null,
    isResolved: false,
    isOutdated: false,
    path: null,
    lineRange: null,
    diffHunk: null,
    can: { reply: false, resolve: false, unresolve: false },
    url: s.pr.url,
  }
}
