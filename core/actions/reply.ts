import type { ConvEvent, ThreadRecord } from '../domain/types'

export type ReplyTarget =
  | { kind: 'thread', threadId: string, body: string }
  | { kind: 'comment', prNodeId: string, body: string, linkTo: string | null }

/** Reduces a review to a short quote, so a reply in the main thread has context. */
export function quoteFor(event: ConvEvent | null): string {
  if (!event?.body) return ''
  const lines = event.body.trim().split('\n')
  const shown = lines.slice(0, 3).map(l => `> ${l}`.trimEnd())
  if (lines.length > 3) shown.push('> …')
  const who = event.actor ? `@${event.actor.login} ` : ''
  return `${who}wrote:\n${shown.join('\n')}\n\n`
}

/**
 * Where a reply actually goes. A code thread takes replies. The main thread is
 * a plain comment. A review summary has no reply on GitHub, so it becomes a
 * main-thread comment quoting the review, with a local link so the thread still
 * moves to Waiting.
 */
export function replyTarget(
  thread: ThreadRecord,
  prNodeId: string,
  body: string,
  lastMessage: ConvEvent | null,
): ReplyTarget | null {
  if (!thread.can.reply) return null
  switch (thread.kind) {
    case 'code':
      return thread.remoteId ? { kind: 'thread', threadId: thread.remoteId, body } : null
    case 'main':
      return { kind: 'comment', prNodeId, body, linkTo: null }
    case 'review_summary':
      return { kind: 'comment', prNodeId, body: `${quoteFor(lastMessage)}${body}`, linkTo: thread.key }
    default:
      return null
  }
}

/** The time for an override, so a slow local clock can't make it instantly stale. */
export function overrideTime(nowIso: string, lastMessageAt: string | null | undefined): string {
  return lastMessageAt && lastMessageAt > nowIso ? lastMessageAt : nowIso
}
