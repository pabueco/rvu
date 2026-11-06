import type { ReviewVerdict, ThreadRecord } from '../domain/types'

export type ReplyTarget =
  | { kind: 'thread', threadId: string, body: string }
  | { kind: 'comment', prNodeId: string, body: string, linkTo: string | null }
  | { kind: 'review', prNodeId: string, verdict: ReviewVerdict, body: string, pendingReviewId: string | null }

/**
 * Where a reply actually goes. A code thread takes replies. The main thread is
 * a plain comment. A review summary has no reply on GitHub, so it becomes a
 * main-thread comment, with a local link so the thread still moves to Waiting.
 * A review is written in the main thread, where the whole discussion is. One the
 * viewer started on the host is submitted with it, along with its comments.
 */
export function replyTarget(
  thread: ThreadRecord,
  prNodeId: string,
  body: string,
  review: ReviewVerdict | null = null,
  pendingReviewId: string | null = null,
): ReplyTarget | null {
  if (!thread.can.reply) return null
  if (review) return thread.kind === 'main' ? { kind: 'review', prNodeId, verdict: review, body, pendingReviewId } : null
  switch (thread.kind) {
    case 'code':
      return thread.remoteId ? { kind: 'thread', threadId: thread.remoteId, body } : null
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
