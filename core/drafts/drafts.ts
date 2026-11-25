import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '../compose/attachments'
import { replyTarget, type ReplyHow, type ReplyTarget } from '../compose/reply'
import { sameLogin } from '../domain/threadState'
import {
  canToggleResolved,
  needsDetail,
  type PullRequest,
  type PullSnapshot,
  type ReviewVerdict,
  type ThreadRecord,
  type Viewer,
} from '../domain/types'

export type DraftMode = 'manual' | 'after_push'
export type DraftStatus = 'held' | 'queued' | 'sending' | 'failed'
export type PrStats = NonNullable<PullRequest['stats']>

/** One per thread, keyed by the thread. A new top-level comment is a draft on the main thread. */
export interface Draft {
  threadKey: string
  prKey: string
  body: string
  mode: DraftMode
  resolveOnSend: boolean
  /** Sent as a review of this kind instead of a comment. Only on a main thread. */
  review: ReviewVerdict | null
  status: DraftStatus
  /** Head commit when queued, so the next push is any other commit. */
  queuedAtHead: string | null
  /** Diff size when queued, to tell a restack from new code. */
  queuedAtStats: PrStats | null
  /** When sending began, to find its comment if the app dies partway. */
  sendingAt: string | null
  /** Set the moment the comment is posted, so a retry can't post it twice. */
  postedAt: string | null
  error: string | null
  createdAt: string
  updatedAt: string
}

export function newDraft(threadKey: string, prKey: string, now: string): Draft {
  return {
    threadKey,
    prKey,
    body: '',
    mode: 'manual',
    resolveOnSend: false,
    review: null,
    status: 'held',
    queuedAtHead: null,
    queuedAtStats: null,
    sendingAt: null,
    postedAt: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  }
}

export function queueForPush(draft: Draft, pr: PullRequest, now: string): Draft {
  return {
    ...draft,
    mode: 'after_push',
    status: 'queued',
    queuedAtHead: pr.headOid,
    queuedAtStats: pr.stats,
    error: null,
    updatedAt: now,
  }
}

export function holdDraft(draft: Draft, now: string): Draft {
  return {
    ...draft,
    mode: 'manual',
    status: 'held',
    queuedAtHead: null,
    queuedAtStats: null,
    error: null,
    updatedAt: now,
  }
}

/** Says where a draft goes, in a few words. */
export function draftLocation(thread: ThreadRecord | null | undefined): string {
  if (!thread) return 'thread'
  if (thread.kind === 'main') return 'main thread'
  if (thread.kind === 'review_summary') return 'review'
  return thread.path?.split('/').pop() ?? 'thread'
}

/** Fills `{commit}` with a link to the PR's newest commit. */
export function fillPlaceholders(body: string, pr: Pick<PullRequest, 'url' | 'headOid'>): string {
  return body.replaceAll('{commit}', `${pr.url}/commits/${pr.headOid}`)
}

/** An approval goes without saying anything, and so does a review with comments of its own. */
export const canBeEmpty = (draft: Pick<Draft, 'review'>, pendingComments = 0) =>
  draft.review === 'approve' || (draft.review !== null && pendingComments > 0)

export type SendPlan =
  { ok: true; target: ReplyTarget | null; resolveThreadId: string | null } | { ok: false; error: string }

/**
 * What sending a draft involves. Skips the post if an earlier attempt got that far.
 * `how` says whether a code-thread reply goes into the viewer's pending review.
 */
export function planSend(draft: Draft, snapshot: PullSnapshot | undefined, how: ReplyHow = 'comment'): SendPlan {
  if (!snapshot) return { ok: false, error: 'This PR is no longer available.' }
  const thread = snapshot.threads.find(t => t.key === draft.threadKey)
  if (!thread) return { ok: false, error: 'This thread is no longer available.' }

  let target: ReplyTarget | null = null
  if (!draft.postedAt) {
    const pending = snapshot.pendingReview ?? null
    if (!draft.body.trim() && !canBeEmpty(draft, pending?.comments.length))
      return { ok: false, error: 'This draft is empty.' }
    if (hasUploadPlaceholder(draft.body)) return { ok: false, error: UPLOAD_PENDING_MESSAGE }
    target = replyTarget(thread, snapshot.pr.nodeId, fillPlaceholders(draft.body, snapshot.pr), {
      verdict: draft.review,
      pendingReviewId: pending?.id ?? null,
      how,
    })
    if (!target) return { ok: false, error: 'This thread can’t be replied to.' }
  }

  const resolveThreadId =
    draft.resolveOnSend && canToggleResolved(thread) && !thread.isResolved ? thread.remoteId : null
  return { ok: true, target, resolveThreadId }
}

export interface PushPrompt {
  prKey: string
  pr: PullRequest
  /** Oldest first, the order they get posted. */
  drafts: Draft[]
  /** Nothing in the diff changed, so this is probably a restack, not the fix. */
  looksLikeRestack: boolean
}

function sameStats(a: PrStats | null, b: PrStats | null): boolean {
  if (!a || !b) return false
  return a.additions === b.additions && a.deletions === b.deletions && a.changedFiles === b.changedFiles
}

/**
 * Queued drafts whose PR has a new head. Derived from data that's already saved,
 * so a push that happened while the app was closed is still noticed. Waits for
 * the detail fetch, because the diff stats only arrive with it.
 */
export function pendingAfterPush(drafts: Iterable<Draft>, snapshots: Map<string, PullSnapshot>): PushPrompt[] {
  const byPr = new Map<string, Draft[]>()
  for (const draft of drafts) {
    if (draft.status !== 'queued') continue
    const list = byPr.get(draft.prKey)
    if (list) list.push(draft)
    else byPr.set(draft.prKey, [draft])
  }

  const prompts: PushPrompt[] = []
  for (const [prKey, list] of byPr) {
    const snapshot = snapshots.get(prKey)
    if (!snapshot || snapshot.pr.status !== 'open' || needsDetail(snapshot)) continue
    const moved = list.filter(d => d.queuedAtHead !== snapshot.pr.headOid)
    if (!moved.length) continue
    prompts.push({
      prKey,
      pr: snapshot.pr,
      drafts: [...moved].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      looksLikeRestack: moved.every(d => sameStats(d.queuedAtStats, snapshot.pr.stats)),
    })
  }
  return prompts
}

export type Reconciled = { kind: 'posted'; at: string } | { kind: 'not_found' }

/**
 * For a draft left in `sending`, because the app died partway through. Looks for
 * the viewer's comment with this text since sending began. Never resends: the
 * worst case is the person looks and sends again, not a duplicate comment.
 */
export function reconcileInterrupted(draft: Draft, snapshot: PullSnapshot, viewer: Viewer): Reconciled {
  if (draft.postedAt) return { kind: 'posted', at: draft.postedAt }
  const body = fillPlaceholders(draft.body, snapshot.pr).trim()
  const thread = snapshot.threads.find(t => t.key === draft.threadKey)
  // A review summary's reply lives in the main conversation. A review is a thread of its own.
  const where = thread?.kind === 'review_summary' ? `${snapshot.pr.key}:main` : draft.threadKey
  const found = snapshot.events.find(
    e =>
      (draft.review ? e.kind === 'review' : e.threadKey === where && e.kind === 'comment') &&
      sameLogin(e.actor?.login, viewer.login) &&
      (!draft.sendingAt || e.at >= draft.sendingAt.slice(0, 19)) &&
      (e.body ?? '').trim() === body,
  )
  return found ? { kind: 'posted', at: found.at } : { kind: 'not_found' }
}
