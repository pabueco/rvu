import type { NewCommentAnchor, ReviewVerdict, ThreadRecord } from '../domain/types'

/** Out on its own, or into the viewer's pending review, which nobody else sees until it's submitted. */
export type ReplyHow = 'comment' | 'review'

/** The pending review a reply joins. Without an id, there is none yet and sending starts one. */
export interface PendingReviewTarget {
  prNodeId: string
  pendingReviewId: string | null
}

export type ReplyTarget =
  | { kind: 'thread'; threadId: string; body: string; review: PendingReviewTarget | null }
  | {
      kind: 'new_thread'
      repo: string
      number: number
      anchor: NewCommentAnchor
      body: string
      review: PendingReviewTarget | null
    }
  | { kind: 'comment'; prNodeId: string; body: string; linkTo: string | null }
  | { kind: 'review'; prNodeId: string; verdict: ReviewVerdict; body: string; pendingReviewId: string | null }

export interface ReplyOptions {
  /** Makes a main-thread reply a review of the whole PR. */
  verdict?: ReviewVerdict | null
  /** The viewer's pending review on the host, if they have one. */
  pendingReviewId?: string | null
  how?: ReplyHow
}

/**
 * Where a reply actually goes. While a review is pending, GitHub adds every
 * code-thread reply to it, so the target says so. A review summary has no reply
 * on GitHub, so it becomes a main-thread comment, linked locally so the thread
 * still moves to Waiting. A review is written in the main thread, where the
 * whole discussion is, and submits one the viewer started on the host along
 * with its comments.
 */
export function replyTarget(
  thread: ThreadRecord,
  prNodeId: string,
  body: string,
  { verdict = null, pendingReviewId = null, how = 'comment' }: ReplyOptions = {},
): ReplyTarget | null {
  if (!thread.can.reply) return null
  if (verdict) return thread.kind === 'main' ? { kind: 'review', prNodeId, verdict, body, pendingReviewId } : null
  if (how === 'review' && thread.kind !== 'code') return null
  switch (thread.kind) {
    case 'code':
      if (!thread.remoteId) return null
      return {
        kind: 'thread',
        threadId: thread.remoteId,
        body,
        review: how === 'review' || pendingReviewId ? { prNodeId, pendingReviewId } : null,
      }
    case 'main':
      return { kind: 'comment', prNodeId, body, linkTo: null }
    case 'review_summary':
      return { kind: 'comment', prNodeId, body, linkTo: thread.key }
    default:
      return null
  }
}

/** The time for an override, so a slow local clock can't make it instantly stale. */
export function overrideTime(nowIso: string, lastMessageAt: string | null | undefined): string {
  return lastMessageAt && lastMessageAt > nowIso ? lastMessageAt : nowIso
}

/** A send button's label once it also resolves the thread. */
export function resolvingLabel(label: string): string {
  return label === 'Send now' ? 'Send and resolve' : `${label} and resolve`
}
