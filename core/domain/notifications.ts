import type { ThreadView } from './threadView'

/** What a notification was about. A new message means a new notification. */
export function notificationFingerprint(view: ThreadView): string {
  return view.lastMessage?.id ?? view.thread.kind
}

export interface InboxDiff {
  /** Threads to notify about. */
  fresh: ThreadView[]
  /** Fingerprints to remember, including ones that stay silent. */
  record: Record<string, string>
}

/**
 * Threads that moved into Needs you since last time. A repo's first sync only
 * records what's there, because all of that is old news, and a 470-PR repo
 * shouldn't announce itself with a burst of notifications.
 */
export function diffInbox(
  views: ThreadView[],
  notified: Record<string, string>,
  baselined: ReadonlySet<string>,
): InboxDiff {
  const fresh: ThreadView[] = []
  const record: Record<string, string> = {}
  for (const view of views) {
    if (view.state !== 'needs_you') continue
    const fingerprint = notificationFingerprint(view)
    if (notified[view.thread.key] === fingerprint) continue
    record[view.thread.key] = fingerprint
    if (baselined.has(view.pr.repo)) fresh.push(view)
  }
  return { fresh, record }
}

export interface NotificationContent {
  title: string
  body: string
  /** The thread to open on click. Null for a summary, which opens the inbox. */
  threadKey: string | null
}

const MAX_SEPARATE = 3

function describe(view: ThreadView): NotificationContent {
  const { thread, pr, lastMessage } = view
  const threadKey = thread.key
  if (thread.kind === 'review_request') {
    return { title: `Review requested: #${pr.number}`, body: pr.title, threadKey }
  }
  const where = thread.kind === 'code'
    ? `${thread.path?.split('/').pop() ?? 'file'}${thread.lineRange?.end ? `:${thread.lineRange.end}` : ''}`
    : thread.kind === 'main' ? 'main thread' : 'review'
  const who = lastMessage?.actor ? `@${lastMessage.actor.login}: ` : ''
  const text = (lastMessage?.body ?? '').replace(/\s+/g, ' ').trim()
  return {
    title: `#${pr.number} · ${where}`,
    body: `${who}${text.length > 120 ? `${text.slice(0, 119)}…` : text}`,
    threadKey,
  }
}

/** A few get their own notification. More than that becomes one summary. */
export function notificationsFor(fresh: ThreadView[]): NotificationContent[] {
  if (fresh.length > MAX_SEPARATE) {
    return [{ title: `${fresh.length} threads need you`, body: 'Open your inbox to see them.', threadKey: null }]
  }
  return fresh.map(describe)
}
